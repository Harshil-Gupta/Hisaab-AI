"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowRight, CheckCheck, FileUp, Search } from "lucide-react";
import { formatMoney, type Workspace } from "../../../../lib/contracts";
import { candidates, matchIndex, normalized, type BankCommand, type BankRow } from "../../../../lib/v3/reconciliation";
import { columns, defaultMapping, mapCsv, previewRows, readCsv } from "../../../../lib/v3/reconciliation/csv";
import type { Page } from "../../dashboard";
import type { Mutate } from "../../data-pages";
import { dateLabel, Empty, ErrorMessage, errorMessage, Modal, SuccessMessage } from "../../ui";
import styles from "./reconciliation.module.css";

type Props={workspace:Workspace;initialText:string;mutate:Mutate;open:(page:Page,filter?:string)=>void};
type ActionProps={workspace:Workspace;busy:boolean;error:string;submit:(cmd:BankCommand)=>void};
const filters=["All","Pending","Suggested","Ambiguous","Review","Unmatched","Linked","Excluded"];
const newMapping=()=>defaultMapping([]);
const fieldNames={date:"Date",amount:"Amount or credit",reference:"Reference / UTR",direction:"Credit / debit type",description:"Description",debit:"Separate debit amount"};

export function Reconciliation({workspace,initialText,mutate,open}:Props) {
  const all=workspace.bankRows??[];
  const [selected,setSelected]=useState(initialText);
  const [filter,setFilter]=useState(initialText==="unmatched"?"Pending":"All");
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(25);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const last=useRef<{key:string;requestId:string}|null>(null);
  const selectedRow=all.find(r=>r.id===selected);
  const index=useMemo(()=>matchIndex(workspace),[workspace]);
  const entries=useMemo(()=> (workspace.bankRows??[]).map(row=>({row,label:row.status==="unmatched"?candidates(row,index).label:
    row.status==="linked"?"Linked":row.status==="excluded"?"Excluded":"Review"})),[workspace.bankRows,index]);
  const unresolved=all.filter(r=>r.status==="unmatched"||r.status==="review");
  const shown=entries.filter(({row,label})=>(filter==="All" || label===filter || (filter==="Pending" && (row.status==="unmatched"||row.status==="review")))
    && normalized([row.account,row.description,row.reference,row.date].join(" ")).includes(normalized(query)));
  function choose(id:string) { if(!busy){setSelected(id);setError("");setNotice("");} }
  async function submit(cmd:BankCommand) {
    if(busy) return;
    const key=JSON.stringify(cmd);
    if(last.current?.key!==key) last.current={key,requestId:crypto.randomUUID()};
    setBusy(true);setError("");
    try {
      const next=await mutate({...cmd,confirmed:true,requestId:last.current.requestId});
      last.current=null;
      setSelected("");
      setFilter("All");setQuery("");setLimit(25);
      const count=(next.bankRows?.length??0)-all.length;
      setNotice(cmd.type==="bank_import" ? count+" rows imported. "+(cmd.rows.length-count)+" duplicate references skipped."
        :cmd.type==="bank_link"?"Existing receipt linked. No new payment recorded."
        :cmd.type==="bank_post"?"Payment recorded and linked."
        :cmd.type==="bank_exclude"?"Row excluded.":"Row returned for review.");
    } catch(e) { setError(errorMessage(e)); }
    finally {setBusy(false);}
  }
  const actions={workspace,busy,error,submit};
  return <>
    <div className="page-head">
      <div><h1>Bank reconciliation</h1><p>Match bank and UPI credits to customer receipts or open invoices.</p></div>
      <button className="button primary" onClick={()=>choose("import")}><FileUp size={16}/> Import CSV</button>
    </div>
    <div className={"panel "+styles.stats}>
      <div><small>Pending credits</small><strong>{formatMoney(unresolved.filter(r=>r.direction==="credit").reduce((a,r)=>a+r.amountPaise,0))}</strong></div>
      <div><small>Rows to review</small><strong>{unresolved.length}</strong></div>
      <div><small>Linked receipts</small><strong>{all.filter(r=>r.status==="linked").length}</strong></div>
    </div>
    {notice && <SuccessMessage>{notice}</SuccessMessage>}
    <section className="panel separated">
      <div className="data-toolbar">
        <div className="segmented">{filters.map(name=><button key={name} aria-pressed={name===filter} className={name===filter?"active":""}
          onClick={()=>{setFilter(name);setLimit(25);}}>{name}</button>)}</div>
        <label className="search-field"><Search size={16}/><input aria-label="Search statement" type="search" placeholder="Account, UTR or description" value={query}
          onChange={e=>{setQuery(e.target.value);setLimit(25);}}/></label>
      </div>
      {!all.length?<Empty>Import a CSV to preview incoming credits. No live bank connection is needed.</Empty>
        :!shown.length?<Empty>No matching rows in this view.</Empty>:shown.slice(0,limit).map(({row,label})=>{
          const reference=row.reference||"No reference";
          return <button key={row.id} onClick={()=>choose(row.id)} aria-label={"Review "+reference} className={styles.row}>
            <span><strong>{reference}</strong><small>{row.description||row.direction} · {row.account} · {dateLabel(row.date,true)}</small></span>
            <span className={"pill "+(label==="Linked"?"green":label==="Excluded"?"neutral":"amber")}>{label}</span>
            <strong>{formatMoney(row.amountPaise)}<small>{row.direction}</small></strong>
            <ArrowRight size={15}/>
          </button>;
        })}
      {shown.length>limit && <button className="button secondary" onClick={()=>setLimit(limit+25)}>Show more rows</button>}
    </section>
    {selected==="import" && <Modal title="Import statement" onClose={()=>choose("")}><ImportForm {...actions}/></Modal>}
    {selectedRow && <Modal title="Review transaction" onClose={()=>choose("")}>
      <Review key={selectedRow.id} row={selectedRow} open={open} {...actions}/>
    </Modal>}
  </>;
}

