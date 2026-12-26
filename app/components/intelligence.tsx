"use client";

import { useState } from "react";
import { ArrowUpRight, AudioLines, SlidersHorizontal } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { forecastSchema, formatMoney, type ForecastInputs, type Workspace } from "../../lib/contracts";
import { defaultForecast, forecast, type ForecastResult } from "../../lib/intelligence";
import { Insights, type Mutate } from "./data-pages";
import { MarginSimulator } from "./margin";
import type { Page } from "./dashboard";
import { dateLabel, ErrorMessage, errorMessage, SuccessMessage } from "./ui";
import styles from "./intelligence.module.css";

type Props = {workspace:Workspace;initialText:string;open:(page:Page,filter?:string)=>void;mutate:Mutate;onAsk:(text:string)=>void};
const labels = ["Conservative","Expected","Optimistic"];
const colors = ["#aa582b","#146648","#3666b0"];
const rupees = (amount:number|null) => amount===null ? "" : String(amount/100);
function paise(value:string) {
  return /^\d+(\.\d{1,2})?$/.test(value.trim()) ? Math.round(Number(value)*100) : NaN;
}

export function Intelligence({initialText,onAsk,...props}:Props) {
  const [tab,setTab] = useState(initialText || "forecast");
  return <>
    <div className="page-head"><div><h1>Business Intelligence</h1><p>Plan cash needs, price an order and review past performance.</p></div>
      <button className="button secondary" onClick={()=>onAsk("Give me my daily business briefing.")}><AudioLines size={16}/> Ask for a briefing</button>
    </div>
    <div className={styles.tabs}>{[["forecast","Cash forecast"],["margin","Margin simulator"],["history","Insights"]].map(([key,name])=>
      <button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{name}</button>)}</div>
    {tab==="forecast" && <CashForecast {...props} key={props.workspace.today} />}
    {tab==="margin" && <MarginSimulator onQuote={props.workspace.v3?.orders ? seed=>props.open("orders",JSON.stringify(seed)) : undefined}/>}
    {tab==="history" && <Insights workspace={props.workspace} open={props.open}/>}
  </>;
}

function CashForecast({workspace,open,mutate}:Pick<Props,"workspace"|"open"|"mutate">) {
  const initial = defaultForecast(workspace);
  const [opening,setOpening] = useState(rupees(initial.openingPaise));
  const [expense,setExpense] = useState(rupees(initial.expensePaise));
  const [spend,setSpend] = useState(rupees(initial.spendPaise));
  const [rates,setRates] = useState(initial.rates.map(String));
  const [horizon,setHorizon] = useState(initial.horizon);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [saved,setSaved] = useState(false);
  const parsed = forecastSchema.safeParse({asOf:workspace.today,horizon,
    openingPaise:opening.trim() ? paise(opening) : null,expensePaise:paise(expense),spendPaise:paise(spend),
    rates:rates.map(s=>/^\d+$/.test(s)?Number(s):NaN)});
  const inputs = parsed.data;
  const result = inputs && forecast(workspace,inputs);
  async function save() {
    if (!inputs || busy) return;
    setBusy(true);
    try {
      await mutate({type:"save_forecast",inputs,cashRevision:workspace.cashRevision});
      setSaved(true);
    } catch(e) { setError(errorMessage(e)); }
    finally {setBusy(false);}
  }
  function changeHorizon(next:ForecastInputs["horizon"]) {
    if (Number.isFinite(paise(expense))) setExpense(rupees(Math.round(paise(expense)*next/horizon)));
    setHorizon(next);
  }
  return <div className={styles.stack}>
    <form className="panel simple-panel form-stack" onChange={()=>{setSaved(false);setError("");}} onSubmit={e=>{e.preventDefault();void save();}}>
      <div className="panel-heading"><h2>Cash forecast</h2>
        <select className="compact-select" aria-label="Forecast period" disabled={busy} value={horizon} onChange={e=>changeHorizon(Number(e.target.value) as ForecastInputs["horizon"])}>
          {[7,14,30].map(n=><option key={n} value={n}>{n} days</option>)}
        </select>
      </div>
      <div className={styles.fields}>
        <label>Opening cash (₹)<input inputMode="decimal" disabled={busy} placeholder="Enter available cash" value={opening} onChange={e=>setOpening(e.target.value)}/></label>
        <label>Expenses over {horizon} days (₹)<input inputMode="decimal" disabled={busy} value={expense} onChange={e=>setExpense(e.target.value)}/></label>
        <label>Extra spend today (₹)<input inputMode="decimal" disabled={busy} value={spend} onChange={e=>setSpend(e.target.value)}/></label>
      </div>
      <p className={styles.hint}>Start with cash available now. The initial expense estimate uses the past 30 days, scaled to this period. Supplier bills are counted separately.</p>
      <details className={styles.rates}><summary><SlidersHorizontal size={14}/> Adjust collection rates</summary>
        <div className={styles.fields}>{labels.map((name,i)=><label key={name}>{name} (%)<input inputMode="numeric" disabled={busy} value={rates[i]} onChange={e=>setRates(rates.map((r,j)=>i===j?e.target.value:r))}/></label>)}</div>
      </details>
      {!inputs && <ErrorMessage>Enter non-negative rupee amounts up to ₹10 billion with at most two decimals. Rates must be whole percentages from 0 to 100 in ascending order.</ErrorMessage>}
      <div className={styles.save}><button type="submit" className="button primary" disabled={!inputs||busy}>Save assumptions</button>
        <small>Used by Ask Hisaab. Recheck cash after a ledger payment, expense or date change.</small></div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {saved && <SuccessMessage>Assumptions saved. Your ledger is unchanged.</SuccessMessage>}
    </form>
    {result && inputs && <Results data={result} inputs={inputs} open={open}/>}
  </div>;
}

