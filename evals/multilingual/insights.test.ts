import { describe, expect, it } from "vitest";
import type { Draft, Task } from "../../lib/contracts";
import { answerMetric } from "../../lib/server/answers";
import { todayInIndia } from "../../lib/server/db/database";

const task = (id: string, title: string, date: string): Task => ({ id, title, date, time: null, status: "open", customerId: null, saleId: null, priority: "normal", repeat: "none" });
const workspace: Parameters<typeof answerMetric>[1] = {
  today: "2026-12-25",
  totals: { salesPaise: 9_000_000, receivedPaise: 3_000_000, receivablesPaise: 6_000_000, expensesPaise: 150_000, overduePaise: 5_000_000, payablePaise: 3_000_000, netCashPaise: 2_850_000 },
  customers: [{ id: "a", name: "Sharma Enterprises", email: "", phone: "", outstandingPaise: 5_000_000, aliases: [] }, { id: "b", name: "Patel Stores", email: "", phone: "", outstandingPaise: 1_000_000, aliases: [] }],
  sales: [
    { id: "s1", customerId: "a", reference: "INV-A", amountPaise: 8_000_000, paidPaise: 3_000_000, item: "Hampers", quantity: 200, date: "2026-12-01", dueDate: "2026-12-24" },
    { id: "s2", customerId: "b", reference: "INV-B", amountPaise: 1_000_000, paidPaise: 0, item: "Mugs", quantity: 30, date: "2026-11-10", dueDate: "2026-12-30" },
  ],
  payments: [{ id: "receipt", saleId: "s1", amountPaise: 3_000_000, date: "2026-12-06" }],
  expenses: [{ id: "expense", category: "Transport", description: "Courier", amountPaise: 150_000, date: "2026-12-25" }],
  tasks: [task("past", "Call courier", "2026-12-24"), task("today", "Check stock", "2026-12-25"), task("tomorrow", "Call Sharma", "2026-12-26")],
  purchases: [{ id: "p1", reference: "PO-1", supplierId: "supplier", item: "Hampers", quantity: 100, totalPaise: 4_000_000, paidPaise: 1_000_000, date: "2026-12-01", dueDate: "2026-12-28" }],
};

const draft = (metric: Draft["metric"], period?: Draft["period"]): Draft => ({ metric, period, summary: "A query", clarification: null, actions: [] });

describe("scoped business insights and time", () => {
  it("uses the Kolkata day when the UTC day has not rolled over", () => {
    expect(todayInIndia(new Date("2026-12-24T19:00:00Z"))).toBe("2026-12-25");
  });

  it("answers a Hindi month-scoped largest receivable using concrete ledger records", () => {
    const result = answerMetric(draft("largest_receivable", "month"), workspace, "hi-IN");
    expect(result).toContain("Sharma Enterprises");
    expect(result).toContain("₹50,000");
    expect(result).toContain("इस महीने");
    expect(result).not.toContain("Patel Stores");
  });

  it("uses the correct Kannada task date instead of all overdue tasks", () => {
    const result = answerMetric({ ...draft("today"), taskDate: "2026-12-26" }, workspace, "kn-IN");
    expect(result).toContain("2026-12-26");
    expect(result).toContain("Call Sharma");
    expect(result).not.toContain("Call courier");
  });

  it("does not count previous-week receipts in a this-week summary", () => {
    expect(answerMetric(draft("cash_received", "week"), workspace, "en-IN")).toContain("₹0");
    expect(answerMetric(draft("cash_received", "month"), workspace, "en-IN")).toContain("₹30,000");
  });

  it("reports overdue invoice references for follow-up", () => {
    const result = answerMetric(draft("overdue"), workspace, "en-IN");
    expect(result).toContain("INV-A");
    expect(result).not.toContain("INV-B");
  });

  it("uses remaining amounts rather than original supplier invoices for payables", () => {
    expect(answerMetric(draft("payables", "month"), workspace, "en-IN")).toContain("₹30,000");
  });
});
