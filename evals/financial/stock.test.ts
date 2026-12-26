import {randomUUID} from "node:crypto";
import {afterAll,beforeEach,expect,test} from "vitest";
import {closeDatabase,createWorkspace,getWorkspace,mutateWorkspace} from "@/lib/server/store";
import {scopedTransaction,todayInIndia} from "@/lib/server/db/database";
import {earlierMovements} from "@/lib/server/v3/stock";

let id: string;
let productId: string;
const create = { type:"stock_create", name:"Gift hampers", opening:220,threshold:20,reorderQuantity:100,supplierId:"sup-packcraft" };
const command = (payload:object) => ({ ...payload, confirmed:true, requestId:randomUUID() });
const product = async () => (await getWorkspace(id)).products!.find(p=>p.id===productId)!;
const issue = (payload:object) => mutateWorkspace(id,command(payload));
const adjust = (revision:number,delta:number) => issue({type:"stock_adjust",productId,revision,delta,reason:"Physical count"});
const quote = async (quantity:number,additional=0) => {
  const quoteId=randomUUID();
  const line={ id:"a",description:"Gift hampers",quantity,productId,unitPaise:40000,unitCostPaise:26000 };
  await issue({type:"quote_save",id:quoteId,customerId:"cust-sharma",validUntil:todayInIndia(),revision:0,discountBps:0,extraPaise:0,
    lines:additional ? [line,{ ...line,id:"b",quantity:additional }] : [line]});
  return quoteId;
};
const accept = (orderId:string) => issue({type:"quote_accept",id:orderId,revision:1});

beforeEach(async()=>{
  id=randomUUID();
  await createWorkspace(id,true);
  await issue(create);
  productId=(await getWorkspace(id)).products![0].id;
});
afterAll(closeDatabase);

test("catalog rejects conflicting names, missing reasons and cross-workspace references",async()=>{
  await expect(issue({...create,name:"gift HAMPERS"})).rejects.toThrow(/already exists/);
  await expect(issue({type:"stock_adjust",productId,revision:1,delta:10,reason:"  "})).rejects.toThrow();
  const other=randomUUID();
  await createWorkspace(other,false);
  await expect(mutateWorkspace(other,command(create))).rejects.toThrow(/Supplier/);
  await expect(mutateWorkspace(other,command({type:"stock_adjust",productId,delta:5,reason:"Test",revision:1}))).rejects.toThrow(/not found/);
  expect((await getWorkspace(other)).products).toHaveLength(0);
  expect(await product()).toMatchObject({ onHand:220,available:220,revision:1 });
});

test("a shortage on the second line rolls back all reservations",async()=>{
  const orderId=await quote(150,75);
  await expect(accept(orderId)).rejects.toThrow(/available/);
  const p=await product();
  expect(p.reserved).toBe(0);
  expect(p.movements).toHaveLength(1);
  expect((await getWorkspace(id)).orders![0].status).toBe("draft");
});

test("concurrent reservations cannot double-use units, and cancelling releases once",async()=>{
  const orders=[await quote(200),await quote(200)];
  const results=await Promise.allSettled(orders.map(accept));
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  expect(await product()).toMatchObject({onHand:220,reserved:200,available:20});
  await expect(adjust(2,-21)).rejects.toThrow(/available/);
  const cancel=command({type:"quote_cancel",id:orders[results.findIndex(r=>r.status==="fulfilled")],revision:2});
  await mutateWorkspace(id,cancel);
  await mutateWorkspace(id,cancel);
  expect(await product()).toMatchObject({onHand:220,reserved:0,available:220,revision:3});
});

test.each(["return","no_return"])("dispatch retry and reversal with decision %s",async(stockDecision)=>{
  const orderId=await quote(200);
  await accept(orderId);
  const dispatch=command({type:"quote_dispatch",id:orderId,revision:2,dueDate:todayInIndia()});
  await mutateWorkspace(id,dispatch);
  await mutateWorkspace(id,dispatch);
  expect(await product()).toMatchObject({onHand:20,reserved:0,available:20,revision:3});
  const saleId=(await getWorkspace(id)).orders![0].saleId;
  const reversal={type:"adjust",recordType:"sale",recordId:saleId,reason:"Customer cancellation",confirmed:true};
  await expect(mutateWorkspace(id,reversal)).rejects.toThrow(/goods/);
  await mutateWorkspace(id,{...reversal,stockDecision});
  const p=await product();
  expect(p.onHand).toBe(stockDecision==="return"?220:20);
  expect(p.movements[0].action).toBe(stockDecision);
});

test("reordering creates one internal supplier draft until explicitly archived",async()=>{
  const initial=await getWorkspace(id);
  await expect(issue({type:"stock_reorder",productId,revision:1})).rejects.toThrow(/threshold/);
  await adjust(1,-200);
  await expect(adjust(1,500)).rejects.toThrow(/Stock changed/);
  await issue({type:"stock_reorder",productId,revision:2});
  await issue({type:"stock_reorder",productId,revision:3});
  const reordered=await getWorkspace(id);
  expect(reordered.purchaseRequests.length).toBe(initial.purchaseRequests.length+1);
  expect(reordered.purchaseRequests.find(d=>d.id===reordered.products![0].reorderId)).toMatchObject({supplierId:"sup-packcraft",quantity:100,status:"draft"});
  await issue({type:"stock_archive",productId,revision:3});
  const archived=await getWorkspace(id);
  expect(archived.purchaseRequests).toHaveLength(initial.purchaseRequests.length);
  expect(archived.products![0].reorderId).toBeNull();
  expect(archived.totals).toEqual(initial.totals);
});

test("history pages remain scoped and do not repeat the cursor row",async()=>{
  for(let revision=1;revision<=10;revision++) await adjust(revision,1);
  const current=await product();
  expect(current.movements).toHaveLength(8);
  expect(current.hasMore).toBe(true);
  const cursor=current.movements[7].id;
  const older=await scopedTransaction(id,sql=>earlierMovements(sql,id,productId,cursor));
  expect(older.movements).toHaveLength(3);
  expect(older.hasMore).toBe(false);
  expect(older.movements.at(-1)?.action).toBe("opening");
  expect(new Set([...current.movements,...older.movements].map(m=>m.id)).size).toBe(11);
  expect((await scopedTransaction("other",sql=>earlierMovements(sql,"other",productId,cursor))).movements).toHaveLength(0);
});
