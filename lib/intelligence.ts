import { collectionQueue } from "./collections";
import type { ForecastInputs, Workspace } from "./contracts";

function shift(day:string,offset:number) {
  return new Date(Date.parse(day)+offset*86400000).toISOString().slice(0,10);
}

export function defaultForecast(data:Workspace):ForecastInputs {
  const saved = data.forecastInputs;
  if (saved?.asOf === data.today) return saved;
  const horizon = saved?.horizon ?? 7;
  const start = shift(data.today,-29);
  const recent = data.expenses.filter(e=>e.date>=start && e.date<=data.today).reduce((total,e)=>total+e.amountPaise,0);
  return {asOf:data.today,horizon,openingPaise:null,expensePaise:Math.round(recent*horizon/30),
    spendPaise:0,rates:saved?.rates ?? [40,70,100]};
}

export type CashItem = {
  reference:string; name:string; customer:boolean; amount:number; date:string|null;
  reason:"Promise"|"Invoice"|"Purchase"; scheduled:string|null;
};
type Day = {date:string;incoming:number;outgoing:number;balance:number|null};
type Scenario = { rate:number; closingPaise:number|null; minimumPaise:number|null; firstShortfall:string|null; collectedPaise:number; days:Day[] };
export type ForecastResult = {scenarios:Scenario[];items:CashItem[];supplierPaise:number;eligiblePaise:number;end:string};

export function forecast(data:Workspace, inputs:ForecastInputs):ForecastResult {
  const {today} = data;
  const {horizon,expensePaise,spendPaise,rates} = inputs;
  const opening = inputs.asOf === today ? inputs.openingPaise : null;
  const end = shift(today,horizon-1);
  const items:CashItem[] = [];
  for (const row of collectionQueue(data)) {
    const date = row.promise ?? row.sale.dueDate;
    // Past-due inflows have no reliable day. Defer those until the final day.
    items.push({reference:row.sale.reference,name:row.customer.name,customer:true,amount:row.balance,date,
      reason:row.promise ? "Promise":"Invoice",scheduled:!date || date>end ? null : date<today ? end:date});
  }
  const suppliers = new Map(data.suppliers.map(s=>[s.id,s.name]));
  for (const p of data.purchases) {
    if (p.totalPaise<=p.paidPaise) continue;
    const date = p.dueDate;
    items.push({reference:p.reference,name:suppliers.get(p.supplierId) ?? "Supplier",customer:false,amount:p.totalPaise-p.paidPaise,
      date,reason:"Purchase",scheduled:!date || date<today ? today : date>end ? null:date});
  }
  items.sort((a,b)=>(a.scheduled??"z").localeCompare(b.scheduled??"z") || a.reference.localeCompare(b.reference));
  let supplierPaise=0, eligiblePaise=0;
  const due = new Map<string,number>();
  for (const item of items) {
    if (!item.scheduled) continue;
    if (item.customer) eligiblePaise+=item.amount;
    else {
      supplierPaise+=item.amount;
      due.set(item.scheduled,(due.get(item.scheduled)??0)+item.amount);
    }
  }
  const scenarios = rates.map(rate=>{
    const incoming = new Map<string,number>();
    let collectedPaise=0;
    for (const item of items) {
      if (!item.customer || !item.scheduled) continue;
      const value = Math.round(item.amount*rate/100);
      collectedPaise+=value;
      incoming.set(item.scheduled,(incoming.get(item.scheduled)??0)+value);
    }
    let balance = opening, minimumPaise = opening;
    let firstShortfall:string|null=null;
    const days:Day[]=[];
    for (let i=0;i<horizon;i++) {
      const date=shift(today,i);
      const expenses=Math.round(expensePaise*(i+1)/horizon)-Math.round(expensePaise*i/horizon);
      const outgoing=(due.get(date)??0)+expenses+(i===0 ? spendPaise:0);
      const received=incoming.get(date)??0;
      if (balance!==null) {
        balance+=received-outgoing;
        if (!Number.isSafeInteger(balance)) throw new Error("Forecast exceeds the supported range.");
        minimumPaise=Math.min(minimumPaise??balance,balance);
        if (balance<0 && !firstShortfall) firstShortfall=date;
      }
      days.push({date,incoming:received,outgoing,balance});
    }
    return {rate,closingPaise:balance,minimumPaise,firstShortfall,collectedPaise,days};
  });
  return {scenarios,items,supplierPaise,eligiblePaise,end};
}
