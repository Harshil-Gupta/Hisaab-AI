import { randomUUID } from "node:crypto";
import { z } from "zod";
import { dateSchema, formatMoney, languageSchema, type Action, type Draft, type Execution, type Profile } from "../../contracts";
import { relativeDay, safePaise, StoreError, todayInIndia, type Sql } from "./database";
import { defaultProfile, seedDemo } from "./seed";
import { collectionCommands, handleCollection, settleCollection } from "./collections";
import { automationCommands, changeRule, onReceipt } from "./autopilot";
import { forecastSchema } from "../../contracts";
import type { Order } from "../../v3/orders";
import { moveOrderStock } from "../v3/stock";
import { unlinkPayment } from "../v3/reconciliation";
import { v3Enabled } from "../v3";

const idSchema = z.string().min(1).max(200);
const title = z.string().trim().min(1).max(200);
const text = z.string().trim().max(200);
const phone = z.string().trim().max(30).regex(/^[+\d ()-]*$/);
const email = z.string().trim().email().max(200).or(z.literal(""));
const isoTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const amount = z.number().int().positive().max(1_000_000_000_000);
const quantity = z.number().int().positive().max(1_000_000);
const profileFields = z.object({
  name: title, owner: text, category: text, phone, email, language: languageSchema,
  currency: z.literal("INR"), timezone: z.literal("Asia/Kolkata"),
  gstin: z.string().trim().max(15).regex(/^([0-9A-Z]{15})?$/), demo: z.boolean(),
}).strict().partial();
const contact = { id: idSchema.optional(), name: title, email: email.optional(), phone: phone.optional() };

export const commandSchema = z.discriminatedUnion("type", [
  ...collectionCommands,
  ...automationCommands,
  z.strictObject({type:z.literal("save_forecast"), inputs:forecastSchema, cashRevision:z.number().int().nonnegative()}),
  z.object({ type: z.literal("profile"), profile: profileFields }).strict(),
  z.object({ type: z.literal("customer"), ...contact, aliases: z.array(title).max(20).optional(), preferredLanguage: languageSchema.nullable().optional() }).strict(),
  z.object({ type: z.literal("supplier"), ...contact }).strict(),
  z.object({
    type: z.literal("task"), id: idSchema.optional(), title: title.optional(), date: dateSchema.optional(),
    time: isoTime.nullable().optional(), status: z.enum(["open", "completed", "cancelled"]).optional(),
    priority: z.enum(["normal", "high"]).optional(), repeat: z.enum(["none", "weekly"]).optional(),
    customerId: idSchema.nullable().optional(), saleId: idSchema.nullable().optional(),
  }).strict(),
  z.object({ type: z.literal("reset") }).strict(),
  z.object({ type: z.literal("adjust"), recordType: z.enum(["sale", "payment", "expense"]), recordId: idSchema, reason: title,
    stockDecision: z.enum(["return","no_return"]).optional(), confirmed: z.literal(true) }).strict(),
  z.object({
    type: z.literal("purchase"), supplierId: idSchema, reference: title, item: title, quantity,
    totalPaise: amount, date: dateSchema, dueDate: dateSchema.nullable(), confirmed: z.literal(true),
  }).strict(),
  z.object({ type: z.literal("supplier_payment"), purchaseId: idSchema, amountPaise: amount, date: dateSchema, confirmed: z.literal(true), requestId: z.string().uuid() }).strict(),
]);

type Command = z.infer<typeof commandSchema>;
type TaskCommand = Extract<Command, { type: "task" }>;
type ActionStatus = Pick<Execution, "id" | "type">;
type SaleBalance = { id: string; customerId: string; amountPaise: string | number; paidPaise: string | number };
const storeTables = { sale: "sales", payment: "payments", expense: "expenses" } as const;

export async function audit(sql: Sql, id: string, event: string, reference: string | null, detail: Record<string, unknown> = {}) {
  await sql.query(`INSERT INTO hisaab.audit_logs (business_id, id, event, reference, detail) VALUES ($1, $2, $3, $4, $5)`,
    [id, randomUUID(), event, reference, JSON.stringify(detail)]);
}

async function invalidateCash(sql:Sql,id:string) {
  await sql.query(`UPDATE hisaab.businesses SET forecast_inputs = forecast_inputs || '{"openingPaise":null}'::jsonb
    WHERE id=$1 AND forecast_inputs IS NOT NULL`,[id]);
}

