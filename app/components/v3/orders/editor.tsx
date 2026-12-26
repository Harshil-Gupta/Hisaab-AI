import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { formatMoney, type Workspace } from "@/lib/contracts";
import { orderCommand, quoteTotals, type OrderCommand, type OrderLine, type OrderSeed } from "@/lib/v3/orders";
import { ErrorMessage, errorMessage, shiftDate } from "../../ui";
import styles from "./orders.module.css";

function lineInput(line:Partial<OrderLine>={},index=0) {
  return {
    id:line.id ?? "item-"+index,
    productId:line.productId ?? "",
    description:line.description ?? "",
    quantity:String(line.quantity ?? 1),
    price:line.unitPaise===undefined ? "" : String(line.unitPaise/100),
    cost:String((line.unitCostPaise ?? 0)/100),
  };
}
type LineInput = ReturnType<typeof lineInput>;
function hundredths(input:string) {
  return /^\d{1,11}(?:\.\d{1,2})?$/.test(input.trim()) ? Math.round(Number(input)*100) : NaN;
}

function calculate(lines:LineInput[],extra:string,discount:string) {
  const terms = {
    lines:lines.map(({id,productId,description,quantity,price,cost})=>({
      id,productId:productId || null,description,quantity:/^\d{1,7}$/.test(quantity.trim()) ? Number(quantity) : NaN,
      unitPaise:hundredths(price),unitCostPaise:hundredths(cost || "0"),
    })),
    discountBps:hundredths(discount || "0"),extraPaise:hundredths(extra || "0"),
  };
  if (terms.lines.some(l=>!Number.isInteger(l.quantity)||l.quantity<1)) return {error:"Use whole quantities of at least one."};
  if (terms.lines.some(l=>!Number.isFinite(l.unitPaise)||!Number.isFinite(l.unitCostPaise))||!Number.isFinite(terms.extraPaise)) {
    return {error:"Use non-negative prices and costs with up to two decimal places."};
  }
  if (!(terms.discountBps>=0 && terms.discountBps<10000)) return {error:"Discount must be between 0% and 99.99%."};
  try { return {terms,totals:quoteTotals(terms)}; }
  catch(e) { return {error:errorMessage(e)}; }
}

export function Estimate({totals}: {totals:ReturnType<typeof quoteTotals>}) {
  return <div className={styles.estimate}>
    <div><small>Order total</small><strong>{formatMoney(totals.totalPaise)}</strong></div>
    <div><small>Estimated cost</small><strong>{formatMoney(totals.costPaise)}</strong></div>
    <div><small>Estimated profit</small><strong>{formatMoney(totals.profitPaise)}</strong></div>
    <div><small>Estimated margin</small><strong>{totals.margin}</strong></div>
  </div>;
}

