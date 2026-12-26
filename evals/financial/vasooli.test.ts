import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { closeDatabase, createWorkspace, getWorkspace, mutateWorkspace } from "../../lib/server/store";
import { collectionQueue, dueForCollection, paymentDraft } from "../../lib/collections";
import { relativeDay } from "../../lib/server/db/database";

const id = randomUUID();
const other = randomUUID();
beforeAll(async () => { await createWorkspace(id, true); await createWorkspace(other, true); });
afterAll(closeDatabase);

test("promises control today's queue and missed promises rise to the top", async () => {
  const data = await getWorkspace(id);
  const row = collectionQueue(data).find(r => r.sale.reference === "INV-1021")!;
  expect(row.balance).toBe(510000);
  expect(dueForCollection(row, data.today)).toBe(true);
  const date = relativeDay(data.today, 1);
  const command = { type:"collection", kind:"promise", date, requestId:randomUUID(), saleId:row.sale.id, expectedPaise:row.balance };
  await Promise.all([mutateWorkspace(id, command), mutateWorkspace(id, command)]);
  const next = await getWorkspace(id);
  expect(next.collectionEvents).toHaveLength(1);
  expect(dueForCollection(collectionQueue(next).find(r => r.sale.id === row.sale.id)!, data.today)).toBe(false);
  expect(collectionQueue({ ...next, today:relativeDay(date,1) })[0]).toMatchObject({ missed:true, sale:{id:row.sale.id} });
  expect((await getWorkspace(other)).collectionEvents).toHaveLength(0);
  await expect(mutateWorkspace(id, {...command, text:"changed"})).rejects.toThrow(/already/);
});

test("bulk drafts are atomic and invoice balances are rechecked", async () => {
  const data = await getWorkspace(other);
  const items = collectionQueue(data).slice(0,2).map(r => ({saleId:r.sale.id, expectedPaise:r.balance, text:paymentDraft(r,"hi-IN","gentle"),language:"hi-IN"}));
  const batch = { type:"collection_batch",requestId:randomUUID(), items };
  await expect(mutateWorkspace(other,{...batch, items:[items[0],{...items[1],expectedPaise:1}]})).rejects.toThrow(/balance changed/);
  expect((await getWorkspace(other)).collectionEvents).toHaveLength(0);
  await mutateWorkspace(other,batch);
  await mutateWorkspace(other,batch);
  const updated = await getWorkspace(other);
  expect(updated.collectionEvents).toHaveLength(2);
  expect(updated.totals).toEqual(data.totals);
});

test("confirmed partial and full receipts invalidate drafts, close tasks and support reversal", async () => {
  const data = await getWorkspace(id);
  const row = collectionQueue(data).find(r => r.sale.reference === "INV-1021")!;
  const saleId = row.sale.id;
  const draft = {type:"collection", kind:"draft",saleId,expectedPaise:row.balance,text:paymentDraft(row,"kn-IN","firm"),language:"kn-IN",requestId:randomUUID()};
  await mutateWorkspace(id,draft);
  const payment = {type:"customer_payment", saleId, expectedPaise:row.balance, amountPaise:10000, confirmed:true, requestId:randomUUID()};
  await expect(mutateWorkspace(id,{...payment,confirmed:false})).rejects.toThrow();
  await Promise.all([mutateWorkspace(id,payment),mutateWorkspace(id,payment)]);
  await expect(mutateWorkspace(id,{...draft,requestId:randomUUID()})).rejects.toThrow(/balance changed/);
  const partial = await getWorkspace(id);
  const remaining = row.balance-payment.amountPaise;
  expect(collectionQueue(partial).find(r=>r.sale.id===saleId)).toMatchObject({ balance:remaining,latestDraft:undefined });
  const taskId = "collection-"+saleId;
  expect(partial.tasks.find(t=>t.id===taskId)?.status).toBe("open");
  await mutateWorkspace(id,{...payment,expectedPaise:remaining,amountPaise:remaining,requestId:randomUUID()});
  const settled = await getWorkspace(id);
  expect(collectionQueue(settled).some(r=>r.sale.id===saleId)).toBe(false);
  expect(settled.tasks.find(t=>t.id===taskId)?.status).toBe("completed");
  const receipt = settled.payments.find(p=>p.saleId===saleId && p.amountPaise===remaining)!;
  await mutateWorkspace(id,{type:"adjust",recordType:"payment",recordId:receipt.id,reason:"Wrong reference",confirmed:true});
  const reversed = await getWorkspace(id);
  expect(reversed.tasks.find(t=>t.id===taskId)?.status).toBe("open");
  expect(reversed.totals).toEqual(partial.totals);
});
