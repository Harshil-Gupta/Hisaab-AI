import type { Customer, DocumentRecord, Expense, Message, Payment, Plan, Profile, Purchase, PurchaseRequest, Sale, Supplier, SupplierPayment, Task, Totals, Workspace } from "../../contracts";
import { relativeDay, safePaise, StoreError, todayInIndia, type Sql } from "./database";
import { features } from "../v3";
import { readOrders } from "../v3/orders";
import { readProducts } from "../v3/stock";
import { readBankRows } from "../v3/reconciliation";
import type { AutomationRule, CollectionEvent, ForecastInputs, RuleSpec, RuleRun } from "../../contracts";

type SqlAmount = string | number;
type SaleRow = Omit<Sale, "amountPaise" | "paidPaise"> & { amountPaise: SqlAmount; paidPaise: SqlAmount };
type PaymentRow = Omit<Payment, "amountPaise"> & { amountPaise: SqlAmount };
type ExpenseRow = Omit<Expense, "amountPaise"> & { amountPaise: SqlAmount };
type PurchaseRow = Omit<Purchase, "totalPaise" | "paidPaise"> & { totalPaise: SqlAmount; paidPaise: SqlAmount };
type SupplierPaymentRow = Omit<SupplierPayment, "amountPaise"> & { amountPaise: SqlAmount };
type MessageRow = Omit<Message, "planId"> & { planId: string | null };
const cashHistoryDays = 90;

export const planProjection = `id, state AS status, draft, request_text AS text, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt", results`;

function sum(rows: number[]) {
  return safePaise(rows.reduce((total, amount) => total + amount, 0));
}

function balanceBy<T>(rows: T[], key: (row: T) => string, balance: (row: T) => number) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const id = key(row);
    totals.set(id, safePaise((totals.get(id) ?? 0) + balance(row)));
  }
  return totals;
}

