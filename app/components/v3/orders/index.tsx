"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronRight, FileText, Plus, Printer, Search } from "lucide-react";
import { formatMoney, type Payment, type Sale, type Workspace } from "@/lib/contracts";
import { customerCopy, orderSeedSchema, type Order, type OrderCommand, type OrderSeed } from "@/lib/v3/orders";
import type { Mutate } from "../../data-pages";
import type { Page } from "../../dashboard";
import { dateLabel, Empty, errorMessage, ErrorMessage, Modal, shiftDate, SuccessMessage } from "../../ui";
import { Editor, Estimate } from "./editor";
import styles from "./orders.module.css";

type Props = { workspace:Workspace;initialText:string;mutate:Mutate;open:(page:Page,filter?:string)=>void };
type Decision = "quote_accept"|"quote_cancel"|"quote_dispatch";
const decisionLabels = {quote_accept:"Confirm order",quote_cancel:"Confirm cancellation",quote_dispatch:"Confirm dispatch"};
const success = {quote_save:"Quote saved.",quote_accept:"Order accepted.",quote_dispatch:"Order dispatched and sale recorded.",quote_cancel:"Cancellation recorded."};

function readSeed(input:string, orders:Order[]):{id:string;seed:OrderSeed|null;issue?:string} {
  if (!input) return {id:"",seed:null};
  const direct=orders.find(o=>o.id===input || o.reference===input);
  if (direct) return {id:direct.id,seed:null};
  try {
    const seed=orderSeedSchema.parse(JSON.parse(input));
    const prior=orders.find(o=>o.id===seed.id);
    if (seed.id && (!prior || prior.status!=="draft" || prior.revision!==seed.revision)) {
      return {id:prior?.id ?? "",seed:null,issue:"The requested version is no longer editable. Check the latest quote before making changes."};
    }
    const lines=seed.lines?.map((line,i)=>({
      ...(line.id ? prior?.lines.find(old=>old.id===line.id) : prior?.lines[i]),...line,
    })) ?? prior?.lines;
    return {id:seed.id ?? "",seed:{...prior,...seed,lines}};
  } catch {return {id:"",seed:null,issue:"This quote could not be opened. Select a quote below."};}
}

const timelineDate = new Intl.DateTimeFormat("en-IN", {timeZone:"Asia/Kolkata", day:"numeric", month:"short", year:"numeric"});

function OrderStatus({order,workspace}:{order:Order;workspace:Workspace}) {
  const expired=order.status==="draft" && order.validUntil<workspace.today;
  const reversed=order.status==="dispatched" && !workspace.sales.some(s=>s.id===order.saleId);
  const label=expired?"Expired":reversed?"Sale reversed":order.status.charAt(0).toUpperCase()+order.status.slice(1);
  return <span className={"pill "+(expired||reversed?"danger":order.status==="draft"?"amber":order.status==="cancelled"?"neutral":"green")}>{label}</span>;
}

