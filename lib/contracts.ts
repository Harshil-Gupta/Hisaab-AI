import { z } from "zod";

export const languages = ["en-IN", "hi-IN", "hinglish", "kn-IN"] as const;
export const languageSchema = z.enum(languages);
export type Language = z.infer<typeof languageSchema>;
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const label = z.string().trim().min(1).max(200);
const paise = z.number().int().positive().max(1_000_000_000_000);
const quantity = z.number().int().positive().max(1_000_000);
const actionFields = { id: z.string().min(1).max(60), dependsOn: z.array(z.string().max(60)).max(8) };

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ ...actionFields, type: z.literal("sale"), customerId: label, amountPaise: paise, item: label, quantity, dueDate: dateSchema.nullable() }),
  z.object({ ...actionFields, type: z.literal("payment"), saleId: label, amountPaise: paise }),
  z.object({ ...actionFields, type: z.literal("expense"), amountPaise: paise, category: label, description: label }),
  z.object({ ...actionFields, type: z.literal("reminder"), title: label, date: dateSchema, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(), customerId: label.nullable(), saleId: label.nullable(), repeat: z.enum(["none", "weekly"]).optional() }),
  z.object({ ...actionFields, type: z.literal("purchase_request"), supplierId: label.nullable(), item: label, quantity }),
]);
export type Action = z.infer<typeof actionSchema>;
export const metrics = ["largest_receivable", "cash_received", "overdue", "expenses", "sales", "payables", "today", "briefing"] as const;
export const metricSchema = z.enum(metrics);
export type Metric = z.infer<typeof metricSchema>;
export const draftSchema = z.object({
  summary: z.string().trim().min(1).max(1600),
  clarification: z.string().trim().min(1).max(600).nullable(),
  actions: z.array(actionSchema).max(8),
  metric: metricSchema.nullable(),
  period: z.enum(["all", "week", "month"]).nullable().optional(),
  taskDate: dateSchema.nullable().optional(),
});
export type Draft = z.infer<typeof draftSchema>;

export type Profile = { name: string; owner: string; category: string; phone: string; email: string; language: Language; currency: "INR"; timezone: "Asia/Kolkata"; gstin: string; demo: boolean };
export type Customer = { id: string; name: string; phone: string; email: string; aliases: string[]; outstandingPaise: number; preferredLanguage?: Language | null };
export type Supplier = { id: string; name: string; phone: string; email: string; payablePaise: number };
export type Sale = { id: string; customerId: string; reference: string; item: string; quantity: number; amountPaise: number; paidPaise: number; date: string; dueDate: string | null };
export type Payment = { id: string; saleId: string; amountPaise: number; date: string };
export type Expense = { id: string; category: string; description: string; amountPaise: number; date: string };
export type Task = { id: string; title: string; date: string; time: string | null; status: "open" | "completed" | "cancelled"; customerId: string | null; saleId: string | null; priority: "normal" | "high"; repeat: "none" | "weekly" };
export type Purchase = { id: string; supplierId: string; reference: string; item: string; quantity: number; totalPaise: number; paidPaise: number; date: string; dueDate: string | null };
export type SupplierPayment = { id: string; purchaseId: string; amountPaise: number; date: string };
export type PurchaseRequest = { id: string; supplierId: string | null; item: string; quantity: number; status: "draft"; date: string };
export type Totals = { salesPaise: number; receivedPaise: number; receivablesPaise: number; expensesPaise: number; overduePaise: number; payablePaise: number; netCashPaise: number };
export type SeriesPoint = { date: string; receivedPaise: number; paidPaise: number };
export type Execution = { id: string; type: Action["type"]; status: "completed" | "failed" | "cancelled"; recordId?: string; detail: string };
export type Plan = { id: string; status: "proposed" | "completed" | "failed" | "cancelled"; draft: Draft; text: string; createdAt: string; results: Execution[] };
export type Message = { id: string; role: "user" | "assistant"; text: string; createdAt: string; planId?: string; handoff?:import("./v3/assistant").Handoff | null };