export function Editor({seed,workspace,busy,error,save,back}:{
  seed:OrderSeed;workspace:Workspace;busy:boolean;error:string;save:(cmd:OrderCommand)=>void;back:()=>void;
}) {
  const [customerId,setCustomer]=useState(seed.customerId ?? "");
  const [expiry,setExpiry]=useState(seed.validUntil ?? shiftDate(workspace.today,14));
  const [lines,setLines]=useState(()=>seed.lines?.length ? seed.lines.map(lineInput):[lineInput()]);
  const [extra,setExtra]=useState(String((seed.extraPaise ?? 0)/100));
  const [discount,setDiscount]=useState(String((seed.discountBps ?? 0)/100));
  const [issue,setIssue]=useState("");
  const draftId=useRef(seed.id);
  const products=workspace.products ?? [];
  const preview=calculate(lines,extra,discount);
  const unavailable=lines.some(l=>l.productId && !products.some(p=>p.id===l.productId));
  function changeLine(id:string,fields:Partial<LineInput>) {
    setLines(lines.map(line=>line.id===id ? {...line,...fields}:line));
  }
  function submit() {
    if (busy) return;
    if (unavailable) return setIssue("A tracked product is unavailable. Restore stock access before saving.");
    if (!preview.terms) return setIssue(preview.error);
    draftId.current ??= crypto.randomUUID();
    const result=orderCommand.safeParse({type:"quote_save",id:draftId.current,revision:seed.revision ?? 0,
      customerId,validUntil:expiry,...preview.terms});
    if (!result.success) return setIssue("Check the customer, expiry, item descriptions, prices and quantities.");
    setIssue("");
    save(result.data);
  }
  return <form className="stack form-stack" onSubmit={e=>{e.preventDefault();submit();}} onChange={()=>setIssue("")}>
    <div className="panel simple-panel">
      <div className="panel-heading"><h2>{seed.id ? "Revise quote":"New quote"}</h2>
        <button type="button" disabled={busy} className="text-button" onClick={back}>Discard changes</button></div>
      <div className="field-grid">
        <label>Customer<select value={customerId} required disabled={busy} onChange={e=>setCustomer(e.target.value)}>
          <option value="">Choose customer</option>
          {workspace.customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
        <label>Valid until<input type="date" required disabled={busy} min={workspace.today} value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
      </div>
      {!workspace.customers.length && <small>Create a customer in Customers to start a quote.</small>}
    </div>
    <div className="panel simple-panel">
      <div className="panel-heading"><h2>Items</h2><small>Unit costs stay private.</small></div>
      {lines.map((line,index)=>{
        const product=products.find(p=>p.id===line.productId);
        const position=index+1;
        return <div key={line.id} className={styles.item}>
          <div className={styles.pair}>
            {(workspace.v3?.stock || line.productId) && <label>Product {position}
              <select value={line.productId} disabled={busy||(!product && !!line.productId)} onChange={e=>{
                const next=products.find(p=>p.id===e.target.value);
                changeLine(line.id,{productId:e.target.value,description:line.description.trim() && product?.name!==line.description ? line.description : next?.name ?? line.description});
              }}>
                <option value="">Untracked / service</option>
                {!product && line.productId && <option value={line.productId}>Unavailable product</option>}
                {products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>}
            <label>Description {position}<input required disabled={busy} maxLength={200} placeholder="Item or service" value={line.description}
              onChange={e=>changeLine(line.id,{description:e.target.value})}/></label>
          </div>
          <div className={styles.amounts}>
            <label>Quantity {position}<input required inputMode="numeric" disabled={busy} value={line.quantity} onChange={e=>changeLine(line.id,{quantity:e.target.value})}/></label>
            <label>Unit price {position} (₹)<input required inputMode="decimal" disabled={busy} value={line.price} onChange={e=>changeLine(line.id,{price:e.target.value})}/></label>
            <label>Unit cost {position} (₹)<input inputMode="decimal" disabled={busy} value={line.cost} onChange={e=>changeLine(line.id,{cost:e.target.value})}/></label>
            <button className="icon-button" type="button" aria-label={"Remove item "+position} disabled={busy||lines.length===1}
              onClick={()=>setLines(lines.filter(l=>l.id!==line.id))}><Trash2 size={16}/></button>
          </div>
          {product && <small>{product.available} available · Stock is reserved when you accept the quote.</small>}
        </div>;
      })}
      <button type="button" className="button secondary" disabled={busy||lines.length>=50}
        onClick={()=>setLines([...lines,lineInput({id:crypto.randomUUID()})])}><Plus size={15}/> Add item</button>
    </div>
    <div className="panel simple-panel stack">
      <div className="field-grid">
        <label>Extra costs (₹)<input inputMode="decimal" disabled={busy} value={extra} onChange={e=>setExtra(e.target.value)}/></label>
        <label>Discount (%)<input inputMode="decimal" disabled={busy} value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
      </div>
      <small>Extra costs apply once to the whole order. Enter zero for costs you want to leave out of the estimate.</small>
      {preview.totals ? <Estimate totals={preview.totals}/> : <small>{preview.error}</small>}
      {unavailable && <ErrorMessage>A tracked product is unavailable. Check stock access.</ErrorMessage>}
      {(issue || error) && <ErrorMessage>{issue || error}</ErrorMessage>}
      <div className="wrap-row"><button type="submit" className="button primary" disabled={busy||unavailable||!workspace.customers.length}>Save quote</button>
        <small>Saving a quote leaves the ledger unchanged.</small></div>
    </div>
  </form>;
}
