import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Action, Draft } from "../../lib/contracts";
import { scopedTransaction } from "../../lib/server/db/database";
import { closeDatabase, createWorkspace, executePlan, getWorkspace, mutateWorkspace, savePlan, workspaceExists } from "../../lib/server/store";

const draft = (actions: Action[]): Draft => ({ summary: "Review ledger operations", actions, clarification: null, metric: null });
const sale = (customerId: string, amountPaise = 8000000): Extract<Action, { type: "sale" }> => ({
  id: "sale", type: "sale", customerId, amountPaise, item: "Gift Hampers", quantity: 200, dueDate: null, dependsOn: [],
});

async function workspace(demo = false) {
  const id = randomUUID();
  await createWorkspace(id, demo);
  return id;
}

async function client(id: string, name = "Test Retailer") {
  await mutateWorkspace(id, { type: "customer", name });
  return (await getWorkspace(id)).customers.find((customer) => customer.name === name)!;
}

beforeAll(() => {
  vi.stubEnv("HISAAB_DATA_DIR", "memory://");
  vi.stubEnv("DATABASE_URL", "");
});

afterAll(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
});

describe("deterministic financial ledger", () => {
  it("seeds internally consistent synthetic records", async () => {
    const data = await getWorkspace(await workspace(true));
    expect(data.customers).toHaveLength(20);
    expect(data.suppliers).toHaveLength(8);
    expect(data.sales).toHaveLength(60);
    expect(data.payments).toHaveLength(40);
    expect(data.expenses).toHaveLength(30);
    expect(data.documents).toHaveLength(10);
    expect(data.tasks).toHaveLength(15);
    expect(data.totals.receivablesPaise).toBe(data.totals.salesPaise - data.totals.receivedPaise);
    expect(data.sales.every((record) => record.paidPaise <= record.amountPaise)).toBe(true);
    expect(data.purchases.every((record) => record.paidPaise <= record.totalPaise)).toBe(true);
    expect(data.customers.reduce((total, record) => total + record.outstandingPaise, 0)).toBe(data.totals.receivablesPaise);
    expect(data.totals.overduePaise).toBeGreaterThan(0);
  });

  it("returns zero metrics for a new private workspace", async () => {
    const data = await getWorkspace(await workspace());
    expect(data.sales).toEqual([]);
    expect(data.totals).toEqual({ salesPaise: 0, receivedPaise: 0, receivablesPaise: 0, expensesPaise: 0, overduePaise: 0, payablePaise: 0, netCashPaise: 0 });
  });

  it("returns whether a session's workspace actually exists", async () => {
    const id = randomUUID();
    expect(await workspaceExists(id)).toBe(false);
    await createWorkspace(id, false);
    expect(await workspaceExists(id)).toBe(true);
  });

  it("calculates a partial payment exactly in paise", async () => {
    const id = await workspace();
    const customer = await client(id);
    const plan = await savePlan(id, "Sale plus partial payment", draft([
      sale(customer.id, 150001),
      { id: "advance", type: "payment", saleId: "sale", amountPaise: 50002, dependsOn: ["sale"] },
    ]));
    await executePlan(id, plan.id);
    const data = await getWorkspace(id);
    expect(data.totals).toMatchObject({ salesPaise: 150001, receivedPaise: 50002, receivablesPaise: 99999, netCashPaise: 50002 });
    expect(data.customers[0].outstandingPaise).toBe(99999);
  });

  it.each([-1, 0, 1.5])("rejects invalid sale amount %s", async (value) => {
    const id = await workspace();
    await expect(savePlan(id, "Bad sale", draft([sale("cust", value)]))).rejects.toMatchObject({ status: 400 });
    expect((await getWorkspace(id)).plans).toHaveLength(0);
  });

  it("honours overpayment limits when concurrent plans target the same invoice", async () => {
    const id = await workspace();
    const customer = await client(id);
    const original = await savePlan(id, "Invoice a hundred rupees", draft([sale(customer.id, 10000)]));
    await executePlan(id, original.id);
    const [record] = (await getWorkspace(id)).sales;
    const plans = await Promise.all([7000, 8000].map((amountPaise) => savePlan(id, `Payment ${amountPaise} paise`, draft([
      { id: "payment", type: "payment", amountPaise, saleId: record.id, dependsOn: [] },
    ]))));
    const results = await Promise.all(plans.map((plan) => executePlan(id, plan.id)));
    expect(results.map((result) => result.status).toSorted()).toEqual(["completed", "failed"]);
    const current = await getWorkspace(id);
    expect(current.payments).toHaveLength(1);
    expect(current.totals.receivablesPaise).toBe(10000 - current.payments[0].amountPaise);
  });

  it("creates a traceable reversal without reusing a historical record", async () => {
    const id = await workspace();
    const plan = await savePlan(id, "Record a travel expense", draft([
      { id: "expense", type: "expense", amountPaise: 120050, category: "Travel", description: "Courier", dependsOn: [] },
    ]));
    const executed = await executePlan(id, plan.id);
    const expenseId = executed.results[0].recordId!;
    const reversal = { type: "adjust", recordType: "expense", recordId: expenseId, reason: "Duplicate expense slip", confirmed: true };
    await mutateWorkspace(id, reversal);
    const data = await getWorkspace(id);
    expect(data.expenses).toHaveLength(0);
    expect(data.totals.expensesPaise).toBe(0);
    expect(data.plans[0].results[0].recordId).toBe(expenseId);
    await expect(mutateWorkspace(id, reversal)).rejects.toMatchObject({ status: 404 });
  });

  it("requires confirmation before a manual adjustment", async () => {
    const id = await workspace();
    await expect(mutateWorkspace(id, { type: "adjust", recordType: "expense", recordId: "sample", reason: "Wrong amount" })).rejects.toMatchObject({ status: 400 });
  });

  it("does not allow the same supplier payment request ID to post twice", async () => {
    const id = await workspace(true);
    const initial = await getWorkspace(id);
    const purchase = initial.purchases.find(({ reference }) => reference === "PO-1001")!;
    const command = { type: "supplier_payment", purchaseId: purchase.id, amountPaise: 100001, date: initial.today, confirmed: true, requestId: randomUUID() };
    await mutateWorkspace(id, command);
    await mutateWorkspace(id, command);
    const updated = await getWorkspace(id);
    expect(updated.purchases.find((record) => record.id === purchase.id)?.paidPaise).toBe(100001);
    expect(updated.totals.payablePaise).toBe(initial.totals.payablePaise - 100001);
    expect(updated.totals.netCashPaise).toBe(initial.totals.netCashPaise - 100001);
    await expect(mutateWorkspace(id, { ...command, amountPaise: 100002 })).rejects.toMatchObject({ status: 409 });
  });

  it("isolates transactions and links across businesses", async () => {
    const first = await workspace();
    const second = await workspace();
    const customer = await client(first);
    const plan = await savePlan(first, "Book sale", draft([sale(customer.id)]));
    await expect(executePlan(second, plan.id)).rejects.toMatchObject({ status: 404 });
    const bad = await savePlan(second, "Book sale", draft([sale(customer.id)]));
    expect(await executePlan(second, bad.id)).toMatchObject({ status: "failed" });
    expect((await getWorkspace(first)).sales).toHaveLength(0);
    expect((await getWorkspace(second)).sales).toHaveLength(0);
  });

  it("enforces the database business scope for a non-privileged application role", async () => {
    const [first, second] = await Promise.all([workspace(), workspace()]);
    await Promise.all([client(first, "First tenant's customer"), client(second, "Second tenant's customer")]);
    await scopedTransaction(first, async (sql) => {
      await sql.exec(`CREATE ROLE ledger_regression NOLOGIN;
        GRANT USAGE ON SCHEMA hisaab TO ledger_regression;
        GRANT SELECT, INSERT ON hisaab.customers TO ledger_regression`);
    });
    await scopedTransaction(first, async (sql) => {
      await sql.exec("SET LOCAL ROLE ledger_regression");
      // Deliberately omit business_id here so this assertion covers the database policy, not the repository filter.
      expect(await sql.query("SELECT name FROM hisaab.customers")).toEqual([{ name: "First tenant's customer" }]);
    });
    await expect(scopedTransaction(first, async (sql) => {
      await sql.exec("SET LOCAL ROLE ledger_regression");
      return sql.query("INSERT INTO hisaab.customers (business_id, id, name) VALUES ($1, $2, $3)",
        [second, "cross-scope", "Out of scope"]);
    })).rejects.toMatchObject({ code: "42501" });
  });
});