async function addLedgerEntry(sql: Sql, id: string, type: keyof typeof storeTables | "purchase" | "supplier_payment", recordId: string, paise: number, date: string) {
  if (["payment","expense","supplier_payment"].includes(type)) await invalidateCash(sql,id);
  await sql.query(`INSERT INTO hisaab.ledger_entries (business_id, id, type, record_id, amount_paise, booked_on) VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, randomUUID(), type, recordId, paise, date]);
}

async function requireContact(sql: Sql, businessId: string, kind: "customers" | "suppliers", id: string) {
  const [found] = await sql.query<{ id: string }>(`SELECT id FROM hisaab.${kind} WHERE business_id = $1 AND id = $2`, [businessId, id]);
  if (!found) throw new StoreError(`${kind === "customers" ? "Customer" : "Supplier"} was not found in this business`, 404);
}

async function lookupSale(sql: Sql, id: string, saleId: string): Promise<SaleBalance> {
  const [sale] = await sql.query<SaleBalance>(`
    SELECT s.id, s.customer_id AS "customerId", s.amount_paise AS "amountPaise",
           COALESCE((SELECT SUM(p.amount_paise) FROM hisaab.payments p
                     WHERE p.business_id = s.business_id AND p.sale_id = s.id AND p.reversed_at IS NULL), 0) AS "paidPaise"
    FROM hisaab.sales s WHERE s.business_id = $1 AND (s.id = $2 OR lower(s.reference) = lower($2)) AND s.reversed_at IS NULL
  `, [id, saleId]);
  if (!sale) throw new StoreError("Active sale was not found in this business", 404);
  return sale;
}

export function orderedActions(draft: Draft): Action[] {
  const actions = new Map(draft.actions.map((action) => [action.id, action]));
  if (draft.actions.length !== actions.size) throw new StoreError("Action IDs must be unique");
  const order: Action[] = [];
  const temporary = new Set<string>();
  const visited = new Set<string>();
  function visit(action: Action) {
    if (visited.has(action.id)) return;
    if (temporary.has(action.id)) throw new StoreError("Action dependencies contain a cycle");
    temporary.add(action.id);
    const dependencies = new Set(action.dependsOn);
    if ((action.type === "payment" || action.type === "reminder") && action.saleId && actions.has(action.saleId)) {
      if (actions.get(action.saleId)?.type !== "sale") throw new StoreError("A sale reference must point to a sale action");
      dependencies.add(action.saleId);
    }
    for (const dependency of dependencies) {
      const required = actions.get(dependency);
      if (!required) throw new StoreError("Action dependency is missing from the plan");
      visit(required);
    }
    temporary.delete(action.id);
    visited.add(action.id);
    order.push(action);
  }
  for (const action of draft.actions) visit(action);
  return order;
}

export async function postFinancialAction(sql:Sql,id:string,action:Extract<Action,{type:"sale"|"payment"}>,date:string,expectedPaise?:number) {
  if (action.type==="payment") {
    const sale=await lookupSale(sql,id,action.saleId);
    if (sale.id!==action.saleId || safePaise(sale.amountPaise)-safePaise(sale.paidPaise)!==expectedPaise)
      throw new StoreError("This balance changed. Check the invoice again.",409);
  }
  const result=await runAction(sql,id,action,new Map(),date);
  await audit(sql,id,"action."+action.type,result.recordId,{source:action.id});
  return result.recordId;
}

async function runAction(sql: Sql, id: string, action: Action, previous: Map<string, string>, today: string) {
  const recordId = randomUUID();
  const entry = { id: action.id, type: action.type, recordId, status: "completed" as const };
  switch (action.type) {
    case "sale": {
      await requireContact(sql, id, "customers", action.customerId);
      const reference = `INV-${recordId.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
      await sql.query(`INSERT INTO hisaab.sales (business_id, id, customer_id, reference, item, quantity, amount_paise, booked_on, due_on)
                       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, recordId, action.customerId, reference, action.item, action.quantity, action.amountPaise, today, action.dueDate]);
      await addLedgerEntry(sql, id, "sale", recordId, action.amountPaise, today);
      return { ...entry, detail: `${reference} · ${formatMoney(action.amountPaise)} sale recorded` };
    }
    case "payment": {
      const sale = await lookupSale(sql, id, previous.get(action.saleId) ?? action.saleId);
      const outstanding = safePaise(sale.amountPaise) - safePaise(sale.paidPaise);
      if (action.amountPaise > outstanding) throw new StoreError(`Payment exceeds the sale balance of ${formatMoney(outstanding)}`, 409);
      await sql.query(`INSERT INTO hisaab.payments (business_id, id, sale_id, amount_paise, received_on) VALUES ($1, $2, $3, $4, $5)`,
        [id, recordId, sale.id, action.amountPaise, today]);
      await addLedgerEntry(sql, id, "payment", recordId, action.amountPaise, today);
      if (action.amountPaise === outstanding) await settleCollection(sql, id, sale.id, recordId);
      await onReceipt(sql,id,sale.id,recordId,action.amountPaise,today);
      return { ...entry, detail: `${formatMoney(action.amountPaise)} received · ${formatMoney(outstanding - action.amountPaise)} outstanding` };
    }
    case "expense": {
      await sql.query(`INSERT INTO hisaab.expenses (business_id, id, category, description, amount_paise, incurred_on) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, recordId, action.category, action.description, action.amountPaise, today]);
      await addLedgerEntry(sql, id, "expense", recordId, action.amountPaise, today);
      return { ...entry, detail: `${formatMoney(action.amountPaise)} expense recorded for ${action.category}` };
    }
    case "reminder": {
      const sale = action.saleId ? await lookupSale(sql, id, previous.get(action.saleId) ?? action.saleId) : null;
      if (sale && action.customerId && action.customerId !== sale.customerId) throw new StoreError("Reminder customer does not match the sale");
      const customerId = action.customerId ?? sale?.customerId ?? null;
      if (customerId) await requireContact(sql, id, "customers", customerId);
      const collection = !!sale && /payment|collect|balance|भुगतान|ಪಾವತಿ/i.test(action.title);
      if (collection && sale && safePaise(sale.paidPaise) >= safePaise(sale.amountPaise)) {
        return { ...entry, detail: "Invoice paid in full. No collection reminder needed." };
      }
      await sql.query(`INSERT INTO hisaab.tasks (business_id, id, title, due_on, due_time, state, priority, repeat, customer_id, sale_id, collection_task)
                       VALUES ($1, $2, $3, $4, $5, 'open', 'normal', $6, $7, $8, $9)`,
        [id, recordId, action.title, action.date, action.time, action.repeat ?? "none", customerId, sale?.id ?? null, collection]);
      return { ...entry, detail: `In-app reminder set for ${action.date}${action.time ? ` at ${action.time} IST` : ""}` };
    }
    case "purchase_request": {
      if (action.supplierId) await requireContact(sql, id, "suppliers", action.supplierId);
      await sql.query(`INSERT INTO hisaab.purchase_requests (business_id, id, supplier_id, item, quantity, created_on) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, recordId, action.supplierId, action.item, action.quantity, today]);
      return { ...entry, detail: `${action.quantity} × ${action.item} drafted${action.supplierId ? "" : " · supplier selection pending"}` };
    }
  }
}

export async function commitActions(sql: Sql, id: string, planId: string, draft: Draft): Promise<Execution[]> {
  const order = orderedActions(draft);
  const referenced = new Map<string, string>();
  const resultById = new Map<string, Execution>();
  const today = todayInIndia();
  let current: ActionStatus | null = null;
  await sql.exec("SAVEPOINT plan_actions");
  try {
    for (const action of order) {
      current = action;
      const result = await runAction(sql, id, action, referenced, today);
      referenced.set(action.id, result.recordId);
      resultById.set(action.id, result);
      await audit(sql, id, `action.${action.type}`, result.recordId, { planId, actionId: action.id });
    }
    await sql.exec("RELEASE SAVEPOINT plan_actions");
    return draft.actions.map((action) => resultById.get(action.id)!);
  } catch (error) {
    await sql.exec("ROLLBACK TO SAVEPOINT plan_actions");
    await sql.exec("RELEASE SAVEPOINT plan_actions");
    if (!(error instanceof StoreError)) throw error;
    return draft.actions.map((action) => ({
      id: action.id, type: action.type, status: action.id === current?.id ? "failed" : "cancelled",
      detail: action.id === current?.id ? error.message : "No changes were saved because the plan could not complete.",
    }));
  }
}

async function mutateContact(sql: Sql, id: string, command: Extract<Command, { type: "customer" | "supplier" }>) {
  const table = command.type === "customer" ? "customers" : "suppliers";
  if (command.id) await requireContact(sql, id, table, command.id);
  const [duplicate] = await sql.query<{ id: string }>(`SELECT id FROM hisaab.${table}
    WHERE business_id = $1 AND lower(name) = lower($2) AND ($3::text IS NULL OR id <> $3)`, [id, command.name, command.id ?? null]);
  if (duplicate) throw new StoreError(`A ${command.type} with this name already exists`, 409);
  const recordId = command.id ?? randomUUID();
  if (command.id) {
    await sql.query(`UPDATE hisaab.${table} SET name = $3, phone = COALESCE($4, phone), email = COALESCE($5, email) WHERE business_id = $1 AND id = $2`,
      [id, recordId, command.name, command.phone ?? null, command.email ?? null]);
  } else {
    await sql.query(`INSERT INTO hisaab.${table} (business_id, id, name, phone, email) VALUES ($1, $2, $3, $4, $5)`,
      [id, recordId, command.name, command.phone ?? "", command.email ?? ""]);
  }
  if (command.type === "customer" && command.aliases) {
    await sql.query("UPDATE hisaab.customers SET aliases = $3 WHERE business_id = $1 AND id = $2",
      [id, recordId, JSON.stringify(command.aliases)]);
  }
  if (command.type === "customer" && command.preferredLanguage !== undefined) {
    await sql.query("UPDATE hisaab.customers SET preferred_language = $3 WHERE business_id = $1 AND id = $2", [id, recordId, command.preferredLanguage]);
  }
  await audit(sql, id, `${command.type}.${command.id ? "updated" : "created"}`, recordId);
}

async function mutateTask(sql: Sql, id: string, command: TaskCommand) {
  const recordId = command.id ?? randomUUID();
  const [before] = command.id ? await sql.query<{
    title: string; date: string; time: string | null; state: "open" | "completed" | "cancelled";
    priority: "normal" | "high"; repeat: "none" | "weekly"; customerId: string | null; saleId: string | null;
  }>(`SELECT title, due_on::text AS date, left(due_time::text, 5) AS time, state, priority, repeat, customer_id AS "customerId", sale_id AS "saleId"
      FROM hisaab.tasks WHERE business_id = $1 AND id = $2`, [id, recordId]) : [];
  if (command.id && !before) throw new StoreError("Task was not found in this business", 404);

  const taskTitle = command.title ?? before?.title;
  const date = command.date ?? before?.date;
  if (!taskTitle || !date) throw new StoreError("A task needs both a title and a due date", 400);
  const time = command.time === undefined ? (before?.time ?? null) : command.time;
  const state = command.status ?? before?.state ?? "open";
  const priority = command.priority ?? before?.priority ?? "normal";
  const repeat = command.repeat ?? before?.repeat ?? "none";
  const saleId = command.saleId === undefined ? (before?.saleId ?? null) : command.saleId;
  const sale = saleId && (!before || saleId !== before.saleId || command.customerId !== undefined) ? await lookupSale(sql, id, saleId) : null;
  const customerId = command.customerId !== undefined ? command.customerId : sale?.customerId ?? before?.customerId ?? null;
  if (customerId) await requireContact(sql, id, "customers", customerId);
  if (sale && sale.customerId !== customerId) throw new StoreError("Task customer does not match the sale");
  const values = [id, recordId, taskTitle, date, time, state, priority, repeat, customerId, sale?.id ?? saleId];
  if (before) {
    await sql.query(`UPDATE hisaab.tasks SET title = $3, due_on = $4, due_time = $5, state = $6, priority = $7, repeat = $8, customer_id = $9, sale_id = $10, settled_by = NULL
                     WHERE business_id = $1 AND id = $2`, values);
  } else {
    await sql.query(`INSERT INTO hisaab.tasks (business_id, id, title, due_on, due_time, state, priority, repeat, customer_id, sale_id)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, values);
  }
  if (state === "completed" && repeat === "weekly" && before?.state !== "completed") {
    await sql.query(`INSERT INTO hisaab.tasks (business_id, id, title, due_on, due_time, state, priority, repeat, customer_id, sale_id, next_from)
                     VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8, $9, $10) ON CONFLICT (business_id, next_from) DO NOTHING`,
    [id, randomUUID(), taskTitle, relativeDay(date, 7), time, priority, repeat, customerId, sale?.id ?? saleId, recordId]);
  }
  await audit(sql, id, before ? "task.updated" : "task.created", recordId, { state });
}

