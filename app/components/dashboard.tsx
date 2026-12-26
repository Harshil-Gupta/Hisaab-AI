"use client";

import { ArrowDownLeft, ArrowDownRight, ArrowRight, ArrowUp, ArrowUpRight, AudioLines, CalendarClock, CalendarDays, Clock3, IndianRupee, Mic, Paperclip, ReceiptText, Wallet } from "lucide-react";
import { TodayReview } from "./v3/reports";
import { useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { demoCommand, formatMoney, type Workspace } from "../../lib/contracts";
import { dateLabel, Empty, initials, shiftDate } from "./ui";

export type Page = "orders" | "stock" | "reconciliation" | "statements" | "overview" | "vasooli" | "autopilot" | "assistant" | "ledger" | "customers" | "suppliers" | "documents" | "tasks" | "insights" | "settings";

export function CashChart({ workspace }: { workspace: Workspace }) {
  const gradientId = useId().replaceAll(":", "");
  const [period, setPeriod] = useState(30);
  const points = useMemo(() => workspace.series.filter(({ date }) => date >= shiftDate(workspace.today, 1 - period)), [workspace.series, workspace.today, period]);
  return <section className="panel cash-panel">
    <div className="panel-heading"><div><h2>Cash flow</h2><p>Collections and outgoing payments</p></div><label className="sr-only" htmlFor={`period-${gradientId}`}>Cash flow time range</label><select className="compact-select" id={`period-${gradientId}`} value={period} onChange={(event) => setPeriod(Number(event.target.value))}><option value={30}>Last 30 days</option><option value={7}>Last 7 days</option><option value={90}>Last 90 days</option></select></div>
    <div className="chart-legend"><span><i className="inflow" /> Cash in</span><span><i className="outflow" /> Cash out</span></div>
    {points.length === 0 ? <Empty>No cash activity in this period.</Empty> : <div className="chart-area" aria-label="Cash flow chart"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <AreaChart data={points} margin={{ top: 8, right: 6, bottom: 0, left: -8 }}>
        <defs><linearGradient id={`cash-${gradientId}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#2e865e" stopOpacity={0.29} /><stop offset="100%" stopColor="#2e865e" stopOpacity={0.025} /></linearGradient></defs>
        <CartesianGrid stroke="#eaece4" strokeDasharray="3 4" vertical={false} />
        <XAxis dataKey="date" tickFormatter={(value: string) => dateLabel(value)} tickLine={false} axisLine={false} tickMargin={10} minTickGap={33} />
        <YAxis tickFormatter={(value: number) => value === 0 ? "₹0" : `₹${Math.round(value / 100_000)}k`} width={50} tickLine={false} axisLine={false} />
        <Tooltip labelFormatter={(value) => dateLabel(String(value))} formatter={(value, name) => [formatMoney(Number(value)), String(name)]} />
        <Area dataKey="paidPaise" name="Cash out" type="monotone" fill="transparent" stroke="#9b9e80" strokeWidth={2} strokeDasharray="5 4" isAnimationActive={false} />
        <Area dataKey="receivedPaise" name="Cash in" type="monotone" fill={`url(#cash-${gradientId})`} stroke="#2e865e" strokeWidth={2} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer></div>}
  </section>;
}

function MetricCard({ label, value, detail, symbol, tone, onClick }: { label: string; value: number; detail: string; symbol: ReactNode; tone: string; onClick: () => void }) {
  return <button className="metric-card" onClick={onClick} type="button"><span className={`metric-icon ${tone}`}>{symbol}</span><ArrowUpRight size={16} className="metric-link" /><span className="metric-label">{label}</span><strong>{formatMoney(value)}</strong><span className="metric-detail">{detail}</span></button>;
}

export function Dashboard({ workspace, open, onAsk }: {
  workspace: Workspace; open: (page: Page, filter?: string) => void; onAsk: (text?: string, mic?: boolean) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const due = [...workspace.sales].filter((sale) => sale.amountPaise > sale.paidPaise && sale.dueDate && sale.dueDate < workspace.today).sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  const todayTasks = workspace.tasks.filter((task) => task.status === "open" && task.date <= workspace.today).sort((a, b) => a.date.localeCompare(b.date));
  const collections = workspace.customers.filter(({ outstandingPaise }) => outstandingPaise > 0).sort((a, b) => b.outstandingPaise - a.outstandingPaise).slice(0, 4);
  const { totals } = workspace;
  const firstName = workspace.profile.owner.trim().split(/\s+/)[0];

  function send(event: FormEvent) {
    event.preventDefault();
    if (prompt.trim()) onAsk(prompt.trim());
  }

  return <>
    <div className="page-head overview-heading"><div><h1>{firstName ? `Welcome back, ${firstName}` : "Business overview"}</h1><p>Here’s what’s happening across your business.</p></div><span className="date-chip"><CalendarDays size={16} /> {dateLabel(workspace.today, true)}</span></div>
    <section className="ask-hero" aria-label="Ask Hisaab">
      <div className="ask-hero-content">
        <div className="hero-title"><span className="wave-mark"><AudioLines size={24} strokeWidth={1.9} /></span><div><h2>Ask Hisaab</h2><p>Run your business by speaking to it.</p></div></div>
        <form className="hero-input" onSubmit={send}>
          <button type="button" aria-label="Attach a document" title="Attach a document" className="icon-button" onClick={() => open("documents")}><Paperclip size={19} /></button>
          <input value={prompt} onChange={(event) => setPrompt(event.target.value)} aria-label="Ask a question or give an instruction" placeholder="Record a sale, check a balance, or set a reminder…" maxLength={2000} />
          <button type="button" aria-label="Speak to Hisaab" title="Speak to Hisaab" className="icon-button mic-button" onClick={() => onAsk(undefined, true)}><Mic size={19} /></button>
          <button type="submit" className="icon-button send-button" aria-label="Continue to assistant" disabled={!prompt.trim()}><ArrowUp size={21} /></button>
        </form>
        <div className="hero-prompts"><span>Try</span><button type="button" onClick={() => onAsk(demoCommand)}>Record a sale and advance <ArrowUpRight size={12} /></button><button type="button" onClick={() => onAsk("Show all overdue invoices.")}>Find overdue invoices <ArrowUpRight size={12} /></button></div>
      </div>
      <div className="hero-graphic" aria-hidden="true"><div className="hero-rings" /><div className="hero-bars">{[15, 27, 45, 74, 100, 65, 38, 23, 13].map((height, index) => <i key={index} style={{ height }} />)}</div></div>
    </section>
    {workspace.v3?.reports && <TodayReview workspace={workspace} open={open} initialText="" />}
    <div className="section-heading"><h2>Financial overview</h2><button className="text-button" onClick={() => open("insights","history")} type="button">View insights <ArrowRight size={15} /> </button></div>
    <div className="metric-grid">
      <MetricCard label="Sales booked" value={totals.salesPaise} detail={`${workspace.sales.length} recorded sales`} tone="green" symbol={<ReceiptText size={18} />} onClick={() => open("ledger", "sales")} />
      <MetricCard label="Payments received" value={totals.receivedPaise} detail={`${workspace.payments.length} customer payments`} tone="teal" symbol={<ArrowDownLeft size={19} />} onClick={() => open("ledger", "payments")} />
      <MetricCard label="Outstanding receivables" value={totals.receivablesPaise} detail={`${formatMoney(totals.overduePaise)} overdue`} tone="amber" symbol={<Clock3 size={18} />} onClick={() => open("vasooli")} />
      <MetricCard label="Expenses incurred" value={totals.expensesPaise} detail={`${workspace.expenses.length} recorded expenses`} tone="stone" symbol={<Wallet size={18} />} onClick={() => open("ledger", "expenses")} />
    </div>
    <div className="dashboard-grid">
      <CashChart workspace={workspace} />
      <section className="panel collections-panel"><div className="panel-heading"><div><h2>Pending collections</h2><p>{due.length} overdue {due.length === 1 ? "invoice" : "invoices"}</p></div><button type="button" className="icon-button" aria-label="View customer balances" onClick={() => open("customers")}><ArrowUpRight size={18} /></button></div>
        {collections.length ? <div className="collection-list">{collections.map((customer, index) => <button className="collection-row" type="button" key={customer.id} onClick={() => open("vasooli", customer.id)}><span className={`avatar avatar-${index % 4}`}>{initials(customer.name)}</span><span className="collection-name">{customer.name}</span><strong>{formatMoney(customer.outstandingPaise)}</strong></button>)}</div> : <Empty>No payment balances yet.</Empty>}
        <button className="text-button collection-footer" onClick={() => open("vasooli", "overdue")} type="button">Review overdue invoices <ArrowRight size={15} /></button>
      </section>
      <section className="panel activity-panel"><div className="panel-heading"><div><h2>Recent sales</h2><p>Latest bookings from the ledger</p></div><button className="text-button" onClick={() => open("ledger", "sales")} type="button">View ledger <ArrowRight size={15} /></button></div>
        {workspace.sales.length ? <div className="collection-list">{[...workspace.sales].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4).map((sale) => <button className="collection-row" onClick={() => open("ledger", sale.reference)} key={sale.id} type="button"><span className="avatar avatar-0"><IndianRupee size={17} /></span><span className="collection-name">{workspace.customers.find(({ id }) => id === sale.customerId)?.name ?? sale.reference}<small>{sale.reference} · {dateLabel(sale.date)}</small></span><strong>{formatMoney(sale.amountPaise)}</strong></button>)}</div> : <Empty>No sales have been recorded.</Empty>}
      </section>
      <section className="panel activity-panel"><div className="panel-heading"><div><h2>Due today</h2><p>{todayTasks.length} open {todayTasks.length === 1 ? "task" : "tasks"}</p></div><button className="icon-button" aria-label="View all tasks" type="button" onClick={() => open("tasks")}><ArrowUpRight size={18} /></button></div>
        {todayTasks.length ? <div className="collection-list">{todayTasks.slice(0, 4).map((task) => <button className="collection-row" onClick={() => open("tasks", task.id)} key={task.id} type="button"><span className="avatar avatar-2"><CalendarClock size={17} /></span><span className="collection-name">{task.title}<small>{task.date < workspace.today ? "Overdue" : "Today"}</small></span><ArrowDownRight size={14} /></button>)}</div> : <Empty>You’re caught up for today.</Empty>}
      </section>
    </div>
  </>;
}