function Copy({value,back,sale,receipt}:{value:ReturnType<typeof customerCopy>;back:()=>void;sale?:Sale;receipt?:Payment}) {
  const heading=receipt ? "Payment receipt" : sale ? "Dispatch summary" : "Quotation";
  return <section className={styles.customer}>
    <div className={"wrap-row "+styles.tools}>
      <button className="button secondary" onClick={back}><ArrowLeft size={15}/> Back to quote</button>
      <button className="button primary" onClick={()=>window.print()}><Printer size={15}/> Print / Save PDF</button>
    </div>
    <article className={styles.paper} aria-label={sale ? heading : "Customer quotation"}>
      <strong>{value.businessName}</strong>
      <div className={styles.headline}><h1>{heading}</h1><p>{value.reference} · v{value.version}</p></div>
      <div className={styles.headline}><strong>{value.customerName}</strong><p>{sale ? dateLabel(receipt?.date ?? sale.date,true) : "Valid until "+dateLabel(value.validUntil,true)}</p></div>
      {sale && <p>Invoice {sale.reference}</p>}
      {receipt ? <>
        <div className={styles.copyLine}><strong>Amount received</strong><strong>{formatMoney(receipt.amountPaise)}</strong></div>
        <p>Payment reference · {receipt.id}</p>
      </> : <>
      {value.lines.map((line,i)=><div key={i} className={styles.copyLine}>
        <div><strong>{line.description}</strong><p>{line.quantity} × {formatMoney(line.unitPaise)}</p></div>
        <strong>{formatMoney(line.quantity*line.unitPaise)}</strong>
      </div>)}
      <div className={styles.headline}><p>Subtotal</p><strong>{formatMoney(value.grossPaise)}</strong></div>
      <div className={styles.headline}><p>Discount</p><strong>{formatMoney(value.discountPaise ? -value.discountPaise:0)}</strong></div>
      <div className={styles.copyLine}><h2>Total</h2><h2>{formatMoney(value.totalPaise)}</h2></div>
      {sale && <div className={styles.headline}><p>{sale.dueDate && "Due "+dateLabel(sale.dueDate,true)}</p><strong>{formatMoney(sale.amountPaise-sale.paidPaise)} outstanding</strong></div>}
      </>}
    </article>
  </section>;
}

