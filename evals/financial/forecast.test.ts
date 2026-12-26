import {afterAll, beforeAll, expect, test} from "vitest";
import {randomUUID} from "node:crypto";
import {createWorkspace, closeDatabase, getWorkspace, mutateWorkspace} from "../../lib/server/store";
import {defaultForecast, forecast} from "../../lib/intelligence";
import {relativeDay} from "../../lib/server/db/database";
import type {Workspace,ForecastInputs} from "../../lib/contracts";

const id = randomUUID();
let data:Workspace;
let inputs:ForecastInputs;
beforeAll(async()=>{
  await createWorkspace(id,true);
  const seed=await getWorkspace(id);
  const sale=seed.sales.find(s=>s.reference==="INV-1021")!;
  data={...seed,sales:[sale,{...sale,id:"undated",dueDate:null},{...sale,id:"later",dueDate:relativeDay(seed.today,7)}],
    purchases:[{...seed.purchases[0],totalPaise:100000,paidPaise:20000,dueDate:null}]};
  inputs={asOf:data.today,openingPaise:100000,spendPaise:20000,expensePaise:7001,rates:[0,50,100],horizon:7};
});
afterAll(closeDatabase);
test("never infer opening cash from the ledger or stale inputs",()=>{
  expect(defaultForecast(data).openingPaise).toBeNull();
  const stale={...inputs,asOf:relativeDay(data.today,-1)};
  expect(defaultForecast({...data,forecastInputs:stale}).openingPaise).toBeNull();
  expect(forecast(data,stale).scenarios[0].closingPaise).toBeNull();
});
test("outflows count once and late receipts cannot conceal earlier shortfalls",()=>{
  const result=forecast(data,inputs);
  expect(result.eligiblePaise).toBe(510000);
  expect(result.supplierPaise).toBe(80000);
  expect(result.scenarios.map(s=>s.closingPaise)).toEqual([-7001,247999,502999]);
  const expected=result.scenarios[1];
  expect(expected.firstShortfall).toBe(data.today);
  expect(expected.days[0].outgoing).toBe(101000);
  expect(expected.days[6].incoming).toBe(255000);
  expect(expected.days.reduce((sum,d)=>sum+d.outgoing,0)).toBe(107001);
});
test("a promise changes timing and a later promise excludes the invoice",()=>{
  const event={saleId:data.sales[0].id,kind:"promise" as const,id:"p",text:"",date:relativeDay(data.today,2),createdAt:"",language:null,balancePaise:510000};
  const result=forecast({...data,collectionEvents:[event]},inputs);
  expect(result.scenarios[1].days[2].incoming).toBe(255000);
  expect(forecast({...data,collectionEvents:[{...event,date:relativeDay(data.today,8)}]},inputs).eligiblePaise).toBe(0);
});
test("saved assumptions are scoped and changes to cash invalidate stale balances",async()=>{
  const command={type:"save_forecast",inputs,cashRevision:data.cashRevision};
  await expect(mutateWorkspace(id,{...command,inputs:{...inputs,rates:[70,40,90]}})).rejects.toThrow();
  await mutateWorkspace(id,command);
  expect((await getWorkspace(id)).forecastInputs).toEqual(inputs);
  await mutateWorkspace(id,{type:"customer_payment",saleId:data.sales[0].id,amountPaise:10000,expectedPaise:510000,confirmed:true,requestId:randomUUID()});
  const changed=await getWorkspace(id);
  expect(changed.forecastInputs?.openingPaise).toBeNull();
  await expect(mutateWorkspace(id,command)).rejects.toThrow(/Cash activity/);
  const other=randomUUID();
  await createWorkspace(other,false);
  expect((await getWorkspace(other)).forecastInputs).toBeUndefined();
});
