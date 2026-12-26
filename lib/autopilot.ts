import { collectionQueue, paymentDraft } from "./collections";
import { formatMoney, type RuleSpec, type Workspace, type Language } from "./contracts";

const days = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
export function ruleTitle(rule: RuleSpec) {
  switch (rule.kind) {
    case "overdue": return `Payments overdue by ${rule.threshold}+ day${rule.threshold === 1 ? "" : "s"}`;
    case "missed": return "Missed payment promises";
    case "weekly": return days[rule.threshold] + " collections summary";
    case "discrepancy": return `Invoices over ${rule.threshold}% above the PO total`;
    case "receipt": return "New customer payment receipts";
  }
}

export type RuleMatch = {
  key:string; title:string; text:string; saleId:string|null;
  customerId?:string; draft?:{ text:string; language:Language; expectedPaise:number };
};

export function previewRule(data: Workspace, rule: RuleSpec & {enabledOn?:string}):RuleMatch[] {
  const {today} = data;
  if (rule.kind === "receipt") return [];
  if (rule.kind === "weekly") {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay()-rule.threshold+7)%7);
    const key = date.toISOString().slice(0,10);
    if (key < (rule.enabledOn ?? today)) return [];
    const queue = collectionQueue(data);
    const top = queue.slice(0,3).map(r=>r.customer.name + " (" + r.sale.reference + ") " + formatMoney(r.balance));
    return [{ key, title:ruleTitle(rule) + " · " + key, saleId:null,
      text:`As of ${today}, ${queue.length} invoices open for ${formatMoney(data.totals.receivablesPaise)}. Overdue ${formatMoney(data.totals.overduePaise)}. ${top.join(" · ")}`.trim() }];
  }
  if (rule.kind === "discrepancy") {
    const normalize = (s:string) => s.trim().toUpperCase();
    const orders = new Map(data.purchases.map(p=>[normalize(p.reference),p]));
    const matches:RuleMatch[] = [];
    for (const {id,invoice} of data.documents) {
      const order = orders.get(normalize(invoice.purchaseOrder ?? ""));
      if (!order || !invoice.totalPaise) continue;
      const extra = invoice.totalPaise - order.totalPaise;
      if (extra * 100 <= rule.threshold * order.totalPaise) continue;
      matches.push({ key:JSON.stringify([id,order.id,invoice.totalPaise]), saleId:null,
        title:"Review " + (invoice.number || "invoice") + " against " + order.reference,
        text:`Invoice ${formatMoney(invoice.totalPaise)} exceeds order ${formatMoney(order.totalPaise)} by ${formatMoney(extra)}. Check the original before paying.` });
    }
    return matches;
  }
  const matches:RuleMatch[] = [];
  for (const row of collectionQueue(data)) {
    if (rule.kind === "missed" ? !row.missed : row.daysLate < rule.threshold || (row.promise && row.promise > today)) continue;
    const {sale,customer,balance} = row;
    const language = customer.preferredLanguage ?? data.profile.language;
    const reason = rule.kind === "missed" ? "Missed " + row.promise : row.daysLate + " days overdue";
    const draft = rule.draft && !row.latestDraft
      ? {language, expectedPaise:balance,text:paymentDraft(row,language,row.missed ? "firm":"gentle")} : undefined;
    matches.push({key:rule.kind === "missed" ? JSON.stringify([sale.id,row.promise]) : sale.id,
      saleId:sale.id,customerId:customer.id,draft,
      title:`Follow up · ${sale.reference} · ${customer.name}`,
      text:`${reason} · ${formatMoney(balance)} open` + (rule.draft ? draft ? " · Draft prepared" : " · Existing draft kept" : "")});
  }
  return matches;
}