async function reverseEntry(sql: Sql, id: string, command: Extract<Command, { type: "adjust" }>) {
  const table = storeTables[command.recordType];
  const [source] = await sql.query<{ id: string; amount: string | number }>(`
    SELECT le.id, le.amount_paise AS amount FROM hisaab.ledger_entries le
    JOIN hisaab.${table} record ON record.business_id = le.business_id AND record.id = le.record_id
    WHERE le.business_id = $1 AND le.type = $2 AND le.record_id = $3 AND le.reverses_entry_id IS NULL AND record.reversed_at IS NULL
  `, [id, command.recordType, command.recordId]);
  if (!source) throw new StoreError("Active ledger entry was not found", 404);
  if (command.recordType === "sale") {
    const sale = await lookupSale(sql, id, command.recordId);
    if (safePaise(sale.paidPaise) > 0) throw new StoreError("Reverse the related payments before reversing this sale", 409);
    const [order]=await sql.query<{snapshot:Order}>("SELECT snapshot FROM hisaab.orders WHERE business_id=$1 AND sale_id=$2",[id,command.recordId]);
    if (order?.snapshot.lines.some(line=>line.productId)) {
      if (!v3Enabled("orders") || !v3Enabled("stock")) throw new StoreError("Enable Orders and Inventory before reversing a tracked sale.",409);
      if (!command.stockDecision) throw new StoreError("Confirm whether the goods were returned before reversing this sale.",400);
      await moveOrderStock(sql,id,order.snapshot,command.stockDecision);
    }
  }
  const reversalId = randomUUID();
  await sql.query(`INSERT INTO hisaab.ledger_entries (business_id, id, type, record_id, amount_paise, booked_on, reason, reverses_entry_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [id, reversalId, command.recordType, command.recordId, -safePaise(source.amount), todayInIndia(), command.reason, source.id]);
  await sql.query(`UPDATE hisaab.${table} SET reversed_at = now() WHERE business_id = $1 AND id = $2`, [id, command.recordId]);
  if (command.recordType === "payment") {
    await unlinkPayment(sql,id,command.recordId);
    await sql.query("UPDATE hisaab.tasks SET state = 'open', settled_by = NULL WHERE business_id = $1 AND settled_by = $2", [id, command.recordId]);
    await sql.query("UPDATE hisaab.rule_runs SET title='Receipt reversed', body='Payment reversed. Discard this receipt.' WHERE business_id=$1 AND event_key=$2",[id,"receipt:"+command.recordId]);
  } else if (command.recordType === "sale") {
    await sql.query("UPDATE hisaab.tasks SET state = 'cancelled' WHERE business_id = $1 AND sale_id = $2 AND collection_task AND state = 'open'", [id, command.recordId]);
  }
  await audit(sql, id, `${command.recordType}.reversed`, command.recordId, { reversalId, reason: command.reason });
  if (command.recordType !== "sale") await invalidateCash(sql,id);
}

async function recordPurchase(sql: Sql, id: string, command: Extract<Command, { type: "purchase" }>) {
  await requireContact(sql, id, "suppliers", command.supplierId);
  const [existing] = await sql.query<{ id: string }>(`SELECT id FROM hisaab.purchases WHERE business_id = $1 AND lower(reference) = lower($2)`, [id, command.reference]);
  if (existing) throw new StoreError("A purchase with this reference already exists", 409);
  const recordId = randomUUID();
  await sql.query(`INSERT INTO hisaab.purchases (business_id, id, supplier_id, reference, item, quantity, total_paise, placed_on, due_on)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
  [id, recordId, command.supplierId, command.reference, command.item, command.quantity, command.totalPaise, command.date, command.dueDate]);
  await addLedgerEntry(sql, id, "purchase", recordId, command.totalPaise, command.date);
  await audit(sql, id, "purchase.recorded", recordId);
}

