import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createWorkspace, closeDatabase, getWorkspace, mutateWorkspace } from "@/lib/server/store";
import { relativeDay, scopedTransaction, todayInIndia } from "@/lib/server/db/database";
import { customerCopy, orderCommand, quoteTotals, type Order } from "@/lib/v3/orders";

const business=randomUUID();
const second=randomUUID();
const line = {id:"hamper",description:"Gift hampers",productId:null,quantity:200,unitPaise:40000,unitCostPaise:26000};
const terms = {lines:[line],extraPaise:200000,discountBps:0};
let customerId:string;
function command(type:string,id:string,revision:number) {
  return {type,id,revision,requestId:randomUUID(),confirmed:true};
}
function draft() {
  return {...command("quote_save",randomUUID(),0),customerId,validUntil:relativeDay(todayInIndia(),5),...terms};
}
async function saved(id:string) {
  return (await getWorkspace(business)).orders!.find(o=>o.id===id)!;
}
beforeAll(async()=>{
  await createWorkspace(business,false);
  await createWorkspace(second,false);
  await mutateWorkspace(business,{type:"customer",name:"Sharma Enterprises"});
  customerId=(await getWorkspace(business)).customers[0].id;
});
afterAll(closeDatabase);

test("the Sharma quote calculates profit and margin from the full order",()=>{
  expect(quoteTotals(terms)).toMatchObject({totalPaise:8000000,costPaise:5400000,profitPaise:2600000,margin:"32.5%"});
});

test("a multi-line discount rounds half-up once at order level",()=>{
  const item={...line,unitPaise:1,quantity:1,unitCostPaise:0};
  const result=quoteTotals({lines:[item,{...item,id:"other",quantity:2}],extraPaise:0,discountBps:5000});
  expect(result).toMatchObject({grossPaise:3,discountPaise:2,totalPaise:1});
  expect(()=>quoteTotals({...terms,lines:[{...line,unitPaise:1_000_000_000_000}]})).toThrow(/supported/);
  expect(()=>quoteTotals({...terms,lines:[{...line,unitPaise:0}]})).toThrow(/positive/);
});

test("a customer copy excludes costs, profit, product IDs and internal fields",async()=>{
  const cmd=draft();
  await mutateWorkspace(business,cmd);
  const copy=customerCopy(await saved(cmd.id));
  expect(copy.lines).toEqual([{description:line.description,quantity:200,unitPaise:40000}]);
  expect(JSON.stringify(copy)).not.toMatch(/unitCost|extraPaise|margin|costPaise|profit|productId|customerId/);
  expect(copy.totalPaise).toBe(8000000);
});

test("quote creation validates scope, dates, products and individual line identities",async()=>{
  const cmd=draft();
  await expect(mutateWorkspace(second,cmd)).rejects.toThrow(/Customer/);
  await expect(mutateWorkspace(business,{...cmd,confirmed:false})).rejects.toThrow();
  await expect(mutateWorkspace(business,{...cmd,totalPaise:1})).rejects.toThrow();
  await expect(mutateWorkspace(business,{...cmd,validUntil:relativeDay(todayInIndia(),-1)})).rejects.toThrow(/expiry/);
  await expect(mutateWorkspace(business,{...cmd,lines:[line,line]})).rejects.toThrow(/distinct/);
  await expect(mutateWorkspace(business,{...cmd,lines:[{...line,productId:"absent"}]})).rejects.toThrow(/Product/);
  expect(orderCommand.safeParse(command("quote_cancel",cmd.id,0)).success).toBe(false);
  expect(await saved(cmd.id)).toBeUndefined();
});

test("expired quotes must be revised before acceptance",async()=>{
  const cmd=draft();
  await mutateWorkspace(business,cmd);
  const yesterday=relativeDay(todayInIndia(),-1);
  await scopedTransaction(business,sql=>sql.query(`UPDATE hisaab.orders SET valid_until=$3, snapshot=jsonb_set(snapshot,'{validUntil}',to_jsonb($3::date))
    WHERE business_id=$1 AND id=$2`,[business,cmd.id,yesterday]));
  await expect(mutateWorkspace(business,command("quote_accept",cmd.id,1))).rejects.toThrow(/expired/);
});

test("a cancelled order cannot dispatch",async()=>{
  const cmd=draft();
  await mutateWorkspace(business,cmd);
  await mutateWorkspace(business,command("quote_accept",cmd.id,1));
  await mutateWorkspace(business,command("quote_cancel",cmd.id,2));
  await expect(mutateWorkspace(business,{...command("quote_dispatch",cmd.id,3),dueDate:null})).rejects.toThrow(/accepted/);
  expect((await saved(cmd.id)).status).toBe("cancelled");
});

test("revisions preserve accepted pricing, a service dispatch posts exactly once and contact edits never rewrite it",async()=>{
  const before=await getWorkspace(business);
  const cmd=draft();
  await mutateWorkspace(business,cmd);
  const revised={...cmd,revision:1,requestId:randomUUID(),lines:[line,{...line,id:"delivery",description:"Delivery",quantity:1,unitPaise:501,unitCostPaise:300}],discountBps:1000};
  await mutateWorkspace(business,revised);
  await expect(mutateWorkspace(business,command("quote_accept",cmd.id,1))).rejects.toThrow(/revision/);
  await mutateWorkspace(business,command("quote_accept",cmd.id,2));
  expect((await getWorkspace(business)).totals).toEqual(before.totals);
  await expect(mutateWorkspace(business,{...revised,revision:3,requestId:randomUUID()})).rejects.toThrow(/draft/);
  await mutateWorkspace(business,{type:"customer",id:customerId,name:"Sharma New Name"});
  const dispatch={...command("quote_dispatch",cmd.id,3),dueDate:null};
  await Promise.all([mutateWorkspace(business,dispatch),mutateWorkspace(business,dispatch)]);
  const result=await saved(cmd.id);
  expect(result).toMatchObject({version:2,revision:4,customerName:"Sharma Enterprises",status:"dispatched",totalPaise:7200451});
  const sales=(await getWorkspace(business)).sales;
  expect(sales).toHaveLength(before.sales.length+1);
  expect(sales.find(s=>s.id===result.saleId)).toMatchObject({quantity:201,amountPaise:7200451});
  await expect(mutateWorkspace(business,{...dispatch,revision:4,requestId:randomUUID()})).rejects.toThrow(/accepted/);
  const versions=await scopedTransaction(business,sql=>sql.query<{snapshot:Order}>(
    "SELECT snapshot FROM hisaab.order_history WHERE business_id=$1 AND order_id=$2 ORDER BY revision",[business,cmd.id]));
  expect(versions.map(v=>v.snapshot.status)).toEqual(["draft","draft","accepted","dispatched"]);
  expect(versions[0].snapshot.totalPaise).toBe(8000000);
  expect(versions[2].snapshot.lines).toEqual(result.lines);
});