export async function readWorkspace(sql: Sql, id: string, includeExtensions = true): Promise<Workspace> {
  // All writers lock the same row before changes, so the individual reads below see one consistent workspace.
  const [business] = await sql.query<{ profile: Profile; forecast:ForecastInputs|null }>("SELECT profile, forecast_inputs AS forecast FROM hisaab.businesses WHERE id = $1 FOR SHARE", [id]);
  if (!business) throw new StoreError("Business session was not found", 404);

  const today = todayInIndia();
  const [cash] = await sql.query<{revision:number}>(`SELECT COUNT(*)::int AS revision FROM hisaab.ledger_entries
    WHERE business_id=$1 AND type IN ('payment','expense','supplier_payment')`,[id]);
  const customerRows = await sql.query<Omit<Customer, "outstandingPaise">>(
    'SELECT id, name, phone, email, aliases, preferred_language AS "preferredLanguage" FROM hisaab.customers WHERE business_id = $1 ORDER BY name, id', [id],
  );
  const supplierRows = await sql.query<Omit<Supplier, "payablePaise">>(
    "SELECT id, name, phone, email FROM hisaab.suppliers WHERE business_id = $1 ORDER BY name, id", [id],
  );
  const saleRows = await sql.query<SaleRow>(`
    SELECT s.id, s.customer_id AS "customerId", s.reference, s.item, s.quantity, s.amount_paise AS "amountPaise",
           COALESCE(p.paid, 0) AS "paidPaise", s.booked_on::text AS date, s.due_on::text AS "dueDate"
    FROM hisaab.sales s
    LEFT JOIN (
      SELECT business_id, sale_id, SUM(amount_paise) AS paid
      FROM hisaab.payments WHERE business_id = $1 AND reversed_at IS NULL GROUP BY business_id, sale_id
    ) p ON p.business_id = s.business_id AND p.sale_id = s.id
    WHERE s.business_id = $1 AND s.reversed_at IS NULL ORDER BY s.booked_on DESC, s.id
  `, [id]);
  const sales = saleRows.map((row) => ({ ...row, amountPaise: safePaise(row.amountPaise), paidPaise: safePaise(row.paidPaise) }));
  const paymentRows = await sql.query<PaymentRow>(`
    SELECT id, sale_id AS "saleId", amount_paise AS "amountPaise", received_on::text AS date
    FROM hisaab.payments WHERE business_id = $1 AND reversed_at IS NULL ORDER BY received_on DESC, id
  `, [id]);
  const payments = paymentRows.map((row) => ({ ...row, amountPaise: safePaise(row.amountPaise) }));
  const expenseRows = await sql.query<ExpenseRow>(`
    SELECT id, category, description, amount_paise AS "amountPaise", incurred_on::text AS date
    FROM hisaab.expenses WHERE business_id = $1 AND reversed_at IS NULL ORDER BY incurred_on DESC, id
  `, [id]);
  const expenses = expenseRows.map((row) => ({ ...row, amountPaise: safePaise(row.amountPaise) }));
  const purchaseRows = await sql.query<PurchaseRow>(`
    SELECT p.id, p.supplier_id AS "supplierId", p.reference, p.item, p.quantity, p.total_paise AS "totalPaise",
           COALESCE(s.paid, 0) AS "paidPaise", p.placed_on::text AS date, p.due_on::text AS "dueDate"
    FROM hisaab.purchases p
    LEFT JOIN (
      SELECT business_id, purchase_id, SUM(amount_paise) AS paid
      FROM hisaab.supplier_payments WHERE business_id = $1 GROUP BY business_id, purchase_id
    ) s ON s.business_id = p.business_id AND s.purchase_id = p.id
    WHERE p.business_id = $1 ORDER BY p.placed_on DESC, p.id
  `, [id]);
  const purchases = purchaseRows.map((row) => ({ ...row, totalPaise: safePaise(row.totalPaise), paidPaise: safePaise(row.paidPaise) }));
  const supplierPaymentRows = await sql.query<SupplierPaymentRow>(`
    SELECT id, purchase_id AS "purchaseId", amount_paise AS "amountPaise", paid_on::text AS date
    FROM hisaab.supplier_payments WHERE business_id = $1 ORDER BY paid_on DESC, id
  `, [id]);
  const supplierPayments = supplierPaymentRows.map((row) => ({ ...row, amountPaise: safePaise(row.amountPaise) }));
  const purchaseRequests = await sql.query<PurchaseRequest>(`
    SELECT id, supplier_id AS "supplierId", item, quantity, 'draft' AS status, created_on::text AS date
    FROM hisaab.purchase_requests WHERE business_id = $1 AND archived_at IS NULL ORDER BY created_on DESC, id
  `, [id]);
  const tasks = await sql.query<Task>(`
    SELECT id, title, due_on::text AS date, left(due_time::text, 5) AS time,
           state AS status, customer_id AS "customerId", sale_id AS "saleId", priority, repeat
    FROM hisaab.tasks WHERE business_id = $1 ORDER BY due_on, due_time, id
  `, [id]);
  const collectionEvents = await sql.query<CollectionEvent>(`
    SELECT id, sale_id AS "saleId", kind, body AS text, scheduled_on::text AS date, language,
           balance_paise AS "balancePaise", to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
    FROM hisaab.collection_events WHERE business_id = $1 ORDER BY created_at DESC, id
  `, [id]);
  const rules = await sql.query<{ spec: RuleSpec } & Pick<AutomationRule, "id"|"enabled"|"createdAt"|"enabledOn">>(`
    SELECT id, spec, enabled, enabled_on::text AS "enabledOn",
           to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
    FROM hisaab.rules WHERE business_id = $1 ORDER BY created_at DESC, id
  `, [id]);
  const ruleRuns = await sql.query<RuleRun>(`
    SELECT id, rule_id AS "ruleId", title, body AS text, sale_id AS "saleId",
           to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
    FROM hisaab.rule_runs WHERE business_id = $1 ORDER BY created_at DESC, id LIMIT 100
  `, [id]);
  const documents = await sql.query<{ record: DocumentRecord }>(`
    SELECT record FROM hisaab.documents WHERE business_id = $1 ORDER BY record->>'createdAt' DESC, id
  `, [id]);
  const plans = await sql.query<Plan>(`
    SELECT ${planProjection} FROM hisaab.plans WHERE business_id = $1 ORDER BY created_at DESC, id LIMIT 100
  `, [id]);
  const messages = await sql.query<MessageRow>(`
    SELECT * FROM (
      SELECT id, role, content AS text, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt", plan_id AS "planId", handoff
      FROM hisaab.messages WHERE business_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100
    ) recent ORDER BY "createdAt", id
  `, [id]);

  const outstanding = (sale: Sale) => sale.amountPaise - sale.paidPaise;
  const payable = (purchase: Purchase) => purchase.totalPaise - purchase.paidPaise;
  const byCustomer = balanceBy(sales, (sale) => sale.customerId, outstanding);
  const bySupplier = balanceBy(purchases, (purchase) => purchase.supplierId, payable);
  const received = sum(payments.map((payment) => payment.amountPaise));
  const expenseTotal = sum(expenses.map((expense) => expense.amountPaise));
  const supplierTotal = sum(supplierPayments.map((payment) => payment.amountPaise));
  const totals: Totals = {
    salesPaise: sum(sales.map((sale) => sale.amountPaise)), receivedPaise: received,
    receivablesPaise: sum(sales.map(outstanding)), expensesPaise: expenseTotal,
    overduePaise: sum(sales.filter((sale) => sale.dueDate !== null && sale.dueDate < today).map(outstanding)),
    payablePaise: sum(purchases.map(payable)), netCashPaise: safePaise(received - expenseTotal - supplierTotal),
  };

  const receivedSeries = balanceBy(payments, (payment) => payment.date, (payment) => payment.amountPaise);
  const paidSeries = balanceBy([...expenses, ...supplierPayments], (payment) => payment.date, (payment) => payment.amountPaise);
  const series = Array.from({ length: cashHistoryDays }, (_, index) => {
    const date = relativeDay(today, index - cashHistoryDays + 1);
    return { date, receivedPaise: receivedSeries.get(date) ?? 0, paidPaise: paidSeries.get(date) ?? 0 };
  });
  const v3=features();
  return {
    v3,
    orders:includeExtensions && v3.orders ? await readOrders(sql,id) : undefined,
    products:includeExtensions && v3.stock ? await readProducts(sql,id) : undefined,
    bankRows:includeExtensions && v3.reconciliation ? await readBankRows(sql,id) : undefined,
    profile: business.profile,
    cashRevision:cash.revision, forecastInputs:business.forecast ?? undefined,
    rules: rules.map(({ spec, ...row }) => ({ ...row, ...spec })), ruleRuns,
    collectionEvents: collectionEvents.map((event) => ({ ...event, balancePaise: safePaise(event.balancePaise) })),
    customers: customerRows.map((row) => ({ ...row, outstandingPaise: byCustomer.get(row.id) ?? 0 })),
    suppliers: supplierRows.map((row) => ({ ...row, payablePaise: bySupplier.get(row.id) ?? 0 })),
    sales, payments, expenses, tasks, purchases, supplierPayments, purchaseRequests, totals, series, plans, today,
    messages: messages.map(({ planId, ...message }) => planId ? { ...message, planId } : message),
    documents: documents.map(({ record }) => record),
    mode: "mock",
  };
}
