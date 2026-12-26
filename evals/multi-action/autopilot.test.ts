import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { closeDatabase, createWorkspace, getWorkspace, mutateWorkspace } from "../../lib/server/store";
import { previewRule } from "../../lib/autopilot";
import { relativeDay } from "../../lib/server/db/database";

const id = randomUUID(), other = randomUUID();
beforeAll(async()=>{await createWorkspace(id,true);await createWorkspace(other,true);});
afterAll(closeDatabase);
const activate = (kind:string,threshold=0,draft=false)=>({type:"enable_rule",confirmed:true,requestId:randomUUID(),rule:{kind,threshold,draft}});
const run = {type:"run_rules"};

test("approval required, repeated checks do not repeat reminders or drafts",async()=>{
  const cmd = activate("overdue",2,true);
  const data = await getWorkspace(id);
  await expect(mutateWorkspace(id,{...cmd,confirmed:false})).rejects.toThrow();
  await expect(mutateWorkspace(id,activate("overdue",-1))).rejects.toThrow();
  expect((await getWorkspace(id)).rules).toHaveLength(0);
  await mutateWorkspace(id,cmd);
  const first = await getWorkspace(id);
  expect(first.ruleRuns!.length).toBeGreaterThan(0);
  expect(first.collectionEvents).toHaveLength(first.ruleRuns!.length);
  expect(first.tasks.length).toBeGreaterThan(data.tasks.length);
  await Promise.all([mutateWorkspace(id,run),mutateWorkspace(id,cmd)]);
  const next = await getWorkspace(id);
  expect(next.ruleRuns).toEqual(first.ruleRuns);
  expect(next.tasks).toEqual(first.tasks);
  expect(next.totals).toEqual(data.totals);
  expect((await getWorkspace(other)).rules).toHaveLength(0);
  await expect(mutateWorkspace(other,{type:"toggle_rule",id:cmd.requestId,enabled:false,confirmed:true})).rejects.toThrow(/not found/);
});

test("receipt drafts only on new payments, pauses apply immediately, reversals revoke drafts",async()=>{
  const rule = activate("receipt",0,true);
  await mutateWorkspace(other,rule);
  expect((await getWorkspace(other)).ruleRuns).toHaveLength(0);
  const pay = {type:"customer_payment",saleId:"sale-demo-21",amountPaise:10000,expectedPaise:510000,requestId:randomUUID(),confirmed:true};
  await mutateWorkspace(other,pay);
  const after = await getWorkspace(other);
  expect(after.ruleRuns?.[0]?.text).toContain("₹100");
  await mutateWorkspace(other,{type:"toggle_rule",id:rule.requestId,enabled:false,confirmed:true});
  await mutateWorkspace(other,{...pay,requestId:randomUUID(),expectedPaise:500000});
  await mutateWorkspace(other,{type:"toggle_rule",id:rule.requestId,enabled:true,confirmed:true});
  expect((await getWorkspace(other)).ruleRuns).toHaveLength(1);
  await mutateWorkspace(other,{type:"adjust",recordType:"payment",recordId:after.payments.find(p=>p.saleId===pay.saleId && p.amountPaise===10000)!.id,confirmed:true,reason:"Wrong invoice"});
  expect((await getWorkspace(other)).ruleRuns?.[0]?.title).toBe("Receipt reversed");
});

test("weekly catch-up uses the most recent scheduled date, never before enablement",async()=>{
  const data = await getWorkspace(id);
  const weekday = new Date(data.today).getUTCDay();
  const cmd = activate("weekly",weekday);
  await mutateWorkspace(id,cmd);
  await mutateWorkspace(id,run);
  const next = await getWorkspace(id);
  expect(next.ruleRuns?.filter(r=>r.ruleId===cmd.requestId)).toHaveLength(1);
  const rule = next.rules!.find(r=>r.id===cmd.requestId)!;
  expect(previewRule({...next,today:relativeDay(data.today,9)},rule)[0].key).toBe(relativeDay(data.today,7));
  expect(previewRule(next,{...rule,enabledOn:relativeDay(data.today,1)})).toHaveLength(0);
});

test("PO alerts require strictly above the threshold and missed promises ignore same-day commitments",async()=>{
  const data = await getWorkspace(id);
  const order = data.purchases.find(p=>p.reference==="PO-1001")!;
  const doc = data.documents.find(d=>d.invoice.purchaseOrder===order.reference)!;
  const spec = {kind:"discrepancy" as const,threshold:5,draft:false};
  const equal = {...doc,invoice:{...doc.invoice,totalPaise:order.totalPaise*105/100}};
  expect(previewRule({...data,documents:[equal]},spec)).toHaveLength(0);
  await mutateWorkspace(id,activate("discrepancy",5));
  expect((await getWorkspace(id)).tasks.some(t=>t.title.includes("PO-1001"))).toBe(true);
  await mutateWorkspace(id,{type:"collection",kind:"promise",saleId:"sale-demo-21",expectedPaise:510000,requestId:randomUUID(),date:data.today});
  const after = await getWorkspace(id);
  const missed = {kind:"missed" as const,threshold:0,draft:true};
  expect(previewRule(after,missed)).toHaveLength(0);
  expect(previewRule({...after,today:relativeDay(data.today,1)},missed)).toHaveLength(1);
});
