import { randomUUID } from "node:crypto";
import { StoreError, todayInIndia, type Sql } from "@/lib/server/db/database";
import { quoteTotals, type Order, type OrderCommand } from "@/lib/v3/orders";

type Hooks = {
  postSale: (customerId:string,item:string,quantity:number,amountPaise:number,dueDate:string|null)=>Promise<string>;
  stock: (order:Order,action:"reserve"|"release"|"dispatch")=>Promise<void>;
};
export async function readOrders(sql: Sql, id: string): Promise<Order[]> {
  const rows = await sql.query<{snapshot:Order}>(`
    SELECT snapshot FROM hisaab.orders WHERE business_id=$1 ORDER BY updated_at DESC,id`,[id]);
  return rows.map(row=>row.snapshot);
}

async function saveDraft(sql:Sql,id:string,cmd:Extract<OrderCommand,{type:"quote_save"}>,prior:Order|undefined,now:string):Promise<Order> {
  if (prior && prior.status !== "draft") throw new StoreError("Only a draft quote can be edited.",409);
  if (cmd.validUntil < todayInIndia()) throw new StoreError("Choose today or a later expiry date.",400);
  if (new Set(cmd.lines.map(l=>l.id)).size !== cmd.lines.length) throw new StoreError("Each line needs a distinct ID.",400);
  const [customer] = await sql.query<{name:string;businessName:string}>(`
    SELECT c.name, b.profile->>'name' AS "businessName" FROM hisaab.customers c
    JOIN hisaab.businesses b ON b.id=c.business_id WHERE c.business_id=$1 AND c.id=$2`,[id,cmd.customerId]);
  if (!customer) throw new StoreError("Customer not found.",404);
  for (const productId of new Set(cmd.lines.map(line=>line.productId))) {
    if (productId===null) continue;
    const [product] = await sql.query("SELECT 1 FROM hisaab.products WHERE business_id=$1 AND id=$2",[id,productId]);
    if (!product) throw new StoreError("Product not found.",404);
  }
  let totals:ReturnType<typeof quoteTotals>;
  try { totals=quoteTotals(cmd); }
  catch (error) { throw new StoreError(error instanceof Error ? error.message : "Invalid quote.",400); }
  return {
    id:cmd.id, reference:prior?.reference ?? "QT-"+randomUUID().slice(0,8).toUpperCase(), revision:cmd.revision+1,
    status:"draft", customerId:cmd.customerId, customerName:customer.name, businessName:customer.businessName,
    validUntil:cmd.validUntil, lines:cmd.lines, discountBps:cmd.discountBps, extraPaise:cmd.extraPaise,
    ...totals, createdAt:prior?.createdAt ?? now, updatedAt:now, saleId:null, acceptedAt:null,
    version:(prior?.version ?? 0)+1, dueDate:null,
  };
}

// Caller validates the command, locks the business and owns the transaction including both hooks.
export async function applyOrder(sql:Sql,id:string,cmd:OrderCommand,hooks:Hooks):Promise<void> {
  const [row] = await sql.query<{snapshot:Order}>(`SELECT snapshot FROM hisaab.orders WHERE business_id=$1 AND id=$2 FOR UPDATE`,[id,cmd.id]);
  const prior = row?.snapshot;
  if (!prior && cmd.revision!==0) throw new StoreError("Quote not found.",404);
  if (prior && prior.revision!==cmd.revision) throw new StoreError("This quote changed. Reload to review the latest revision.",409);
  const now = new Date().toISOString();
  let next:Order;
  if (cmd.type==="quote_save") {
    next=await saveDraft(sql,id,cmd,prior,now);
  } else {
    if (!prior) throw new StoreError("Quote not found.",404);
    next={...prior, revision:prior.revision+1, updatedAt:now};
    if (cmd.type==="quote_accept") {
      if (prior.status!=="draft") throw new StoreError("Only a draft can be accepted.",409);
      if (prior.validUntil<todayInIndia()) throw new StoreError("Quote expired. Revise the expiry date before acceptance.",409);
      next.status="accepted";
      next.acceptedAt=now;
      await hooks.stock(next,"reserve");
    } else if (cmd.type==="quote_cancel") {
      if (prior.status!=="draft" && prior.status!=="accepted") throw new StoreError("Only drafts and undelivered orders can be cancelled.",409);
      if (prior.status==="accepted") await hooks.stock(prior,"release");
      next.status="cancelled";
    } else {
      if (prior.status!=="accepted") throw new StoreError("Only an accepted order can be dispatched.",409);
      if (cmd.dueDate && cmd.dueDate<todayInIndia()) throw new StoreError("Payment cannot be due before dispatch.",400);
      const item=prior.lines.length===1 ? prior.lines[0].description : prior.reference+" · "+prior.lines.length+" items";
      next.status="dispatched";
      next.dueDate=cmd.dueDate;
      next.saleId=await hooks.postSale(prior.customerId,item,prior.quantity,prior.totalPaise,next.dueDate);
      await hooks.stock(next,"dispatch");
    }
  }
  const snapshot=JSON.stringify(next);
  await sql.query(`INSERT INTO hisaab.orders (business_id,id,customer_id,reference,revision,status,valid_until,sale_id,snapshot)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (business_id,id) DO UPDATE
    SET customer_id=excluded.customer_id,revision=excluded.revision,status=excluded.status,valid_until=excluded.valid_until,
        sale_id=excluded.sale_id,snapshot=excluded.snapshot,updated_at=clock_timestamp()`,
    [id,next.id,next.customerId,next.reference,next.revision,next.status,next.validUntil,next.saleId,snapshot]);
  await sql.query("INSERT INTO hisaab.order_history (business_id,order_id,revision,snapshot) VALUES ($1,$2,$3,$4)",
    [id,next.id,next.revision,snapshot]);
}
