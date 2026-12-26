import { collectionQueue } from "@/lib/collections";
import { formatMoney, type Workspace } from "@/lib/contracts";
import { reconcile } from "@/lib/server/reconciliation";

export type StatementEntry = {
  id:string; recordId:string; saleId:string; reference:string; date:string;
  kind:"Invoice"|"Receipt"|"Invoice reversal"|"Receipt reversal";
  signedPaise:number; balancePaise:number; active:boolean;
};
export type Statement = {
  customerId:string; customer:string; business:string; from:string|null; to:string;
  openingPaise:number; salesPaise:number; paymentsPaise:number; closingPaise:number;
  count:number; page:number; pageSize:number; entries:StatementEntry[];
};

export type Priority = {
  page:"vasooli"|"orders"|"reconciliation"|"documents"; target:string;
  title:string; detail:string; category:string; date:string; rank:number;
};

export function dailyReview(data:Workspace) {
  const items=new Map<string,Priority>();
  for (const row of collectionQueue(data)) {
    if (!row.missed || !row.promise) continue;
    items.set("sale-"+row.sale.id,{page:"vasooli",target:row.sale.reference,
      title:row.customer.name+" · "+row.sale.reference,category:"Missed promise",
      detail:formatMoney(row.balance)+" still due",date:row.promise,rank:0});
  }
  for (const credit of data.bankRows ?? []) {
    if (credit.direction!=="credit" || !["review","unmatched"].includes(credit.status)) continue;
    items.set("bank-"+credit.id,{page:"reconciliation",target:credit.id,category:"Unmatched credit",
      title:formatMoney(credit.amountPaise)+" · "+(credit.reference||credit.account),date:credit.date,
      detail:credit.issue||"Match this credit before recording another receipt.",rank:1});
  }
  for (const order of data.orders ?? []) {
    const accepted=order.status==="accepted";
    if (!accepted && !(order.status==="draft" && order.validUntil<=data.today)) continue;
    const date=accepted ? new Date(Date.parse(order.acceptedAt ?? order.createdAt)+330*60000).toISOString().slice(0,10) : order.validUntil;
    items.set("order-"+order.id,{page:"orders",target:order.id,category:accepted ? "Awaiting dispatch":"Review expiry",
      title:order.customerName+" · "+order.reference,date,rank:2,
      detail:accepted ? "Accepted order · "+formatMoney(order.totalPaise)+" awaiting dispatch" :
        order.validUntil===data.today ? "Quote expires today." : "Quote expired. Revise or cancel it."});
  }
  for (const doc of data.documents) {
    if (doc.reviewed) continue;
    const finding = reconcile(doc,data).find(f=>f.severity==="warning");
    if (!finding) continue;
    items.set("document-"+doc.id,{page:"documents",target:doc.id,category:"Supplier review",
      title:(doc.invoice.supplier||"Supplier unconfirmed")+" · "+(doc.invoice.number||doc.name),
      detail:finding.title,rank:3,date:doc.invoice.issueDate??doc.createdAt.slice(0,10)});
  }
  return Array.from(items.values()).sort((a,b)=>a.rank-b.rank || a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