async function recordSupplierPayment(sql: Sql, id: string, command: Extract<Command, { type: "supplier_payment" }>) {
  const [existing] = await sql.query<{ purchaseId: string; amount: string | number; date: string }>(`
    SELECT purchase_id AS "purchaseId", amount_paise AS amount, paid_on::text AS date FROM hisaab.supplier_payments WHERE business_id = $1 AND id = $2
  `, [id, command.requestId]);
  if (existing) {
    if (existing.purchaseId !== command.purchaseId || safePaise(existing.amount) !== command.amountPaise || existing.date !== command.date) {
      throw new StoreError("This payment request ID was already used for a different payment", 409);
    }
    return;
  }
  const [purchase] = await sql.query<{ remaining: string | number }>(`
    SELECT p.total_paise - COALESCE((SELECT SUM(s.amount_paise) FROM hisaab.supplier_payments s
                                   WHERE s.business_id = p.business_id AND s.purchase_id = p.id), 0) AS remaining
    FROM hisaab.purchases p WHERE p.business_id = $1 AND p.id = $2
  `, [id, command.purchaseId]);
  if (!purchase) throw new StoreError("Purchase was not found in this business", 404);
  if (command.amountPaise > safePaise(purchase.remaining)) throw new StoreError("Supplier payment exceeds the purchase balance", 409);
  await sql.query(`INSERT INTO hisaab.supplier_payments (business_id, id, purchase_id, amount_paise, paid_on) VALUES ($1, $2, $3, $4, $5)`,
    [id, command.requestId, command.purchaseId, command.amountPaise, command.date]);
  await addLedgerEntry(sql, id, "supplier_payment", command.requestId, command.amountPaise, command.date);
  await audit(sql, id, "supplier_payment.recorded", command.requestId);
}

