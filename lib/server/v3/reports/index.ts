import { z } from "zod";
import { safePaise, StoreError, type Sql } from "../../db/database";
import type { Statement, StatementEntry } from "@/lib/v3/reports";

const day=z.iso.date().refine(s=>s>="0001-01-01");
export const statementQuery=z.strictObject({
  customerId:z.string().trim().min(1).max(200),from:day.optional(),to:day,
  page:z.coerce.number().int().positive().max(1000000).default(1),
  format:z.enum(["json","csv","print"]).default("json"),
}).refine(q=>!q.from || q.from<=q.to);

// Keep both sides of each reversal on their posting dates. Joining through sales
// (including reversed records) keeps each customer's historical balance intact.
const postings=`WITH entries AS (
  SELECT l.id,l.record_id,s.id AS sale_id,s.reference,s.reversed_at IS NULL AS active,
    l.booked_on,l.type,l.amount_paise,l.reverses_entry_id IS NOT NULL AS reversal,
    CASE WHEN l.type='payment' THEN -l.amount_paise ELSE l.amount_paise END AS signed,
    CASE WHEN l.reverses_entry_id IS NULL AND l.type='sale' THEN 0
         WHEN l.reverses_entry_id IS NULL THEN 1 WHEN l.type='payment' THEN 2 ELSE 3 END AS sequence
  FROM hisaab.ledger_entries l
  LEFT JOIN hisaab.payments p ON l.type='payment' AND p.business_id=l.business_id AND p.id=l.record_id
  JOIN hisaab.sales s ON s.business_id=l.business_id AND s.id=CASE WHEN l.type='sale' THEN l.record_id ELSE p.sale_id END
  WHERE l.business_id=$1 AND s.customer_id=$2 AND l.type IN ('sale','payment') AND l.booked_on <= $3
)`;

type Amount=string|number;
type Summary={opening:Amount;sales:Amount;payments:Amount;closing:Amount;count:number};
type Row=Omit<StatementEntry,"signedPaise"|"balancePaise"> & {signed:Amount;balance:Amount};

export async function statement(sql:Sql,id:string,query:z.infer<typeof statementQuery>):Promise<Statement> {
  const {customerId,from,to,format}=query;
  const [party]=await sql.query<{business:string;customer:string}>(`
    SELECT b.profile->>'name' AS business, c.name AS customer
    FROM hisaab.businesses b JOIN hisaab.customers c ON c.business_id=b.id
    WHERE b.id=$1 AND c.id=$2 FOR SHARE OF b`,[id,customerId]);
  if (!party) throw new StoreError("Customer not found in this workspace.",404);
  const bindings=[id,customerId,to,from??"0001-01-01"];
  const [summary]=await sql.query<Summary>(postings+`
    SELECT COALESCE(SUM(signed) FILTER (WHERE booked_on<$4),0) AS opening,
      COALESCE(SUM(amount_paise) FILTER (WHERE booked_on>=$4 AND type='sale'),0) AS sales,
      COALESCE(SUM(amount_paise) FILTER (WHERE booked_on>=$4 AND type='payment'),0) AS payments,
      COALESCE(SUM(signed),0) AS closing,
      (COUNT(*) FILTER (WHERE booked_on>=$4))::int AS count FROM entries`,bindings);
  const pageSize=25;
  const page=format==="json"?Math.min(query.page,Math.max(1,Math.ceil(summary.count/pageSize))):1;
  const rows=await sql.query<Row>(postings+`, balances AS (
    SELECT *,SUM(signed) OVER (ORDER BY booked_on,sequence,id ROWS UNBOUNDED PRECEDING) AS balance
    FROM entries
  )
  SELECT id,record_id AS "recordId",sale_id AS "saleId",reference,active,booked_on::text AS date,
    (CASE WHEN type='sale' THEN 'Invoice' ELSE 'Receipt' END || CASE WHEN reversal THEN ' reversal' ELSE '' END) AS kind,
    signed,balance FROM balances WHERE booked_on>=$4 ORDER BY booked_on,sequence,id LIMIT $5 OFFSET $6`,
  [...bindings,format==="json"?pageSize:null,(page-1)*pageSize]);
  return {...party,customerId,from:from??null,to,page,pageSize,count:summary.count,
    openingPaise:safePaise(summary.opening),salesPaise:safePaise(summary.sales),
    paymentsPaise:safePaise(summary.payments),closingPaise:safePaise(summary.closing),
    entries:rows.map(({signed,balance,...row})=>({...row,signedPaise:safePaise(signed),balancePaise:safePaise(balance)}))};
}

function csvText(raw:string) {
  const flat=raw.replace(/[\r\n\t]/g," ");
  const safe=/^[\s\u200b]*[=+@\-]/u.test(flat.normalize("NFKC"))?"'"+flat:flat;
  return '"'+safe.replace(/"/g,'""')+'"';
}
function rupees(paise:number) {
  const value=Math.abs(paise);
  return (paise<0?"-":"")+Math.trunc(value/100)+"."+String(value%100).padStart(2,"0");
}

export function statementCsv(data:Statement) {
  const rows=[
    "Business,Customer,Date,Entry,Invoice,Source ID,Change (INR),Running balance (INR)",
    [csvText(data.business),csvText(data.customer),data.from??"Start","Opening balance","","","",rupees(data.openingPaise)].join(","),
    ...data.entries.map(e=>[csvText(data.business),csvText(data.customer),e.date,e.kind,csvText(e.reference),csvText(e.recordId),rupees(e.signedPaise),rupees(e.balancePaise)].join(",")),
    [csvText(data.business),csvText(data.customer),data.to,"Closing balance","","","",rupees(data.closingPaise)].join(","),
  ];
  return "\uFEFF"+rows.join("\r\n")+"\r\n";
}
