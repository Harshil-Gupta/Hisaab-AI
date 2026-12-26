import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Action, Draft } from "../../lib/contracts";
import { scopedTransaction } from "../../lib/server/db/database";
import { closeDatabase, createWorkspace, executePlan, getPlan, getWorkspace, mutateWorkspace, saveMessage, savePlan } from "../../lib/server/store";

const day = "2026-12-29";
const draft = (actions: Action[]): Draft => ({ summary: "Review planned changes", actions, clarification: null, metric: null });
const expense = (id = "expense", dependsOn: string[] = []): Action => ({
  id, dependsOn, type: "expense", amountPaise: 250000, description: "Transport bill", category: "Logistics",
});

async function workspace(demo = false) {
  const id = randomUUID();
  await createWorkspace(id, demo);
  return id;
}

beforeAll(() => {
  vi.stubEnv("HISAAB_DATA_DIR", "memory://");
  vi.stubEnv("DATABASE_URL", "");
});

afterAll(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
});

describe("approved multi-action execution", () => {
  it("writes sale, advance, reminder, and unsent draft only after confirmation", async () => {
    const id = await workspace(true);
    const initial = await getWorkspace(id);
    const plan = await savePlan(id, "Sharma gift hampers and advance", draft([
      { id: "advance", type: "payment", saleId: "order", amountPaise: 3000000, dependsOn: ["order"] },
      { id: "reminder", type: "reminder", title: "Collect remaining balance", customerId: "cust-sharma", saleId: "order", date: day, time: null, dependsOn: ["advance"] },
      { id: "order", type: "sale", customerId: "cust-sharma", amountPaise: 8000000, quantity: 200, item: "Gift Hampers", dueDate: day, dependsOn: [] },
      { id: "supplier", type: "purchase_request", supplierId: null, item: "Gift Hampers", quantity: 100, dependsOn: [] },
    ]));
    expect((await getWorkspace(id)).totals).toEqual(initial.totals);
    const result = await executePlan(id, plan.id);
    expect(result.status).toBe("completed");
    const current = await getWorkspace(id);
    expect(current.totals.receivablesPaise - initial.totals.receivablesPaise).toBe(5000000);
    const saleId = result.results.find((action) => action.id === "order")?.recordId;
    expect(current.tasks.find((task) => task.saleId === saleId)?.date).toBe(day);
    expect(current.purchaseRequests).toEqual([expect.objectContaining({ status: "draft", supplierId: null, quantity: 100 })]);
  });

  it("rolls back already-written actions if a later dependent operation fails", async () => {
    const id = await workspace();
    const plan = await savePlan(id, "Draft expense plus unallocated payment", draft([
      expense(), { id: "orphan", type: "payment", saleId: "unknown", amountPaise: 400000, dependsOn: ["expense"] },
    ]));
    const result = await executePlan(id, plan.id);
    expect(result.status).toBe("failed");
    expect(result.results.map((action) => action.status)).toEqual(["cancelled", "failed"]);
    expect((await getWorkspace(id)).expenses).toEqual([]);
  });

  it("does not repeat a confirmed write when the same plan is retried", async () => {
    const id = await workspace();
    const plan = await savePlan(id, "Transport expense", draft([expense()]));
    const [first, second] = await Promise.all([executePlan(id, plan.id), executePlan(id, plan.id)]);
    expect(first).toEqual(second);
    expect((await getWorkspace(id)).expenses).toHaveLength(1);
  });

  it("reuses the same proposed plan for repeated normalized input", async () => {
    const id = await workspace();
    const first = await savePlan(id, "Transport expense", draft([expense()]));
    const second = await savePlan(id, " Transport   EXPENSE ", draft([expense()]));
    expect(second.id).toBe(first.id);
  });

  it("blocks a just-completed financial instruction and permits it after the duplicate window", async () => {
    const id = await workspace();
    const first = await savePlan(id, "Transport expense", draft([expense()]));
    await executePlan(id, first.id);
    await expect(savePlan(id, " Transport   EXPENSE ", draft([expense()]))).rejects.toMatchObject({ status: 409 });
    await scopedTransaction(id, async (sql) => {
      await sql.query(`UPDATE hisaab.plans SET resolved_at = clock_timestamp() - INTERVAL '3 minutes' WHERE business_id = $1 AND id = $2`,
        [id, first.id]);
    });
    const second = await savePlan(id, "Transport expense", draft([expense()]));
    expect(second.id).not.toBe(first.id);
  });

  it("stores a terminal assistant reply only once when confirms overlap", async () => {
    const id = await workspace();
    const plan = await savePlan(id, "Transport expense", draft([expense()]));
    await executePlan(id, plan.id);
    await Promise.all([
      saveMessage(id, "assistant", "Expense recorded", plan.id, `plan-result-${plan.id}`),
      saveMessage(id, "assistant", "Expense recorded", plan.id, `plan-result-${plan.id}`),
    ]);
    expect((await getWorkspace(id)).messages).toEqual([expect.objectContaining({ text: "Expense recorded", planId: plan.id })]);
  });

  it("replaces a corrected proposal without writing the original", async () => {
    const id = await workspace();
    const original = await savePlan(id, "Expense 2500", draft([expense()]));
    const corrected = { ...expense(), type: "expense" as const, category: "Logistics", description: "Transport bill", amountPaise: 150000 };
    const replacement = await savePlan(id, "Sorry, 1500", draft([corrected]), original.id);
    expect((await getPlan(id, original.id))?.status).toBe("cancelled");
    await expect(executePlan(id, original.id)).rejects.toMatchObject({ status: 409 });
    await executePlan(id, replacement.id);
    expect((await getWorkspace(id)).expenses).toEqual([expect.objectContaining({ amountPaise: 150000 })]);
  });

  it.each([
    ["cyclic dependencies", [expense("a", ["b"]), expense("b", ["a"])]],
    ["duplicate action IDs", [expense("same"), expense("same")]],
    ["missing dependency", [expense("a", ["missing"])]],
  ])("rejects %s before a preview can be confirmed", async (_, actions) => {
    const id = await workspace();
    await expect(savePlan(id, "Broken dependency", draft(actions))).rejects.toMatchObject({ status: 422 });
  });

  it("creates a single following occurrence when a repeated reminder is completed twice", async () => {
    const id = await workspace();
    await mutateWorkspace(id, { type: "task", title: "Weekly collections", date: day, time: "11:00", repeat: "weekly" });
    const [task] = (await getWorkspace(id)).tasks;
    await Promise.all([
      mutateWorkspace(id, { type: "task", id: task.id, status: "completed" }),
      mutateWorkspace(id, { type: "task", id: task.id, status: "completed" }),
    ]);
    const current = (await getWorkspace(id)).tasks;
    expect(current).toHaveLength(2);
    expect(current[1]).toMatchObject({ date: "2027-01-05", time: "11:00", status: "open", repeat: "weekly" });
  });

  it("persists the weekly schedule of a confirmed assistant reminder", async () => {
    const id = await workspace();
    const plan = await savePlan(id, "Every Tuesday, remind me about collections at 11", draft([
      { id: "reminder", type: "reminder", title: "Collections", date: day, time: "11:00", customerId: null, saleId: null, dependsOn: [], repeat: "weekly" },
    ]));
    await executePlan(id, plan.id);
    const [task] = (await getWorkspace(id)).tasks;
    expect(task).toMatchObject({ date: day, time: "11:00", status: "open", repeat: "weekly" });
    await mutateWorkspace(id, { type: "task", id: task.id, status: "completed" });
    expect((await getWorkspace(id)).tasks[1]).toMatchObject({ date: "2027-01-05", time: "11:00", status: "open", repeat: "weekly" });
  });

  it("resets a demo without affecting a different workspace", async () => {
    const [first, second] = await Promise.all([workspace(true), workspace()]);
    await mutateWorkspace(first, { type: "profile", profile: { name: "Edited demo" } });
    await mutateWorkspace(second, { type: "profile", profile: { name: "Private business" } });
    await mutateWorkspace(first, { type: "reset" });
    expect((await getWorkspace(first)).profile.name).toBe("Utsav Corporate Gifts");
    expect((await getWorkspace(second)).profile.name).toBe("Private business");
    await expect(mutateWorkspace(second, { type: "reset" })).rejects.toMatchObject({ status: 409 });
  });
});
