import { randomUUID } from "node:crypto";
import { z } from "zod";
import { formatMoney, ruleSchema } from "../../contracts";
import { previewRule, type RuleMatch } from "../../autopilot";
import { addCollectionEvent } from "./collections";
import { StoreError, todayInIndia, type Sql } from "./database";
import { readWorkspace } from "./read-model";

export const automationCommands = [
  z.strictObject({ type:z.literal("enable_rule"), requestId:z.string().uuid(), confirmed:z.literal(true), rule:ruleSchema }),
  z.strictObject({ type:z.literal("toggle_rule"), id:z.string().uuid(), confirmed:z.literal(true), enabled:z.boolean() }),
  z.strictObject({ type:z.literal("run_rules") }),
] as const;

export async function changeRule(sql:Sql, id:string, command:z.infer<typeof automationCommands[number]>) {
  if (command.type === "run_rules") return;
  if (command.type === "enable_rule") {
    const spec = JSON.stringify(command.rule);
    const created = await sql.query(`INSERT INTO hisaab.rules (business_id,id,spec,enabled_on)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,[id,command.requestId,spec,todayInIndia()]);
    if (!created.length) {
      const replay = await sql.query("SELECT 1 FROM hisaab.rules WHERE business_id=$1 AND id=$2 AND spec=$3",[id,command.requestId,spec]);
      if (!replay.length) throw new StoreError("This rule already exists. Review your saved rules.",409);
      return;
    }
  } else {
    const [existing] = await sql.query<{enabled:boolean}>("SELECT enabled FROM hisaab.rules WHERE business_id=$1 AND id=$2",[id,command.id]);
    if (!existing) throw new StoreError("Rule not found",404);
    if (existing.enabled === command.enabled) return;
    await sql.query("UPDATE hisaab.rules SET enabled=$3, enabled_on=$4 WHERE business_id=$1 AND id=$2",[id,command.id,command.enabled,todayInIndia()]);
  }
  await sql.query("INSERT INTO hisaab.audit_logs (business_id,id,event,reference,detail) VALUES ($1,$2,$3,$4,$5)",
    [id,randomUUID(),command.type,command.type==="enable_rule" ? command.requestId : command.id,JSON.stringify(command)]);
}

async function recordRun(sql:Sql,id:string,ruleId:string,match:RuleMatch) {
  const [result] = await sql.query<{id:string}>(`INSERT INTO hisaab.rule_runs (business_id,id,rule_id,event_key,title,body,sale_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (business_id,rule_id,event_key) DO NOTHING RETURNING id`,
    [id,randomUUID(),ruleId,match.key,match.title,match.text,match.saleId]);
  return result?.id;
}

// Called inside the posting transaction. Only a newly booked payment can create a receipt.
export async function onReceipt(sql:Sql,id:string,saleId:string,paymentId:string,amount:number,date:string) {
  const [rule] = await sql.query<{id:string;reference:string}>(`SELECT r.id,s.reference FROM hisaab.rules r
    JOIN hisaab.sales s ON s.business_id=r.business_id AND s.id=$2
    WHERE r.business_id=$1 AND r.enabled AND r.spec->>'kind'='receipt'`,[id,saleId]);
  if (rule) await recordRun(sql,id,rule.id,{key:"receipt:"+paymentId,title:"Receipt · "+rule.reference,
    text:`Thank you. We received ${formatMoney(amount)} towards invoice ${rule.reference} on ${date}.`,saleId});
}

// The caller owns the business lock. Run records and effects commit together.
export async function runRules(sql:Sql,id:string) {
  const active = await sql.query("SELECT 1 FROM hisaab.rules WHERE business_id=$1 AND enabled AND spec->>'kind'<>'receipt' LIMIT 1",[id]);
  if (!active.length) return;
  const data = await readWorkspace(sql,id,false);
  const drafted = new Set<string>();
  for (const rule of data.rules ?? []) {
    if (!rule.enabled || rule.kind === "receipt") continue;
    for (const match of previewRule(data,rule)) {
      const runId = await recordRun(sql,id,rule.id,match);
      if (!runId || rule.kind === "weekly") continue;
      if (match.saleId && match.draft && !drafted.has(match.saleId)) {
        await addCollectionEvent(sql,id,{kind:"draft",saleId:match.saleId,...match.draft});
        drafted.add(match.saleId);
      }
      await sql.query(`INSERT INTO hisaab.tasks (business_id,id,title,due_on,state,priority,repeat,sale_id,customer_id,collection_task)
        SELECT $1,$2,$3,$4,'open','high','none',$5,$6,$7
        WHERE NOT EXISTS (SELECT 1 FROM hisaab.tasks WHERE business_id=$1 AND sale_id=$5 AND collection_task AND state='open' AND due_on <= $4)`,
        [id,"auto-"+runId,match.title.slice(0,200),data.today,match.saleId,match.customerId??null,!!match.saleId]);
    }
  }
}
