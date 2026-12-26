import { z } from "zod";
import type { Workspace } from "../../contracts";

const id = z.string().trim().min(1).max(200);
const amount = z.number().int().positive().max(1_000_000_000_000);
const stringField = (max:number) => z.string().trim().max(max).refine(s=>!s.includes("\0"));
export const importLine = z.strictObject({
  date:z.iso.date().refine(s=>s >= "1900-01-01"),
  reference:stringField(100).default(""),
  description:stringField(200).default(""),
  amountPaise:amount,
  direction:z.enum(["credit","debit","refund"]).default("credit"),
});
export type ImportLine = z.infer<typeof importLine>;
export type BankRow = ImportLine & {
  id:string; account:string; importId:string; revision:number; issue:string;
  status:"unmatched"|"review"|"linked"|"excluded"; paymentId:string|null;
};
const current = {id, revision:z.number().int().positive()};
export const bankCommand = z.discriminatedUnion("type",[
  z.strictObject({type:z.literal("bank_import"), account:stringField(80).refine(Boolean), rows:z.array(importLine).min(1).max(250)}),
  z.strictObject({type:z.literal("bank_link"), ...current, paymentId:id}),
  z.strictObject({type:z.literal("bank_post"), ...current, saleId:id, expectedPaise:amount, distinctReceipt:z.boolean().optional()}),
  z.strictObject({type:z.literal("bank_exclude"), ...current}),
  z.strictObject({type:z.literal("bank_reopen"), ...current}),
]);
export type BankCommand = z.infer<typeof bankCommand>;

export function normalized(value:string) {
  return value.normalize("NFKC").trim().replace(/\s+/gu," ").toUpperCase();
}
export function referenceKey(value:string) {
  const clean = normalized(value);
  return /^(?:-|—|NA|N\/A|NONE|NULL|0+)$/u.test(clean) ? "" : clean;
}

type Data = Pick<Workspace,"sales"|"payments"|"customers"|"bankRows">;
export function matchIndex(data:Data) {
  const names = new Map(data.customers.map(c=>[c.id,c]));
  const sales = new Map(data.sales.map(s=>[s.id,s]));
  const linked = new Set(data.bankRows?.map(r=>r.paymentId));
  const free = data.payments.filter(p=>!linked.has(p.id) && sales.has(p.saleId));
  return {names,sales,free};
}
export function candidates(row:BankRow,index:ReturnType<typeof matchIndex>) {
  const text = " " + normalized(row.description+" "+row.reference).replace(/[^\p{L}\p{N}]+/gu," ") + " ";
  const evidence = (saleId:string)=>{
    const sale=index.sales.get(saleId)!;
    const customer=index.names.get(sale.customerId);
    const contains=(term:string)=> {
      const key=normalized(term).replace(/[^\p{L}\p{N}]+/gu," ").trim();
      return key.length>=3 && text.includes(" "+key+" ");
    };
    if(contains(sale.reference)) return "Invoice reference";
    if(customer && [customer.name,...customer.aliases].some(contains)) return "Customer name";
    return "";
  };
  const receipts = index.free.filter(p=>p.amountPaise===row.amountPaise).map(p=>{
    const sale=index.sales.get(p.saleId)!;
    const matched=evidence(sale.id);
    const sameDay=p.date===row.date;
    const reasons=["Amount",sameDay ? "same date":"different date",matched].filter(Boolean);
    return {p,sale,reason:reasons.join(" · "),likely:sameDay||!!matched};
  }).sort((a,b)=>Number(b.likely)-Number(a.likely));
  const invoices=Array.from(index.sales.values()).filter(s=>s.date<=row.date&&s.amountPaise-s.paidPaise>=row.amountPaise).map(sale=>{
    const matched=evidence(sale.id);
    const balance=sale.amountPaise-sale.paidPaise;
    const exact=balance===row.amountPaise;
    return {sale,balance,reason:[matched,exact?"Exact balance":"Partial payment"].filter(Boolean).join(" · "),likely:exact||!!matched};
  }).sort((a,b)=>Number(b.likely)-Number(a.likely));
  const likelyReceipts=receipts.filter(r=>r.likely);
  const likelyInvoices=invoices.filter(i=>i.likely);
  const count = likelyReceipts.length + likelyInvoices.length;
  const label = row.status==="linked"?"Linked": row.status==="excluded"?"Excluded":row.status==="review"?"Review":
    count>1?"Ambiguous":count===1?"Suggested":"Unmatched";
  return {receipts,invoices,likelyReceipts,likelyInvoices,label};
}