function Results({data,inputs,open}:{data:ForecastResult;inputs:ForecastInputs;open:Props["open"]}) {
  const {scenarios,items,eligiblePaise,supplierPaise,end}=data;
  const expected=scenarios[1];
  const points=expected.days.map((day,index)=>({date:day.date,...Object.fromEntries(scenarios.map((s,i)=>[labels[i],s.days[index].balance]))}));
  const [source,setSource]=useState("in");
  const included = items.filter(item=>source==="excluded" ? !item.scheduled : item.scheduled && item.customer===(source==="in"));
  return <>
    <div className={styles.cards}>
      {scenarios.map((s,i)=><section className={styles.card} key={labels[i]} style={{borderTopColor:colors[i]}}>
        <h3>{labels[i]} · {s.rate}%</h3>
        <strong>{s.closingPaise===null?"—":formatMoney(s.closingPaise)}</strong>
        <p>{formatMoney(s.collectedPaise)} collected</p>
        {s.firstShortfall && <small>First shortfall on {dateLabel(s.firstShortfall)}</small>}
      </section>)}
    </div>
    <section className="panel simple-panel">
      <div className="panel-heading"><h2>Projected closing cash</h2><small>{dateLabel(inputs.asOf)} – {dateLabel(end)}</small></div>
      {expected.closingPaise===null ? <p>Enter opening cash to see daily balances and shortfalls. Zero is a valid starting amount.</p> : <>
        <p className={styles.summary}>{expected.firstShortfall ? "Expected cash dips below zero on "+dateLabel(expected.firstShortfall)+"." : "Expected daily closing cash stays at or above zero."} Lowest balance including opening cash is {formatMoney(expected.minimumPaise!)}.</p>
        <div className="wrap-row">{labels.map((name,i)=><small key={name} style={{color:colors[i],fontWeight:650}}>● {name}</small>)}</div>
        <div className="chart-area" aria-label="Projected daily closing cash"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={points} margin={{top:14,right:15,bottom:6,left:0}}>
            <CartesianGrid vertical={false} stroke="#e1e9df" strokeDasharray="4 4"/>
            <XAxis dataKey="date" tickFormatter={v=>dateLabel(String(v))} tickLine={false} axisLine={false} minTickGap={22}/>
            <YAxis width={65} tickLine={false} axisLine={false} tickFormatter={v=>new Intl.NumberFormat("en-IN",{notation:"compact",maximumFractionDigits:1}).format(Number(v)/100)}/>
            <ReferenceLine y={0} stroke="#a6afa6"/>
            <Tooltip labelFormatter={v=>dateLabel(String(v))} formatter={(v,n)=>[formatMoney(Number(v)),String(n)]}/>
            {labels.map((name,i)=><Line key={name} dataKey={name} stroke={colors[i]} strokeWidth={i===1?3:2} strokeDasharray={i===1?undefined:"5 4"} isAnimationActive={false} dot={false}/>)}
          </LineChart>
        </ResponsiveContainer></div>
      </>}
      <p className={styles.hint}>Estimates use end-of-day balances. Promises replace invoice dates. Overdue collections fall on the last day, and undated collections are excluded. Overdue and undated supplier bills fall today. Expenses are spread evenly. Actual payments may differ.</p>
      <details><summary>Daily breakdown · Expected</summary>
        <div className="table-scroll"><table><thead><tr><th>Day</th><th>In</th><th>Out</th><th>Closing cash</th></tr></thead><tbody>
          {expected.days.map(d=><tr key={d.date}><td>{dateLabel(d.date)}</td><td>{formatMoney(d.incoming)}</td><td>{formatMoney(d.outgoing)}</td><td>{d.balance===null?"—":formatMoney(d.balance)}</td></tr>)}
        </tbody></table></div>
      </details>
    </section>
    <section className="panel simple-panel">
      <div className="panel-heading"><h2>Forecast sources</h2></div>
      <div className="segmented">{[["in","Receivables · "+formatMoney(eligiblePaise)],["out","Supplier bills · "+formatMoney(supplierPaise)],["excluded","Outside forecast"]].map(([key,name])=>
        <button key={key} className={key===source?"active":""} onClick={()=>setSource(key)} aria-pressed={key===source}>{name}</button>)}</div>
      <p className={styles.hint}>Full outstanding amounts before applying collection rates.</p>
      {included.length===0 && <p>No entries in this group.</p>}
      {included.map(item=><button key={item.reason+item.reference} className={styles.row} onClick={()=>item.customer?open("vasooli",item.reference):open("ledger","purchases")}>
        <span>{item.name}<small>{item.reference} · {item.reason} · {item.date?dateLabel(item.date,true):"Undated"}</small></span>
        <span>{formatMoney(item.amount)}<small>{item.scheduled?"Counted "+dateLabel(item.scheduled):"Excluded"}</small></span><ArrowUpRight size={16}/>
      </button>)}
    </section>
  </>;
}