function ImportForm({workspace,busy,error,submit}:ActionProps) {
  const [account,setAccount]=useState("Main account");
  const [text,setText]=useState("");
  const [csv,setCsv]=useState<ReturnType<typeof readCsv>>();
  const [mapping,setMapping]=useState(newMapping);
  const [issue,setIssue]=useState("");
  const [loading,setLoading]=useState(false);
  function parse(value:string){
    setText(value);setIssue("");setCsv(undefined);
    if(!value.trim()) return;
    try {const parsed=readCsv(value);setCsv(parsed);setMapping(defaultMapping(parsed.headers));}
    catch(e){setIssue(errorMessage(e));}
  }
  async function upload(file:File){
    setLoading(true);
    try {
      if(file.size>512000) throw new Error("Split the CSV into files smaller than 500 KB.");
      parse(await file.text());
    } catch(e) {parse("");setIssue(errorMessage(e));}
    finally {setLoading(false);}
  }
  let message=issue;
  let preview:ReturnType<typeof previewRows>=[];
  if(csv) {
    try {
      preview=previewRows(mapCsv(csv,mapping,workspace.today),(workspace.bankRows??[]).filter(r=>normalized(r.account)===normalized(account)));
    } catch(e) {message=errorMessage(e);}
  }
  return <form className={"stack form-stack "+styles.dialog} onSubmit={event=>{
    event.preventDefault();
    if(!message && preview.length && account.trim()) submit({type:"bank_import",account,rows:preview.map(p=>p.row)});
  }}>
    <small>Choose a consistent account label for duplicate checks. Use up to 250 rows. The CSV stays in your browser. Only mapped fields are saved.</small>
    <label>Account label<input maxLength={80} disabled={busy} value={account} onChange={e=>setAccount(e.target.value)} required/></label>
    <label>CSV file<input type="file" disabled={busy||loading} accept=".csv,text/csv" onChange={e=>{
      const file=e.target.files?.[0];if(file) void upload(file);e.target.value="";
    }}/></label>
    <label>Paste CSV<textarea disabled={busy||loading} rows={3} maxLength={512000} placeholder="Date,Reference,Amount,Description" value={text} onChange={e=>parse(e.target.value)}/></label>
    {csv && <div className="field-grid">{columns.map(key=><label key={key}>{fieldNames[key]}
      <select disabled={busy} value={mapping[key]} onChange={e=>setMapping({...mapping,[key]:Number(e.target.value)})}>
        <option value={-1}>{key==="date"||key==="amount"?"Select column":"Unused"}</option>
        {csv.headers.map((h,i)=><option key={i} value={i}>{h||"Column "+(i+1)}</option>)}
      </select></label>)}</div>}
    <small>Use DD/MM/YYYY or YYYY-MM-DD. Positive amounts count as credits unless a separate debit or type column says otherwise. Choose a unique transaction reference where available.</small>
    {message && <ErrorMessage>{message}</ErrorMessage>}
    {!!preview.length && <>
      <h3>Preview · {preview.length} rows</h3>
      <div className={"table-scroll "+styles.preview}><table>
        <thead><tr><th>Date</th><th>Reference</th><th>Amount</th><th>Action</th></tr></thead>
        <tbody>{preview.map(({row,action},i)=><tr key={i}>
          <td>{row.date}</td><td>{row.reference||"—"}</td><td>{formatMoney(row.amountPaise)} · {row.direction}</td><td>{action}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <div className="wrap-row">
      <button type="submit" className="button primary" disabled={busy||loading||!preview.length||!account.trim()||!!message}>Import rows</button>
      <small>Each payment requires a separate confirmation.</small>
    </div>
  </form>;
}

function Review({workspace,row,busy,error,submit,open}:ActionProps & {row:BankRow;open:Props["open"]}) {
  const [mode,setMode]=useState<"link"|"post">("link");
  const [paymentId,setPaymentId]=useState("");
  const [saleId,setSaleId]=useState("");
  const [distinct,setDistinct]=useState(false);
  const index=matchIndex(workspace);
  const {receipts,invoices,likelyReceipts,likelyInvoices}=candidates(row,index);
  const receipt=receipts.find(r=>r.p.id===paymentId);
  const invoice=invoices.find(r=>r.sale.id===saleId);
  const key={id:row.id,revision:row.revision};
  const linked=workspace.payments.find(p=>p.id===row.paymentId);
  const linkedSale=linked && index.sales.get(linked.saleId);
  const duplicate=!!saleId && workspace.payments.some(p=>p.saleId===saleId && p.amountPaise===row.amountPaise && p.date===row.date);
  return <div className={"stack form-stack "+styles.dialog}>
    <div className={styles.detail}><h3>{formatMoney(row.amountPaise)} · {row.direction}</h3>
      <p>{row.reference||"No reference"} · {dateLabel(row.date,true)} · {row.account}</p>
      {row.description && <small>{row.description}</small>}
    </div>
    {row.status==="linked" ? <>
      <SuccessMessage>Linked to {linkedSale?.reference} · {linked && dateLabel(linked.date,true)}</SuccessMessage>
      {linkedSale && <button className="button secondary" onClick={()=>open("vasooli",linkedSale.reference)}>View invoice <ArrowRight size={15}/></button>}
    </> : row.status==="excluded" ?
      <button className="button secondary" disabled={busy} onClick={()=>submit({type:"bank_reopen",...key})}>Reopen row</button>
      : <>
        {row.issue && <p className={styles.warn}>{row.issue}</p>}
        {row.direction==="credit" && <>
          <small>{likelyReceipts.length} likely existing receipts · {likelyInvoices.length} possible invoice matches. Verify the customer, amount and date before confirming.</small>
          <div className="segmented">
            <button className={mode==="link"?"active":""} onClick={()=>setMode("link")} disabled={busy}>Link existing receipt</button>
            <button className={mode==="post"?"active":""} onClick={()=>setMode("post")} disabled={busy}>Record new payment</button>
          </div>
          {mode==="link" ? <>
            {receipts.length ? <>
              <label>Existing receipt<select value={paymentId} disabled={busy} onChange={e=>setPaymentId(e.target.value)}>
                <option value="">Choose an unlinked receipt</option>
                {receipts.map(({p,sale,reason})=><option key={p.id} value={p.id}>{sale.reference} · {index.names.get(sale.customerId)?.name} · {p.date} · {reason} · {p.id.slice(-6)}</option>)}
              </select></label>
              {receipt && <small>{receipt.reason} · {receipt.sale.reference} · {formatMoney(receipt.p.amountPaise)} received {dateLabel(receipt.p.date,true)}. Linking leaves the ledger unchanged.</small>}
              <button disabled={busy||!receipt} className="button primary" onClick={()=>submit({type:"bank_link",...key,paymentId})}><CheckCheck size={15}/>Confirm link</button>
            </>:<p>No unlinked receipts for this amount. Choose Record new payment if this credit has yet to be booked.</p>}
          </>:<>
            {!!likelyReceipts.length && <p className={styles.warn}>There may already be a receipt for this credit. Review existing receipts first.</p>}
            {invoices.length ? <>
              <label>Invoice<select value={saleId} disabled={busy} onChange={e=>{setSaleId(e.target.value);setDistinct(false);}}>
                <option value="">Choose an invoice</option>
                {invoices.map(({sale,balance,reason})=><option key={sale.id} value={sale.id}>{sale.reference} · {index.names.get(sale.customerId)?.name} · {formatMoney(balance)} · {reason}</option>)}
              </select></label>
              {invoice && <p>{invoice.reason} · Record {formatMoney(row.amountPaise)} against {invoice.sale.reference} for {index.names.get(invoice.sale.customerId)?.name}. Remaining balance will be {formatMoney(invoice.balance-row.amountPaise)}.</p>}
              {duplicate && <label className="financial-confirm"><input type="checkbox" disabled={busy} checked={distinct} onChange={e=>setDistinct(e.target.checked)}/>I verified this is separate from the same-day receipt for this amount.</label>}
              <button disabled={busy||!invoice||(duplicate&&!distinct)} className="button primary" onClick={()=>{
                if(invoice) submit({type:"bank_post",...key,saleId,expectedPaise:invoice.balance,distinctReceipt:distinct});
              }}>Confirm payment</button>
            </>:<p>No single invoice can accept the full amount on this date. Leave split and excess payments pending for manual review.</p>}
          </>}
        </>}
        <button className="text-button" disabled={busy} onClick={()=>submit({type:"bank_exclude",...key})}>Exclude row from matching</button>
      </>}
    {error && <ErrorMessage>{error}</ErrorMessage>}
  </div>;
}
