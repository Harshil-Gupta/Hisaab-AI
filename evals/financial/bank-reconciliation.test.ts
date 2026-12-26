import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { closeDatabase, createWorkspace, getWorkspace, mutateWorkspace } from "../../lib/server/store";
import { relativeDay, todayInIndia } from "../../lib/server/db/database";
import { candidates, matchIndex, type BankRow } from "../../lib/v3/reconciliation";
import { defaultMapping, mapCsv, previewRows, readCsv } from "../../lib/v3/reconciliation/csv";

const today=todayInIndia();
const account="Synthetic account";
const parse=(text:string)=>{
  const csv=readCsv(text);
  return mapCsv(csv,defaultMapping(csv.headers),today);
};
const command=(payload:object)=>({confirmed:true,requestId:randomUUID(),...payload});
const credit=(reference:string,amountPaise=100000)=>({reference,amountPaise,date:today});
const batch=(...rows:object[])=>command({type:"bank_import",account,rows});
async function demo() {
  const id=randomUUID();
  await createWorkspace(id,true);
  return id;
}
afterAll(closeDatabase);

test("CSV mapping accepts quoted rupee amounts, day-first dates and escaped narration",()=>{
  const csv='\uFEFFDate,UTR,Amount,Narration\r\n01/03/2024,UTR1,"₹1,23,456.09","Sample, ""test"""\r\n';
  const rows=parse(csv);
  expect(rows).toEqual([{date:"2024-03-01",reference:"UTR1",amountPaise:12345609,direction:"credit",description:'Sample, "test"'}]);
  expect(previewRows(rows,rows)[0].action).toBe("Skip duplicate");
  expect(()=>previewRows(rows,[{...rows[0],amountPaise:100}])).toThrow(/Conflicting/);
});
test("CSV distinguishes debits, credits and refunds with separate amount columns",()=>{
  const rows=parse("Date,Credit,Debit,Type\n2024-02-01,,23,DR\n2024-02-02,100,,CR\n2024-02-03,900,,Refund");
  expect(rows.map(r=>r.direction)).toEqual(["debit","credit","refund"]);
});
test.each(["2024-02-30,200","2100-03-01,200","2024-02-01,1.001","2024-02-01,0","2024-02-01,2,500",'2024-02-01,"12,34"','2024-02-01,"open'])(
  "Reject malformed statement row %s before committing",body=>{
    expect(()=>parse("Date,Amount\n"+body)).toThrow();
  });
test("Conflicting UTR rolls back the whole batch. Stable references deduplicate within the account",async()=>{
  const id=await demo();
  const cmd=batch(credit("REF-A"),credit("ref-a"),credit("REF-B"));
  await mutateWorkspace(id,cmd);
  await mutateWorkspace(id,{...cmd,requestId:randomUUID()});
  await expect(mutateWorkspace(id,batch(credit("REF-C"),credit("REF-B",52000)))).rejects.toThrow(/conflicting/);
  expect((await getWorkspace(id)).bankRows).toHaveLength(2);
  await mutateWorkspace(id,{...batch(credit("REF-A")),account:"Another account"});
  expect((await getWorkspace(id)).bankRows).toHaveLength(3);
});
test("Reference-free credits stay separate and require review. Non-credits cannot post",async()=>{
  const id=await demo();
  await mutateWorkspace(id,batch(credit(""),credit(""),{...credit("DEBIT"),direction:"debit"}));
  const rows=(await getWorkspace(id)).bankRows!;
  expect(rows).toHaveLength(3);
  expect(rows.every(r=>r.status==="review")).toBe(true);
  expect(rows.some(r=>r.issue.includes("Possible duplicate"))).toBe(true);
  const debit=rows.find(r=>r.direction==="debit")!;
  await expect(mutateWorkspace(id,command({type:"bank_post",id:debit.id,revision:1,saleId:"sale-demo-21",expectedPaise:510000}))).rejects.toThrow(/credits/);
  await mutateWorkspace(id,command({type:"bank_exclude",id:debit.id,revision:1}));
  await mutateWorkspace(id,command({type:"bank_reopen",id:debit.id,revision:2}));
  expect((await getWorkspace(id)).bankRows!.find(r=>r.id===debit.id)?.status).toBe("review");
});
test("Linking a receipt does not repost it. Stale balances, duplicate links and foreign row IDs are rejected",async()=>{
  const id=await demo(), other=await demo();
  const saleId="sale-demo-21";
  await mutateWorkspace(id,command({type:"customer_payment",saleId,amountPaise:100000,expectedPaise:510000}));
  const start=await getWorkspace(id);
  const paymentId=start.payments.find(p=>p.saleId===saleId && p.amountPaise===100000)!.id;
  await mutateWorkspace(id,batch(credit("UTR-1"),credit("UTR-2"),credit("UTR-3",410000)));
  const rows=(await getWorkspace(id)).bankRows!;
  const key=(ref:string)=>({id:rows.find(r=>r.reference===ref)!.id,revision:1});
  const link=command({type:"bank_link",...key("UTR-1"),paymentId});
  await expect(mutateWorkspace(other,link)).rejects.toThrow(/not found/);
  await mutateWorkspace(id,link);
  await expect(mutateWorkspace(id,command({type:"bank_link",...key("UTR-2"),paymentId}))).rejects.toThrow(/unlinked/);
  await expect(mutateWorkspace(id,command({type:"bank_post",...key("UTR-2"),expectedPaise:410000,saleId}))).rejects.toThrow(/same date/);
  await expect(mutateWorkspace(id,command({type:"bank_post",...key("UTR-3"),expectedPaise:510000,saleId}))).rejects.toThrow(/outstanding/);
  expect((await getWorkspace(id)).totals).toEqual(start.totals);
  const post=command({type:"bank_post",...key("UTR-3"),saleId,expectedPaise:410000});
  const results=await Promise.allSettled([mutateWorkspace(id,post),mutateWorkspace(id,{...post,requestId:randomUUID()})]);
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  const settled=await getWorkspace(id);
  expect(settled.totals.receivedPaise-start.totals.receivedPaise).toBe(410000);
  const receipt=settled.bankRows!.find(r=>r.reference==="UTR-3")!.paymentId;
  await mutateWorkspace(id,{type:"adjust",confirmed:true,recordId:receipt,recordType:"payment",reason:"Wrong match"});
  const reversed=await getWorkspace(id);
  expect(reversed.totals).toEqual(start.totals);
  expect(reversed.bankRows!.find(r=>r.reference==="UTR-3")).toMatchObject({status:"review",revision:3,paymentId:null});
});
test("Future statement and unconfirmed command both fail without creating rows",async()=>{
  const id=await demo();
  await expect(mutateWorkspace(id,batch({...credit("UTR"),date:relativeDay(today,1)}))).rejects.toThrow(/future/);
  await expect(mutateWorkspace(id,{...batch(credit("UTR")),confirmed:false})).rejects.toThrow();
  expect((await getWorkspace(id)).bankRows).toHaveLength(0);
});
test("Equal balances create an ambiguous review and never resolve a customer automatically",async()=>{
  const data=await getWorkspace(await demo());
  const sales=data.sales.slice(0,2).map(s=>({...s,amountPaise:100000,paidPaise:0}));
  const index=matchIndex({...data,sales,payments:[]});
  const row:BankRow={...credit("A"),status:"unmatched",id:"a",importId:"i",account,revision:1,description:"",direction:"credit",issue:"",paymentId:null};
  const result=candidates(row,index);
  expect(result.label).toBe("Ambiguous");
  expect(result.likelyInvoices).toHaveLength(2);
  expect(row.paymentId).toBeNull();
});
