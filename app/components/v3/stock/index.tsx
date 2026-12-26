"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Boxes, ChevronRight, CirclePlus, PackageCheck, Search, SlidersHorizontal } from "lucide-react";
import type { Product, StockCommand, StockMovement } from "@/lib/v3/stock";
import type { Workspace } from "@/lib/contracts";
import type { Mutate } from "../../data-pages";
import type { Page } from "../../dashboard";
import { api, Empty, errorMessage, ErrorMessage, Modal, SuccessMessage } from "../../ui";
import styles from "./stock.module.css";

type Props = {
  workspace: Workspace;
  initialText: string;
  mutate: Mutate;
  open: (page:Page,filter?:string)=>void;
};
const tabs = ["All products","Low stock","Reserved","Reorders"];
const isLow = (p:Product) => p.available <= p.threshold;
const number = (value:number) => value.toLocaleString("en-IN");
const change = (value:number) => (value>0 ? "+" : "") + number(value);
const stamp = new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"});
const movementLabels = { opening:"Opening stock", adjust:"Adjustment", reserve:"Reserved", release:"Released", dispatch:"Dispatched", return:"Returned", no_return:"Reversed without return" };

export function Stock({workspace,initialText,mutate,open}:Props) {
  const products = workspace.products ?? [];
  const suppliers = new Map(workspace.suppliers.map(s=>[s.id,s.name]));
  const [tab,setTab] = useState(0);
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState(initialText);
  const [notice,setNotice] = useState("");
  const current = products.find(p=>p.id===selected);
  const counts = [products.length,products.filter(isLow).length,products.filter(p=>p.reserved).length,products.filter(p=>p.reorderId).length];
  const shown = products.filter(p=>[true,isLow(p),p.reserved>0,!!p.reorderId][tab]
    && (p.name+" "+(suppliers.get(p.supplierId ?? "")??"")).toLowerCase().includes(query.trim().toLowerCase()));
  function select(id:string) {
    setNotice("");
    setSelected(id);
  }
  return <>
    <div className="page-head">
      <div><h1>Inventory</h1><p>Track physical stock, order reservations and supplier drafts.</p></div>
      <button className="button primary" onClick={()=>select("new")}><CirclePlus size={16}/> Add product</button>
    </div>
    {notice && <SuccessMessage>{notice}</SuccessMessage>}
    <div className={styles.cards}>
      {tabs.map((label,i)=><button key={label} aria-pressed={tab===i} onClick={()=>{setQuery("");setTab(i);}}>
        <span>{label}</span><strong>{number(counts[i])}</strong>
      </button>)}
    </div>
    <section className="panel data-panel">
      <div className="data-toolbar">
        <div className="panel-heading"><div><h2>{tabs[tab]}</h2><p>Available units exclude those held for accepted orders.</p></div></div>
        <label className="search-field"><Search size={15}/><input type="search" value={query} aria-label="Search inventory"
          placeholder="Product or supplier" onChange={e=>setQuery(e.target.value)}/></label>
      </div>
      {shown.map(p=><button key={p.id} className={styles.row} aria-label={"Open "+p.name} onClick={()=>select(p.id)}>
        <Boxes size={20} className={styles.icon}/>
        <span className={styles.identity}><b>{p.name}</b><small>{suppliers.get(p.supplierId??"")??"No preferred supplier"}</small></span>
        <span className={styles.status}>
          <span className={"pill "+(!p.available?"danger":isLow(p)?"amber":"green")}>{!p.available?"None available":isLow(p)?"Low stock":"In stock"}</span>
          {p.reorderId && <small>Draft ready</small>}
        </span>
        <span className={styles.level}><b>{number(p.onHand)}</b><small>On hand</small></span>
        <span className={styles.level}><b>{number(p.reserved)}</b><small>Reserved</small></span>
        <span className={styles.level}><b>{number(p.available)}</b><small>Available</small></span>
        <ChevronRight className={styles.arrow} size={16}/>
      </button>)}
      {!shown.length && <Empty>{products.length?"No matching products.":"Add your first product and enter its opening quantity. Only explicitly selected products affect stock."}</Empty>}
    </section>
    {(selected==="new" || current) && <Modal title={current?.name??"Add product"} onClose={()=>setSelected("")}>
      <ProductPanel key={selected} workspace={workspace} mutate={mutate} open={open} item={current}
        created={()=>{setSelected("");setQuery("");setTab(0);setNotice("Product saved.");}}/>
    </Modal>}
  </>;
}