export const invoiceSchema = z.object({
  number: z.string().max(120).nullable(), supplier: z.string().max(200).nullable(), customer: z.string().max(200).nullable(),
  issueDate: dateSchema.nullable(), dueDate: dateSchema.nullable(), purchaseOrder: z.string().max(120).nullable(),
  lines: z.array(z.object({ item: label, quantity: z.number().positive().max(1_000_000).nullable(), unitPaise: paise.nullable(), totalPaise: paise.nullable() })).max(100),
  taxPaise: paise.or(z.literal(0)).nullable(), discountPaise: paise.or(z.literal(0)).nullable(), totalPaise: paise.nullable(), payment: z.string().max(300).nullable(),
});
export type Invoice = z.infer<typeof invoiceSchema>;
export type DocumentRecord = { id: string; name: string; invoice: Invoice; createdAt: string; reviewed: boolean; source: "mock" | "sarvam" };
export type Finding = { severity: "warning" | "info"; title: string; detail: string };
export type CollectionEvent = {
  id: string; saleId: string; kind: "draft" | "promise" | "note" | "followup";
  text: string; date: string | null; createdAt: string; language: Language | null;
  balancePaise: number;
};
export const ruleSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind:z.literal("overdue"), threshold:z.number().int().min(1).max(365), draft:z.boolean() }),
  z.strictObject({ kind:z.literal("missed"), threshold:z.literal(0), draft:z.boolean() }),
  z.strictObject({ kind:z.literal("weekly"), threshold:z.number().int().min(0).max(6), draft:z.literal(false) }),
  z.strictObject({ kind:z.literal("discrepancy"), threshold:z.number().int().min(1).max(100), draft:z.literal(false) }),
  z.strictObject({ kind:z.literal("receipt"), threshold:z.literal(0), draft:z.literal(true) }),
]);
export type RuleSpec = { kind:"overdue"|"missed"|"weekly"|"discrepancy"|"receipt"; threshold:number; draft:boolean };
export type AutomationRule = RuleSpec & { id:string; enabled:boolean; createdAt:string; enabledOn?:string };
export type RuleRun = { id:string; ruleId:string; title:string; text:string; saleId:string|null; createdAt:string };
const forecastAmount = z.number().int().min(0).max(1_000_000_000_000);
const percent = z.number().int().min(0).max(100);
export const forecastSchema = z.strictObject({
  asOf:dateSchema, horizon:z.union([z.literal(7),z.literal(14),z.literal(30)]),
  openingPaise:forecastAmount.nullable(), expensePaise:forecastAmount, spendPaise:forecastAmount,
  rates:z.tuple([percent,percent,percent]).refine(([low,mid,high])=>low<=mid && mid<=high),
});
export type ForecastInputs = z.infer<typeof forecastSchema>;
export type Workspace = {
  v3?: Record<"orders"|"stock"|"reconciliation"|"reports"|"assistant",boolean>;
  orders?: import("./v3/orders").Order[];
  products?: import("./v3/stock").Product[];
  bankRows?: import("./v3/reconciliation").BankRow[];
  forecastInputs?: ForecastInputs;
  cashRevision?: number;
  rules?: AutomationRule[];
  ruleRuns?: RuleRun[];
  collectionEvents?: CollectionEvent[];
  profile: Profile; customers: Customer[]; suppliers: Supplier[]; sales: Sale[]; payments: Payment[]; expenses: Expense[];
  tasks: Task[]; purchases: Purchase[]; supplierPayments?: SupplierPayment[]; purchaseRequests: PurchaseRequest[]; documents: DocumentRecord[];
  totals: Totals; series: SeriesPoint[]; plans: Plan[]; messages: Message[]; today: string; mode: "mock" | "sarvam";
};
export type AssistantReply = { text: string; plan?: Plan; source: "mock" | "sarvam"; workspace: Workspace };
export type DocumentReply = { document: DocumentRecord; findings: Finding[]; workspace: Workspace };

export const demoCommand = "Sharma ji ko 200 gift hampers bheje hain, total 80,000 ka order hai, 30,000 advance aa gaya hai. Baaki payment Monday ko yaad dila dena aur supplier se 100 aur hampers mangwane hain.";
export const sampleVoiceTranscript = "I sent 200 gift hampers to Sharma Enterprises for 80,000 rupees. We received 30,000 rupees in advance. Remind me to collect the balance on Monday, and draft a purchase request for 100 more gift hampers.";

export function formatMoney(paise: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(paise / 100);
}
