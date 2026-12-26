import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { dateSchema, languageSchema, type Action } from "../../contracts";
import { safePaise, StoreError, todayInIndia, type Sql } from "./database";

const amount = z.number().int().positive().max(1_000_000_000_000);
const invoice = { saleId: z.string().min(1).max(200), expectedPaise: amount };
const requestId = z.string().uuid();
const draft = z.strictObject({ ...invoice, text: z.string().trim().min(1).max(1200), language: languageSchema });
export const collectionCommands = [
  z.strictObject({ ...invoice, requestId, type: z.literal("collection"), kind: z.enum(["promise", "note", "followup", "draft"]),
    text: z.string().trim().max(1200).default(""), date: dateSchema.optional(), language: languageSchema.optional() }),
  z.strictObject({ type: z.literal("customer_payment"), ...invoice, amountPaise: amount, confirmed: z.literal(true), requestId }),
  z.strictObject({ type: z.literal("collection_batch"), requestId, items: z.array(draft).min(1).max(100) }),
] as const;

type Command = z.infer<typeof collectionCommands[number]>;
type EventInput = Omit<Extract<Command, {type: "collection"}>, "type" | "requestId">;

export async function settleCollection(sql: Sql, id: string, saleId: string, paymentId: string) {
  await sql.query(`UPDATE hisaab.tasks SET state = 'completed', settled_by = $3
    WHERE business_id = $1 AND sale_id = $2 AND collection_task AND state = 'open'`, [id, saleId, paymentId]);
}

async function currentInvoice(sql: Sql, id: string, input: z.infer<typeof draft> | EventInput | Extract<Command, {type:"customer_payment"}>) {
  const [sale] = await sql.query<{ reference: string; customer: string; balance: string | number }>(`
    SELECT reference, customer_id AS customer, amount_paise - COALESCE(
      (SELECT sum(amount_paise) FROM hisaab.payments WHERE business_id=$1 AND sale_id=$2 AND reversed_at IS NULL),0) AS balance
    FROM hisaab.sales WHERE business_id=$1 AND id=$2 AND reversed_at IS NULL`, [id, input.saleId]);
  if (!sale) throw new StoreError("Invoice not found", 404);
  if (safePaise(sale.balance) !== input.expectedPaise) throw new StoreError("The invoice balance changed. Refresh before continuing.", 409);
  return sale;
}

export async function addCollectionEvent(sql: Sql, id: string, event: EventInput) {
  const sale = await currentInvoice(sql, id, event);
  if (event.kind === "promise" || event.kind === "followup") {
    if (!event.date || event.date < todayInIndia()) throw new StoreError("Pick today or a future follow-up date.");
    const title = event.kind === "promise" ? "Check promised payment" : "Follow up on payment";
    // A manual follow-up and a promise can have different deadlines.
    const prefix = event.kind === "promise" ? "collection-" : "followup-";
    await sql.query(`UPDATE hisaab.tasks SET state='completed'
      WHERE business_id=$1 AND sale_id=$2 AND id LIKE 'auto-%' AND collection_task AND state='open'`,[id,event.saleId]);
    await sql.query(`INSERT INTO hisaab.tasks (business_id,id,title,due_on,state,priority,repeat,customer_id,sale_id,collection_task)
      VALUES ($1,$2,$3,$4,'open','high','none',$5,$6,true)
      ON CONFLICT (business_id,id) DO UPDATE SET title=excluded.title,due_on=excluded.due_on,
        state='open',settled_by=NULL,customer_id=excluded.customer_id,sale_id=excluded.sale_id`,
      [id, prefix + event.saleId, title + " · " + sale.reference, event.date, sale.customer, event.saleId]);
  } else if (!event.text || (event.kind === "draft" && !event.language)) {
    throw new StoreError("Enter a note or select a language and enter a draft.");
  }
  await sql.query(`INSERT INTO hisaab.collection_events (business_id,id,sale_id,kind,body,scheduled_on,language,balance_paise)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, randomUUID(), event.saleId, event.kind, event.text, event.date ?? null, event.language ?? null, event.expectedPaise]);
}

export async function handleCollection(sql: Sql, id: string, command: Command, post: (action: Extract<Action, {type:"payment"}>) => Promise<void>) {
  // The workspace row is locked throughout this operation, including the audit insert.
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  const key = "collection-" + command.requestId;
  const [previous] = await sql.query<{ hash: string }>("SELECT detail->>'hash' AS hash FROM hisaab.audit_logs WHERE business_id=$1 AND id=$2", [id, key]);
  if (previous) {
    if (previous.hash !== fingerprint) throw new StoreError("This request has already been used for a different action.", 409);
    return;
  }
  if (command.type === "customer_payment") {
    await currentInvoice(sql, id, command);
    await post({ id: "payment", type: "payment", dependsOn: [], saleId: command.saleId, amountPaise: command.amountPaise });
  } else if (command.type === "collection_batch") {
    const unique = new Set(command.items.map(item => item.saleId));
    if (unique.size !== command.items.length) throw new StoreError("Select each invoice once.");
    for (const item of command.items) await addCollectionEvent(sql, id, { ...item, kind: "draft" });
  } else {
    await addCollectionEvent(sql, id, command);
  }
  await sql.query("INSERT INTO hisaab.audit_logs (business_id,id,event,reference,detail) VALUES ($1,$2,$3,$4,$5)",
    [id, key, command.type === "collection" ? "collection." + command.kind : command.type,
      command.type === "collection_batch" ? command.requestId : command.saleId, JSON.stringify({ hash: fingerprint })]);
}