function ProductPanel({workspace,mutate,open,item,created}:Omit<Props,"initialText"> & {item?:Product; created:()=>void}) {
  const [editing,setEditing] = useState(!item);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [adjustKey,setAdjustKey] = useState(0);
  const last = useRef<{payload:string;requestId:string}|null>(null);
  const draft = workspace.purchaseRequests.find(d=>d.id===item?.reorderId);
  const supplier = (id:string|null)=>workspace.suppliers.find(s=>s.id===id)?.name;
  async function submit(command:StockCommand, message:string) {
    if (busy) return;
    setError("");setNotice("");setBusy(true);
    const payload = JSON.stringify(command);
    if (last.current?.payload!==payload) last.current={payload,requestId:crypto.randomUUID()};
    try {
      await mutate({...command,requestId:last.current.requestId,confirmed:true});
      last.current=null;
      if (command.type==="stock_create") return created();
      if (command.type==="stock_adjust") setAdjustKey(k=>k+1);
      if (command.type==="stock_settings") setEditing(false);
      setNotice(message);
    } catch (e) {setError(errorMessage(e));}
    finally {setBusy(false);}
  }
  function settings(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = {threshold:Number(form.get("threshold")),reorderQuantity:Number(form.get("reorderQuantity")),supplierId:String(form.get("supplierId")||"")||null};
    if (!item) void submit({type:"stock_create",...fields,name:String(form.get("name")),opening:Number(form.get("opening"))},"");
    else void submit({type:"stock_settings",...fields,productId:item.id,revision:item.revision},"Reorder preferences saved.");
  }
  const messages = <>{error && <ErrorMessage>{error}</ErrorMessage>}{notice && <SuccessMessage>{notice}</SuccessMessage>}</>;
  if (editing || !item) return <form className="stack form-stack" onSubmit={settings}>
    {!item && <>
      <label>Product name<input name="name" autoFocus maxLength={200} required pattern=".*\S.*" placeholder="Gift hampers"/></label>
      <label>Opening quantity<input type="number" name="opening" required min="0" max="1000000" defaultValue="0"/></label>
    </>}
    <div className="field-grid">
      <label>Low stock threshold<input type="number" name="threshold" required min="0" max="1000000" defaultValue={item?.threshold??20}/></label>
      <label>Reorder quantity<input type="number" name="reorderQuantity" required min="1" max="1000000" defaultValue={item?.reorderQuantity??100}/></label>
    </div>
    <label>Preferred supplier<select name="supplierId" defaultValue={item?.supplierId??""}>
      <option value="">Choose later</option>{workspace.suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
    <small>When available stock reaches this threshold, you can prepare a supplier request. Nothing is sent automatically.</small>
    {item?.reorderId && <small>An existing draft keeps its original quantity and supplier.</small>}
    {messages}
    <div className="wrap-row">
      <button className="button primary" disabled={busy} type="submit">{item?"Save preferences":"Save product"}</button>
      {item && <button type="button" className="button secondary" disabled={busy} onClick={()=>{setEditing(false);setError("");}}>Back</button>}
    </div>
  </form>;
  const target = {productId:item.id,revision:item.revision};
  function edit() {setError("");setNotice("");setEditing(true);}
  return <div className="stack">
    <div className={styles.summary}>{[["On hand",item.onHand],["Reserved",item.reserved],["Available",item.available]].map(([label,value])=>
      <div key={label}><small>{label}</small><strong>{number(Number(value))}</strong></div>)}</div>
    {messages}
    <section className={"stack "+styles.reorder}>
      <div className="wrap-row">
        <h3>Replenishment</h3>
        <button type="button" className="text-button" onClick={edit} disabled={busy}><SlidersHorizontal size={14}/> Preferences</button>
      </div>
      <p>At {number(item.threshold)} available or fewer, draft a request for {number(item.reorderQuantity)} units{item.supplierId?" from "+supplier(item.supplierId):""}.</p>
      {draft ? <>
        <strong>Draft · {number(draft.quantity)} units from {supplier(draft.supplierId)}</strong>
        <div className="wrap-row">
          <button className="text-button" onClick={()=>open("suppliers")}>View supplier drafts <ArrowUpRight size={14}/></button>
          <button className="button secondary" disabled={busy} onClick={()=>void submit({type:"stock_archive",...target},"Draft archived. Stock quantities are unchanged.")}>Archive draft</button>
        </div>
      </> : isLow(item) && (item.supplierId ?
        <button className="button secondary" disabled={busy} onClick={()=>void submit({type:"stock_reorder",...target},"Reorder draft saved. Nothing was sent.")}><PackageCheck size={16}/> Prepare reorder</button> :
        <button className="text-button" disabled={busy} onClick={edit}>Choose supplier for reorder</button>)}
    </section>
    <form key={adjustKey} className="stack form-stack" onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      const delta=Number(form.get("quantity"))*(form.get("direction")==="remove"?-1:1);
      void submit({type:"stock_adjust",...target,delta,reason:String(form.get("reason"))},"Stock adjusted by "+change(delta)+" units.");
    }}>
      <h3>Adjust stock</h3>
      <div className="field-grid">
        <label>Movement<select name="direction"><option value="add">Add units</option><option value="remove">Remove units</option></select></label>
        <label>Quantity<input name="quantity" type="number" min="1" max="1000000" required/></label>
      </div>
      <label>Reason<input name="reason" placeholder="Delivery received or damaged stock" required maxLength={200} pattern=".*\S.*"/></label>
      <button type="submit" className="button primary" disabled={busy}>Confirm adjustment</button>
    </form>
    <MovementHistory key={item.revision} item={item}/>
  </div>;
}

function MovementHistory({item}:{item:Product}) {
  const [history,setHistory]=useState(item.movements);
  const [more,setMore]=useState(item.hasMore);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function earlier() {
    if (busy || !history.length) return;
    setBusy(true);setError("");
    try {
      const params=new URLSearchParams({product:item.id,before:history[history.length-1].id});
      const rows=await api<Pick<Product,"movements"|"hasMore">>("/api/v3/stock/history?"+params);
      setHistory(previous=>[...previous,...rows.movements]);setMore(rows.hasMore);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <section className="stack">
    <h3>Movement history</h3>
    {history.map(row=><MovementRow row={row} key={row.id}/>)}
    {error && <ErrorMessage>{error}</ErrorMessage>}
    {more && <button className="text-button" type="button" disabled={busy} onClick={()=>void earlier()}>Show earlier movements</button>}
  </section>;
}

function MovementRow({row}:{row:StockMovement}) {
  return <div className={styles.movement}>
    <span><b>{movementLabels[row.action]}</b> · {row.reason}<small>{stamp.format(new Date(row.createdAt))} IST</small></span>
    <span>{row.action==="no_return"?number(row.quantity)+" units":null}
      {row.delta!==0 || row.action==="opening" ? <b>{change(row.delta)} on hand</b>:null}
      {row.reservedDelta!==0 && <b>{change(row.reservedDelta)} reserved</b>}</span>
  </div>;
}
