import { randomUUID } from "node:crypto";
import { z } from "zod";
import { draftSchema, invoiceSchema, type DocumentRecord, type Draft, type Message, type Plan, type Workspace } from "../contracts";
import { lockWorkspace, runMigration, scopedTransaction, StoreError, type Sql } from "./db/database";
import { applyCommand, audit, commandSchema, commitActions, orderedActions } from "./db/operations";
import { planProjection, readWorkspace } from "./db/read-model";
import { defaultProfile, seedDemo } from "./db/seed";
import { runRules } from "./db/autopilot";
import { isV3Command, prepareCommand } from "./v3/commands";

export { closeDatabase, StoreError } from "./db/database";

const documentSchema = z.object({
  id: z.string().trim().min(1).max(200), name: z.string().trim().min(1).max(255), invoice: invoiceSchema,
  createdAt: z.string().datetime(), reviewed: z.boolean(), source: z.enum(["mock", "sarvam"]),
}).strict();
const normalizedInstruction = `lower(regexp_replace(trim(request_text), '\\s+', ' ', 'g')) = lower(regexp_replace(trim($2), '\\s+', ' ', 'g'))`;

export { runMigration as migrateDatabase };

export async function workspaceExists(id: string): Promise<boolean> {
  return scopedTransaction(id, async (sql) => {
    const [row] = await sql.query<{ id: string }>("SELECT id FROM hisaab.businesses WHERE id = $1", [id]);
    return Boolean(row);
  });
}

export async function createWorkspace(id: string, demo: boolean): Promise<void> {
  await scopedTransaction(id, async (sql) => {
    const [created] = await sql.query<{ id: string }>(`
      INSERT INTO hisaab.businesses (id, profile) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING RETURNING id
    `, [id, JSON.stringify(defaultProfile(demo))]);
    if (created && demo) await seedDemo(sql, id);
    if (created) await audit(sql, id, "workspace.created", id, { demo });
  });
}

export async function getWorkspace(id: string): Promise<Workspace> {
  return scopedTransaction(id, (sql) => readWorkspace(sql, id));
}

export async function mutateWorkspace(id: string, command: unknown): Promise<void> {
  if (isV3Command(command)) {
    const apply = prepareCommand(command);
    return scopedTransaction(id, async sql => {
      await lockWorkspace(sql,id);
      await apply(sql,id);
      await runRules(sql,id);
    });
  }
  const parsed = commandSchema.safeParse(command);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join(".");
    throw new StoreError(field ? `Invalid field: ${field}` : "Invalid workspace command", 400);
  }
  await scopedTransaction(id, async (sql) => {
    const profile = await lockWorkspace(sql, id);
    await applyCommand(sql, id, profile, parsed.data);
    await runRules(sql, id);
  });
}

async function findPlan(sql: Sql, id: string, planId: string): Promise<Plan | null> {
  const [plan] = await sql.query<Plan>(`SELECT ${planProjection} FROM hisaab.plans WHERE business_id = $1 AND id = $2`, [id, planId]);
  return plan ?? null;
}

export async function getPlan(id: string, planId: string): Promise<Plan | null> {
  return scopedTransaction(id, (sql) => findPlan(sql, id, planId));
}

export async function savePlan(id: string, text: string, draft: Draft, replacePlanId?: string): Promise<Plan> {
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success || !text.trim() || text.length > 4000) throw new StoreError("Invalid action plan", 400);
  if (!draft.actions.length || draft.clarification) throw new StoreError("A plan must be actionable before it can be reviewed");
  orderedActions(parsed.data);

  return scopedTransaction(id, async (sql) => {
    await lockWorkspace(sql, id);
    if (parsed.data.actions.some((action) => ["sale", "payment", "expense"].includes(action.type))) {
      const [recentlyCompleted] = await sql.query<{ id: string }>(`
        SELECT id FROM hisaab.plans WHERE business_id = $1 AND state = 'completed'
          AND resolved_at >= clock_timestamp() - INTERVAL '2 minutes' AND ${normalizedInstruction}
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(draft->'actions') action WHERE action->>'type' IN ('sale', 'payment', 'expense'))
        LIMIT 1
      `, [id, text]);
      if (recentlyCompleted) throw new StoreError("This financial instruction was completed in the last two minutes. Check Transactions before trying again.", 409);
    }
    if (replacePlanId) {
      const previous = await findPlan(sql, id, replacePlanId);
      if (!previous) throw new StoreError("Previous plan was not found", 404);
      if (previous.status !== "proposed") throw new StoreError("Only a proposed plan can be replaced", 409);
      await changePlanStatus(sql, id, previous, "cancelled");
    } else {
      const [duplicate] = await sql.query<Plan>(`
        SELECT ${planProjection} FROM hisaab.plans WHERE business_id = $1 AND state = 'proposed'
          AND ${normalizedInstruction}
        ORDER BY created_at DESC LIMIT 1
      `, [id, text]);
      if (duplicate) return duplicate;
    }

    const [plan] = await sql.query<Plan>(`
      INSERT INTO hisaab.plans (business_id, id, state, draft, request_text)
      VALUES ($1, $2, 'proposed', $3, $4) RETURNING ${planProjection}
    `, [id, randomUUID(), JSON.stringify(parsed.data), text.trim()]);
    await audit(sql, id, "plan.proposed", plan.id, { count: plan.draft.actions.length, replaces: replacePlanId ?? null });
    return plan;
  });
}