export function Orders({workspace,mutate,initialText,open}:Props) {
  const orders=workspace.orders ?? [];
  const [initial]=useState(()=>readSeed(initialText,orders));
  const [selection,setSelection]=useState(initial.id);
  const [editor,setEditor]=useState<OrderSeed|null>(initial.seed);
  const [decision,setDecision]=useState<Decision|null>(null);
  const [preview,setPreview]=useState("");
  const [error,setError]=useState(initial.issue??"");
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("All");
  const [limit,setLimit]=useState(20);
  const [busy,setBusy]=useState(false);
  const request=useRef<{key:string;id:string}|null>(null);
  const order=orders.find(o=>o.id===selection);
  const sale=workspace.sales.find(s=>s.id===order?.saleId);
  const payments=workspace.payments.filter(p=>p.saleId===order?.saleId);
  const [due,setDue]=useState(shiftDate(workspace.today,7));
  const visible=orders.filter(o=>(filter==="All" || o.status===filter.toLowerCase()) &&
    [o.reference,o.customerName,...o.lines.map(l=>l.description)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function clear() {setError("");setNotice("");}
  function back() {
    if (busy) return;
    if (editor) setEditor(null); else setSelection("");
    clear();
    window.scrollTo(0,0);
  }
  function decide(next:Decision|null) {if (!busy) {clear();setDecision(next);}}
  async function save(cmd:OrderCommand) {
    if (busy) return;
    clear();
    const key=JSON.stringify(cmd);
    if (request.current?.key!==key) request.current={key,id:crypto.randomUUID()};
    setBusy(true);
    try {
      await mutate({...cmd,requestId:request.current.id,confirmed:true});
      request.current=null;
      setSelection(cmd.id);
      setNotice(success[cmd.type]);
      setEditor(null);
      setDecision(null);
      window.scrollTo(0,0);
    } catch(e) { setError(errorMessage(e)); }
    finally {setBusy(false);}
  }
  const receipt=payments.find(p=>p.id===preview);
  if (preview && order && (preview==="quote" || (sale && (preview==="dispatch" || receipt)))) {
    return <Copy value={customerCopy(order)} sale={preview==="quote"?undefined:sale} receipt={receipt} back={()=>setPreview("")}/>;
  }
  const draft=order?.status==="draft";
  const accepted=order?.status==="accepted";
  const unavailable=order?.lines.some(line=>line.productId && !workspace.products?.some(p=>p.id===line.productId));
  const demand=new Map<string,number>();
  for (const line of order?.lines ?? []) if (line.productId) demand.set(line.productId,(demand.get(line.productId) ?? 0)+line.quantity);
  const shortages=workspace.products?.filter(p=>(demand.get(p.id)??0)>p.available) ?? [];
  return <>
    <div className="page-head"><div><h1>Quotes &amp; orders</h1><p>Review pricing, reserve stock and record a sale at dispatch.</p></div>
      {!editor && !order && <button className="button primary" onClick={()=>{clear();setEditor({});}}><Plus size={16}/> New quote</button>}
      {order && !editor && <button className="button secondary" onClick={back}><ArrowLeft size={15}/> All quotes</button>}
    </div>
    {editor ? <Editor seed={editor} workspace={workspace} busy={busy} error={error} save={save} back={back}/> :
      <div className={styles.stack}>
        {notice && <SuccessMessage>{notice}</SuccessMessage>}
        {!decision && error && <ErrorMessage>{error}</ErrorMessage>}
        {!order ? <section className="panel">
          <div className="data-toolbar">
            <div className="segmented">{["All","Draft","Accepted","Dispatched","Cancelled"].map(name=><button key={name}
              className={filter===name?"active":""} aria-pressed={filter===name} onClick={()=>{setFilter(name);setLimit(20);}}>{name}</button>)}</div>
            <label className="search-field"><Search size={15}/><input type="search" aria-label="Search quotes" placeholder="Customer, item or quote" value={query}
              onChange={e=>{setQuery(e.target.value);setLimit(20);}}/></label>
          </div>
          {visible.slice(0,limit).map(o=><button key={o.id} className={styles.row} onClick={()=>{clear();setSelection(o.id);window.scrollTo(0,0);}}>
            <span className="avatar"><FileText size={16}/></span>
            <span className={styles.identity}><strong>{o.customerName}</strong><small>{o.reference} · v{o.version} · {o.lines.length} {o.lines.length===1?"item":"items"}</small></span>
            <OrderStatus order={o} workspace={workspace}/><strong>{formatMoney(o.totalPaise)}</strong><ChevronRight size={16}/>
          </button>)}
          {!visible.length && <Empty>{orders.length?"No matching quotes.":"Create a quote here or bring pricing across from the margin simulator."}</Empty>}
          {limit<visible.length && <div className="simple-panel"><button className="button secondary" onClick={()=>setLimit(limit+20)}>Show more</button></div>}
        </section> : <>
          <section className="panel simple-panel stack">
            <div className="wrap-row"><h2>{order.customerName}</h2><OrderStatus order={order} workspace={workspace}/></div>
            <small>{order.reference} · Version {order.version} · Valid until {dateLabel(order.validUntil,true)}</small>
            <Estimate totals={order}/>
            {order.lines.map(line=><div key={line.id} className={styles.copyLine}>
              <div><strong>{line.description}</strong><p>{line.quantity} × {formatMoney(line.unitPaise)} · Unit cost {formatMoney(line.unitCostPaise)}</p>
                <small>{line.productId ? workspace.products?.find(p=>p.id===line.productId)?.name ?? "Tracked product unavailable" : "Untracked / service"}</small></div>
              <strong>{formatMoney(line.quantity*line.unitPaise)}</strong>
            </div>)}
            <small>Discount {formatMoney(order.discountPaise)} · Extra costs {formatMoney(order.extraPaise)}</small>
            {(draft||accepted) && unavailable && <ErrorMessage>Restore the tracked products before changing this order.</ErrorMessage>}
            {draft && shortages.map(p=><ErrorMessage key={p.id}>{p.name} needs {demand.get(p.id)} units. Only {p.available} available.</ErrorMessage>)}
            {draft && order.validUntil<workspace.today && <ErrorMessage>Revise the expiry date before accepting this quote.</ErrorMessage>}
            <div className="wrap-row">
              {draft && <button className="button primary" disabled={unavailable||shortages.length>0||order.validUntil<workspace.today} onClick={()=>decide("quote_accept")}>Accept quote</button>}
              {accepted && <button className="button primary" disabled={unavailable} onClick={()=>{setDue(shiftDate(workspace.today,7));decide("quote_dispatch");}}>Dispatch order</button>}
              {draft && <button className="button secondary" disabled={unavailable} onClick={()=>{clear();setEditor(order);}}>Edit quote</button>}
              {order.status!=="cancelled" && <button className="button secondary" onClick={()=>{setPreview("quote");window.scrollTo(0,0);}}>Customer preview</button>}
              {(draft||accepted) && <button className="text-button" onClick={()=>decide("quote_cancel")}>{draft?"Cancel quote":"Cancel order"}</button>}
            </div>
          </section>
          <section className="panel simple-panel stack">
            <h2>Order timeline</h2>
            <p>Quoted · {timelineDate.format(new Date(order.createdAt))} · {formatMoney(order.totalPaise)}</p>
            {order.acceptedAt && <p>Accepted · {timelineDate.format(new Date(order.acceptedAt))}{demand.size>0 && accepted?" · Stock reserved":""}</p>}
            {order.status==="cancelled" && <p>Cancelled · {timelineDate.format(new Date(order.updatedAt))}</p>}
            {order.status==="dispatched" && !sale && <ErrorMessage>Sale reversed. This order remains in history and cannot be dispatched again.</ErrorMessage>}
            {sale && <>
              <p>Dispatched · {dateLabel(sale.date,true)} · {sale.reference} · {formatMoney(sale.amountPaise)}</p>
              {payments.map(payment=><div className="wrap-row" key={payment.id}>
                <p>Payment received · {dateLabel(payment.date,true)} · {formatMoney(payment.amountPaise)}</p>
                <button className="text-button" onClick={()=>{setPreview(payment.id);window.scrollTo(0,0);}}>View receipt</button>
              </div>)}
              <strong>{formatMoney(sale.amountPaise-sale.paidPaise)} outstanding{sale.dueDate && sale.paidPaise<sale.amountPaise?" · Due "+dateLabel(sale.dueDate,true):""}</strong>
              <div className="wrap-row"><button className="button primary" onClick={()=>open("vasooli",sale.reference)}>Open Vasooli <ArrowUpRight size={15}/></button>
                <button className="text-button" onClick={()=>open("ledger",sale.reference)}>View invoice</button>
                <button className="text-button" onClick={()=>{setPreview("dispatch");window.scrollTo(0,0);}}>Dispatch summary</button>
                {workspace.v3?.reports && <button className="text-button" onClick={()=>open("statements",sale.customerId)}>View statement</button>}
              </div>
            </>}
          </section>
          {decision && <Modal title={decisionLabels[decision]} onClose={()=>decide(null)}>
            <form className="stack form-stack" onSubmit={e=>{
              e.preventDefault();
              const record={id:order.id,revision:order.revision};
              void save(decision==="quote_dispatch" ? {...record,type:decision,dueDate:due||null} : {...record,type:decision});
            }}>
              <strong>{order.customerName} · {order.reference} · {formatMoney(order.totalPaise)}</strong>
              {decision==="quote_accept" && <p>Accept this version and reserve all tracked items. The sale is recorded when you dispatch.</p>}
              {decision==="quote_cancel" && <p>This ends the quote and releases any reserved stock. You cannot reopen it.</p>}
              {decision==="quote_dispatch" && <>
                <p>Dispatch all items and record one sale for {formatMoney(order.totalPaise)}. This updates receivables and tracked stock.</p>
                <label>Payment due<input type="date" min={workspace.today} disabled={busy} value={due} onChange={e=>setDue(e.target.value)}/></label>
              </>}
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <button className={"button "+(decision==="quote_cancel"?"danger-button":"primary")} disabled={busy}>{decisionLabels[decision]}</button>
            </form>
          </Modal>}
        </>}
      </div>}
  </>;
}
