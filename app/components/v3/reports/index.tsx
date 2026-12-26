"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { formatMoney, type Workspace } from "@/lib/contracts";
import { dailyReview, type Statement } from "@/lib/v3/reports";
import type { Page } from "../../dashboard";
import { api, Busy, dateLabel, Empty, errorMessage, ErrorMessage } from "../../ui";
import styles from "./reports.module.css";

type Props = {workspace:Workspace;initialText?:string;open:(page:Page,filter?:string)=>void};

export function TodayReview({workspace,open}:Props) {
  const [limit,setLimit]=useState(3);
  const items=dailyReview(workspace);
  return <section className={styles.review} aria-label="Today’s priorities">
    <div className="section-heading"><h2>Today’s priorities</h2>
      {items.length>3 && <button className="text-button" onClick={()=>setLimit(limit===3?items.length:3)}>
        {limit===3?"Show all "+items.length:"Show less"} <ArrowRight size={14}/>
      </button>}
    </div>
    {items.length ? <div className={styles.cards}>{items.slice(0,limit).map(item=>
      <button key={item.page+item.target} className="panel" onClick={()=>open(item.page,item.target)}>
        <span><b>{item.category}</b><small>{dateLabel(item.date)}</small></span>
        <strong>{item.title}</strong>
        <span>{item.detail}<ChevronRight size={16}/></span>
      </button>)}</div> : <p className={styles.clear}>You’re caught up on promises, credits, orders and supplier reviews.</p>}
  </section>;
}

function StatementTable({data,open}:{data:Statement;open:Props["open"]}) {
  return <section className={styles.paper}>
    <div className="panel-heading"><div><h2>{data.customer}</h2>
      <p>{data.business} · {data.from ? dateLabel(data.from,true) : "All entries"} through {dateLabel(data.to,true)}</p>
    </div><small>{data.count} {data.count===1?"entry":"entries"}</small></div>
    <div className={styles.summary}>
      <div><small>Opening balance</small><strong>{formatMoney(data.openingPaise)}</strong></div>
      <div><small>Net sales</small><strong>{formatMoney(data.salesPaise)}</strong></div>
      <div><small>Net receipts</small><strong>{formatMoney(data.paymentsPaise)}</strong></div>
      <div><small>Closing balance</small><strong>{formatMoney(data.closingPaise)}</strong></div>
    </div>
    <p className={styles.note}>Positive amounts increase the balance due. Reversals appear on the day they were recorded.</p>
    {data.entries.length ? <div className="table-scroll"><table>
      <thead><tr><th>Date</th><th>Invoice</th><th>Entry</th><th>Change</th><th>Balance</th></tr></thead>
      <tbody>{data.entries.map(entry=><tr key={entry.id}>
        <td>{dateLabel(entry.date,true)}</td><td>{entry.active ?
          <button className="text-button" onClick={()=>open("vasooli",entry.reference)}>{entry.reference}</button> :
          entry.reference}</td>
        <td>{entry.kind}{entry.kind.startsWith("Receipt") && <small className={styles.receipt}> #{entry.recordId.slice(-8)}</small>}</td>
        <td>{entry.signedPaise>0?"+":""}{formatMoney(entry.signedPaise)}</td>
        <td><strong>{formatMoney(entry.balancePaise)}</strong></td>
      </tr>)}</tbody>
    </table></div> : <Empty>No ledger entries for this period.</Empty>}
  </section>;
}

function Results({query,open,onPage}:{query:string;open:Props["open"];onPage:(n:number)=>void}) {
  const [result,setResult]=useState<Statement>();
  const [error,setError]=useState("");
  const [printing,setPrinting]=useState(false);
  const [full,setFull]=useState<Statement>();
  const [attempt,setAttempt]=useState(0);
  const url="/api/v3/reports?"+query;
  useEffect(()=>{
    let current=true;
    void api<Statement>(url).then(data=>{if(current) setResult(data);})
      .catch(reason=>{if(current) setError(errorMessage(reason));});
    return ()=>{current=false;};
  },[url,attempt]);

  async function print() {
    setError("");
    setPrinting(true);
    try {
      const data=await api<Statement>(url+"&format=print");
      flushSync(()=>setFull(data));
      window.print();
    } catch(e) {setError(errorMessage(e));}
    finally {setPrinting(false);setFull(undefined);}
  }

  if (!result) return error ? <><ErrorMessage>{error}</ErrorMessage>
    <button className="button secondary" onClick={()=>{setError("");setAttempt(attempt+1);}}>Retry</button>
  </> : <Busy>Loading statement…</Busy>;
  const pages=Math.ceil(result.count/result.pageSize);
  return <section className={"panel "+styles.results}>
    <div className={styles.actions}>
      <button className="button secondary" onClick={()=>void print()} disabled={printing}><Printer size={15}/> Print statement</button>
      <a className="button primary" download href={url+"&format=csv"}><Download size={15}/> Export CSV</a>
    </div>
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <StatementTable data={full??result} open={open}/>
    {pages>1 && <div className={styles.pages}>
      <button className="button secondary" disabled={result.page===1} onClick={()=>onPage(result.page-1)}><ChevronLeft size={15}/> Previous</button>
      <small>Page {result.page} of {pages}</small>
      <button className="button secondary" disabled={result.page===pages} onClick={()=>onPage(result.page+1)}>Next <ChevronRight size={15}/></button>
    </div>}
  </section>;
}

export function Statements({workspace,initialText,open}:Props) {
  const [customer,setCustomer]=useState(initialText || workspace.customers[0]?.id || "");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState(workspace.today);
  const [page,setPage]=useState(1);
  const params=new URLSearchParams({customerId:customer,to,page:String(page)});
  if (from) params.set("from",from);
  const query=params.toString();
  const invalid=!to || from>to;
  return <div className={styles.statements}>
    <div className="page-head"><div><h1>Customer statements</h1>
      <p>Review invoices, receipts and reversals over any date range.</p></div>
    </div>
    {!workspace.customers.length ? <section className="panel simple-panel">
      <Empty>Add a customer before viewing a statement.</Empty>
      <button className="button secondary" onClick={()=>open("customers")}>Open customers</button>
    </section> : <>
      <div className={"panel form-stack "+styles.filters}>
        <label>Customer<select aria-label="Customer" value={customer} onChange={e=>{setCustomer(e.target.value);setPage(1);}}>
          {workspace.customers.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
        </select></label>
        <label>From date<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label>
        <label>To date<input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label>
        <button className="button secondary" onClick={()=>{setFrom("");setTo(workspace.today);setPage(1);}}>All dates</button>
      </div>
      {invalid ? <ErrorMessage>Choose an end date on or after the start date.</ErrorMessage> :
        <Results key={query} query={query} open={open} onPage={setPage}/>}
    </>}
  </div>;
}