async function changePlanStatus(sql: Sql, id: string, plan: Plan, status: Exclude<Plan["status"], "proposed">, results = plan.results) {
  const [updated] = await sql.query<Plan>(`
    UPDATE hisaab.plans SET state = $3, results = $4, resolved_at = clock_timestamp()
    WHERE business_id = $1 AND id = $2 RETURNING ${planProjection}
  `, [id, plan.id, status, JSON.stringify(results)]);
  await audit(sql, id, `plan.${status}`, updated.id, { count: updated.results.length });
  return updated;
}

export async function executePlan(id: string, planId: string): Promise<Plan> {
  return scopedTransaction(id, async (sql) => {
    await lockWorkspace(sql, id);
    const plan = await findPlan(sql, id, planId);
    if (!plan) throw new StoreError("Action plan was not found", 404);
    if (plan.status === "cancelled") throw new StoreError("This action plan was cancelled", 409);
    if (plan.status !== "proposed") return plan;
    const results = await commitActions(sql, id, planId, plan.draft);
    const status = results.every((action) => action.status === "completed") ? "completed" : "failed";
    if (status === "completed") await runRules(sql, id);
    return changePlanStatus(sql, id, plan, status, results);
  });
}

export async function cancelPlan(id: string, planId: string): Promise<Plan> {
  return scopedTransaction(id, async (sql) => {
    await lockWorkspace(sql, id);
    const plan = await findPlan(sql, id, planId);
    if (!plan) throw new StoreError("Action plan was not found", 404);
    if (plan.status === "cancelled") return plan;
    if (plan.status !== "proposed") throw new StoreError("Only a proposed plan can be cancelled", 409);
    return changePlanStatus(sql, id, plan, "cancelled", plan.draft.actions.map((action) => ({
      id: action.id, type: action.type, status: "cancelled", detail: "Cancelled before confirmation.",
    })));
  });
}

export async function saveMessage(id: string, role: Message["role"], text: string, planId?: string, messageId?: string, handoff?: Message["handoff"]): Promise<void> {
  if (!text.trim() || text.length > 4000) throw new StoreError("Message must contain 1–4000 characters", 400);
  if (messageId !== undefined && (!messageId || messageId.length > 200)) throw new StoreError("Invalid message ID", 400);
  await scopedTransaction(id, async (sql) => {
    await lockWorkspace(sql, id);
    if (planId && !(await findPlan(sql, id, planId))) throw new StoreError("Action plan was not found", 404);
    await sql.query(`INSERT INTO hisaab.messages (business_id, id, role, content, plan_id, handoff, created_at)
                     VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp()) ON CONFLICT (business_id, id) DO NOTHING`,
    [id, messageId ?? randomUUID(), role, text.trim(), planId ?? null, handoff ? JSON.stringify(handoff) : null]);
  });
}

export async function saveDocument(id: string, doc: DocumentRecord): Promise<void> {
  const parsed = documentSchema.safeParse(doc);
  if (!parsed.success) throw new StoreError("Invalid invoice review fields", 400);
  await scopedTransaction(id, async (sql) => {
    await lockWorkspace(sql, id);
    await sql.query(`INSERT INTO hisaab.documents (business_id, id, record) VALUES ($1, $2, $3)
                     ON CONFLICT (business_id, id) DO UPDATE SET record = EXCLUDED.record`,
    [id, parsed.data.id, JSON.stringify(parsed.data)]);
    await audit(sql, id, parsed.data.reviewed ? "document.reviewed" : "document.extracted", parsed.data.id, { source: parsed.data.source });
    await runRules(sql, id);
  });
}
