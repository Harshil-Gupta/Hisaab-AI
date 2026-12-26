import { randomUUID } from "node:crypto";
import { StoreError, todayInIndia, type Sql } from "../../db/database";
import type { Product, StockAction, StockCommand, StockMovement } from "@/lib/v3/stock";
import type { Order } from "@/lib/v3/orders";

type ProductRow = Omit<Product, "movements" | "hasMore">;
const projection = `id,name,revision,on_hand AS "onHand",reserved,on_hand-reserved AS available,
  threshold,reorder_quantity AS "reorderQuantity",supplier_id AS "supplierId",reorder_id AS "reorderId"`;
const movementProjection = `id,product_id AS "productId",order_id AS "orderId",line_id AS "lineId",
  action,quantity,delta,reserved_delta AS "reservedDelta",reason,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"`;
const pageSize = 8;

export async function readProducts(sql: Sql, id: string): Promise<Product[]> {
  const products = await sql.query<ProductRow>(`SELECT ${projection}
    FROM hisaab.products WHERE business_id=$1 ORDER BY lower(name),id`, [id]);
  if (!products.length) return [];
  const recent = await sql.query<StockMovement>(`SELECT m.* FROM hisaab.products p CROSS JOIN LATERAL (
    SELECT ${movementProjection} FROM hisaab.stock_movements
    WHERE business_id=p.business_id AND product_id=p.id
    ORDER BY created_at DESC,id DESC LIMIT $2
  ) m WHERE p.business_id=$1 ORDER BY m."productId",m."createdAt" DESC,m.id DESC`, [id,pageSize+1]);
  const history = new Map<string, StockMovement[]>();
  for (const row of recent) {
    const list = history.get(row.productId) ?? [];
    list.push(row);
    history.set(row.productId,list);
  }
  return products.map(product => {
    const entries = history.get(product.id) ?? [];
    return { ...product, movements:entries.slice(0,pageSize),hasMore:entries.length>pageSize };
  });
}

export async function earlierMovements(sql: Sql, id: string, productId: string, before: string) {
  const rows = await sql.query<StockMovement>(`SELECT ${movementProjection} FROM hisaab.stock_movements
    WHERE business_id=$1 AND product_id=$2 AND (created_at,id) < (
      SELECT created_at,id FROM hisaab.stock_movements WHERE business_id=$1 AND product_id=$2 AND id=$3
    ) ORDER BY created_at DESC,id DESC LIMIT $4`,[id,productId,before,pageSize+1]);
  return { movements: rows.slice(0,pageSize), hasMore: rows.length>pageSize };
}

async function lockedProduct(sql: Sql, id: string, productId: string) {
  const [product] = await sql.query<ProductRow>(`SELECT ${projection} FROM hisaab.products
    WHERE business_id=$1 AND id=$2 FOR UPDATE`, [id,productId]);
  if (!product) throw new StoreError("Product not found.",404);
  return product;
}

