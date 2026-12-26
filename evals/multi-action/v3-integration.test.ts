import {randomUUID} from "node:crypto";
import {afterAll,expect,test,vi} from "vitest";
import {closeDatabase,createWorkspace,getWorkspace,mutateWorkspace} from "../../lib/server/store";
import {scopedTransaction} from "../../lib/server/db/database";

afterAll(closeDatabase);
const request = <T extends object>(fields:T)=>({...fields,requestId:randomUUID(),confirmed:true});
async function setup(tracked=true) {
  const id=randomUUID();
  await createWorkspace(id,false);
  const change=(fields:object)=>mutateWorkspace(id,fields);
  await change({type:"customer",name:"Sharma Enterprises"});
  if (tracked) await change(request({type:"stock_create",name:"Hamper",opening:220,threshold:20,reorderQuantity:50,supplierId:null}));
  const data=await getWorkspace(id);
  const productId=tracked ? data.products![0].id : null;
  const quote=request({type:"quote_save",id:randomUUID(),revision:0,customerId:data.customers[0].id,validUntil:data.today,
    lines:[{id:"one",productId,description:"Hamper",quantity:200,unitPaise:40000,unitCostPaise:26000}],extraPaise:200000,discountBps:0});
  const accept=request({type:"quote_accept",id:quote.id,revision:1});
  const dispatch=request({type:"quote_dispatch",id:quote.id,revision:2,dueDate:data.today});
  return {id,change,quote,accept,dispatch,read:()=>getWorkspace(id)};
}

test("V3 requires confirmation and rejects changed replays and stale revisions",async()=>{
  const {change,quote,accept,dispatch,read}=await setup();
  await expect(change({...quote,confirmed:false})).rejects.toThrow();
  await Promise.all([change(quote),change(quote)]);
  await expect(change({...quote,discountBps:100})).rejects.toThrow(/different/);
  await change(accept);
  await expect(change({...accept,requestId:randomUUID()})).rejects.toThrow();
  expect((await read()).products![0].available).toBe(20);
  await Promise.all([change(dispatch),change(dispatch)]);
  const after=await read();
  expect(after.sales).toHaveLength(1);
  expect(after.orders![0]).toMatchObject({saleId:after.sales[0].id,profitPaise:2600000,totalPaise:8000000});
  expect(after.products![0]).toMatchObject({reserved:0,onHand:20});
  const reverse={type:"adjust",recordType:"sale",recordId:after.sales[0].id,confirmed:true,reason:"Order returned"};
  await expect(change(reverse)).rejects.toThrow(/returned/);
  await change({...reverse,stockDecision:"return"});
  const final=await read();
  expect(final.sales).toHaveLength(0);
  expect(final.products![0].onHand).toBe(220);
  await expect(change({...reverse,stockDecision:"return"})).rejects.toThrow();
});

test("dispatch ledger and inventory roll back together if the movement insert fails",async()=>{
  const {id,change,quote,accept,dispatch,read}=await setup();
  await change(quote);
  await change(accept);
  await scopedTransaction(id,sql=>sql.exec("ALTER TABLE hisaab.stock_movements ADD CONSTRAINT test_failure CHECK (action <> 'dispatch') NOT VALID"));
  try {
    await expect(change(dispatch)).rejects.toThrow(/test_failure/);
    const rollback=await read();
    expect(rollback.orders![0].status).toBe("accepted");
    expect(rollback.sales).toHaveLength(0);
    expect(rollback.products![0]).toMatchObject({onHand:220,reserved:200});
  } finally {
    await scopedTransaction(id,sql=>sql.exec("ALTER TABLE hisaab.stock_movements DROP CONSTRAINT test_failure"));
  }
  await change(dispatch);
  expect((await read()).sales).toHaveLength(1);
});

test("service orders dispatch without stock and disabled modules reject API mutations",async()=>{
  try {
    vi.stubEnv("HISAAB_DISABLE_V3","stock");
    const {change,quote,accept,dispatch,read}=await setup(false);
    await change(quote); await change(accept); await change(dispatch);
    expect((await read()).sales).toHaveLength(1);
    vi.stubEnv("HISAAB_DISABLE_V3","all");
    const data=await read();
    expect(data.orders).toBeUndefined();
    expect(data.bankRows).toBeUndefined();
    expect(data.products).toBeUndefined();
    await expect(change(quote)).rejects.toThrow(/unavailable/);
    await change({type:"customer",name:"Legacy customer"});
    expect((await read()).customers).toHaveLength(2);
  } finally {vi.unstubAllEnvs();}
});