export async function applyCommand(sql: Sql, id: string, profile: Profile, command: Command) {
  switch (command.type) {
    case "save_forecast": {
      const updated = await sql.query(`UPDATE hisaab.businesses SET forecast_inputs=$2
        WHERE id=$1 AND (SELECT COUNT(*) FROM hisaab.ledger_entries
        WHERE business_id=$1 AND type IN ('payment','expense','supplier_payment'))=$3 RETURNING id`,
        [id,JSON.stringify(command.inputs),command.cashRevision]);
      if (!updated.length || command.inputs.asOf !== todayInIndia()) throw new StoreError("Cash activity or date changed. Reload and check your opening cash.",409);
      await audit(sql,id,"forecast.saved",id,{horizon:command.inputs.horizon});
      break;
    }
    case "enable_rule":
    case "toggle_rule":
    case "run_rules":
      await changeRule(sql,id,command);
      break;
    case "collection":
    case "collection_batch":
    case "customer_payment":
      await handleCollection(sql, id, command, async (action) => {
        await runAction(sql, id, action, new Map(), todayInIndia());
      });
      break;
    case "profile": {
      if (command.profile.demo !== undefined && command.profile.demo !== profile.demo) throw new StoreError("Business session type cannot be changed", 409);
      await sql.query("UPDATE hisaab.businesses SET profile = $2, updated_at = now() WHERE id = $1", [id, JSON.stringify({ ...profile, ...command.profile })]);
      await audit(sql, id, "profile.updated", id, { fields: Object.keys(command.profile) });
      break;
    }
    case "customer":
    case "supplier":
      await mutateContact(sql, id, command);
      break;
    case "task":
      await mutateTask(sql, id, command);
      break;
    case "reset":
      if (!profile.demo) throw new StoreError("Only a demo business can be reset", 409);
      await sql.query("DELETE FROM hisaab.businesses WHERE id = $1", [id]);
      await sql.query("INSERT INTO hisaab.businesses (id, profile) VALUES ($1, $2)", [id, JSON.stringify(defaultProfile(true))]);
      await seedDemo(sql, id);
      await audit(sql, id, "demo.reset", id);
      break;
    case "adjust":
      await reverseEntry(sql, id, command);
      break;
    case "purchase":
      await recordPurchase(sql, id, command);
      break;
    case "supplier_payment":
      await recordSupplierPayment(sql, id, command);
      break;
  }
}