async function logMovement(sql: Sql, id: string, event: Omit<StockMovement,"id"|"createdAt">) {
  await sql.query(`INSERT INTO hisaab.stock_movements
    (business_id,id,product_id,order_id,line_id,action,quantity,delta,reserved_delta,reason)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id,randomUUID(),event.productId,event.orderId,event.lineId,event.action,event.quantity,event.delta,event.reservedDelta,event.reason]);
}

export async function applyStock(sql: Sql, id: string, cmd: StockCommand): Promise<void> {
  if ("supplierId" in cmd && cmd.supplierId) {
    const [supplier] = await sql.query("SELECT id FROM hisaab.suppliers WHERE business_id=$1 AND id=$2",[id,cmd.supplierId]);
    if (!supplier) throw new StoreError("Supplier not found.",404);
  }
  if (cmd.type === "stock_create") {
    const productId = randomUUID();
    const [created] = await sql.query(`INSERT INTO hisaab.products
      (business_id,id,name,on_hand,threshold,reorder_quantity,supplier_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
      [id,productId,cmd.name,cmd.opening,cmd.threshold,cmd.reorderQuantity,cmd.supplierId]);
    if (!created) throw new StoreError("A product with that name already exists.",409);
    await logMovement(sql,id,{ productId,orderId:null,lineId:null,action:"opening",quantity:cmd.opening,
      delta:cmd.opening,reservedDelta:0,reason:"Opening count" });
    return;
  }
  const p = await lockedProduct(sql,id,cmd.productId);
  if (p.revision !== cmd.revision) throw new StoreError("Stock changed. Refresh and review the current figures.",409);
  switch (cmd.type) {
    case "stock_adjust": {
      if (p.available+cmd.delta < 0) throw new StoreError("Only available stock can be removed. Release reservations first.",409);
      if (p.onHand+cmd.delta > 2_147_483_647) throw new StoreError("Quantity exceeds the stock limit.");
      await sql.query(`UPDATE hisaab.products SET on_hand=on_hand+$3, revision=revision+1
        WHERE business_id=$1 AND id=$2`,[id,p.id,cmd.delta]);
      await logMovement(sql,id,{ productId:p.id,orderId:null,lineId:null,action:"adjust",quantity:Math.abs(cmd.delta),
        delta:cmd.delta,reservedDelta:0,reason:cmd.reason });
      return;
    }
    case "stock_settings":
      await sql.query(`UPDATE hisaab.products SET threshold=$3,reorder_quantity=$4,supplier_id=$5,revision=revision+1
        WHERE business_id=$1 AND id=$2`,[id,p.id,cmd.threshold,cmd.reorderQuantity,cmd.supplierId]);
      return;
    case "stock_reorder": {
      if (p.reorderId) return;
      if (p.available>p.threshold) throw new StoreError("Available units exceed the reorder threshold.",409);
      if (!p.supplierId) throw new StoreError("Choose a preferred supplier before drafting a reorder.");
      const draftId = randomUUID();
      await sql.query(`INSERT INTO hisaab.purchase_requests (business_id,id,supplier_id,item,quantity,created_on)
        VALUES ($1,$2,$3,$4,$5,$6)`,[id,draftId,p.supplierId,p.name,p.reorderQuantity,todayInIndia()]);
      await sql.query(`UPDATE hisaab.products SET reorder_id=$3, revision=revision+1
        WHERE business_id=$1 AND id=$2`,[id,p.id,draftId]);
      return;
    }
    case "stock_archive":
      if (!p.reorderId) return;
      await sql.query(`UPDATE hisaab.purchase_requests SET archived_at=clock_timestamp()
        WHERE business_id=$1 AND id=$2`,[id,p.reorderId]);
      await sql.query(`UPDATE hisaab.products SET reorder_id=NULL, revision=revision+1
        WHERE business_id=$1 AND id=$2`,[id,p.id]);
  }
}

// The order and every affected product belong to the caller's business transaction.
// Check the specific line's reservation before reducing the product's shared reserved count.
export async function moveOrderStock(sql: Sql, id: string, order: Pick<Order,"id"|"reference"|"lines">, action: StockAction): Promise<void> {
  const tracked = order.lines.filter(line=>line.productId!==null);
  if (!tracked.length) return;
  if (new Set(tracked.map(line=>line.id)).size !== tracked.length) throw new StoreError("Each tracked line needs a different ID.");
  const rows = await sql.query<Pick<StockMovement,"lineId"|"productId"|"quantity"|"action">>(`
    SELECT line_id AS "lineId",product_id AS "productId",quantity,action
      FROM hisaab.stock_movements WHERE business_id=$1 AND order_id=$2`,[id,order.id]);
  for (const line of tracked) {
    const history = rows.filter(row=>row.lineId===line.id);
    const q = line.quantity;
    if (history.some(row=>row.productId!==line.productId || row.quantity!==q)) {
      throw new StoreError("The order line changed after its stock was reserved.",409);
    }
    const has = (kind: StockAction) => history.some(row=>row.action===kind);
    if (has(action)) continue;
    if (action==="release" || action==="dispatch") {
      if (!has("reserve") || has("release") || has("dispatch")) throw new StoreError("This order has no open reservation.",409);
    } else if (action==="return" || action==="no_return") {
      if (!has("dispatch") || has("return") || has("no_return")) throw new StoreError("This line cannot be returned again.",409);
    }
    const p = await lockedProduct(sql,id,line.productId!);
    if (action==="reserve" && p.available<q) throw new StoreError(`${p.name} has ${p.available} units available. This line needs ${q}.`,409);
    const delta = action==="dispatch" ? -q : action==="return" ? q : 0;
    const reservedDelta = action==="reserve" ? q : action==="release" || action==="dispatch" ? -q : 0;
    await sql.query(`UPDATE hisaab.products SET on_hand=on_hand+$3,reserved=reserved+$4,revision=revision+1
      WHERE business_id=$1 AND id=$2`,[id,p.id,delta,reservedDelta]);
    await logMovement(sql,id,{productId:p.id,orderId:order.id,lineId:line.id,action,quantity:q,delta,reservedDelta,reason:order.reference});
  }
}
