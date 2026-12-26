"use client";

import { ArrowRight, ArrowUpRight, CalendarClock, Check, CirclePlus, Clock3, Pencil, Search, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { formatMoney, type Customer, type Language, type Profile, type Supplier, type Task, type Workspace } from "../../lib/contracts";
import { CashChart, type Page } from "./dashboard";
import { FinanceForm, type FinanceAction } from "./finance-actions";
import { dateLabel, Empty, ErrorMessage, errorMessage, initials, languageOptions, Modal, shiftDate, SuccessMessage } from "./ui";

export type Mutate = (body: Record<string, unknown>) => Promise<Workspace>;
const ledgerTabs = ["sales", "payments", "expenses", "overdue", "purchases"] as const;
type LedgerTab = typeof ledgerTabs[number];

function PageHead({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-head"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>;
}

function DataTable({ columns, rows, empty }: { columns: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return <div className="table-scroll"><table><thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead><tbody>
    {rows.map(({ id, cells }) => <tr key={id}>{cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}
  </tbody></table></div>;
}

function SearchField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <label className="search-field"><Search size={17} /><input type="search" value={value} onChange={(event) => onChange(event.target.value)} aria-label={label} placeholder={label} /></label>;
}

export function Ledger({ workspace, filter, mutate, onAsk, open }: { open:(page:Page,filter?:string)=>void; workspace: Workspace; filter: string; mutate: Mutate; onAsk: (text: string) => void }) {
  const [tab, setTab] = useState<LedgerTab>(ledgerTabs.includes(filter as LedgerTab) ? filter as LedgerTab : "sales");
  const [search, setSearch] = useState(ledgerTabs.includes(filter as LedgerTab) ? "" : filter);
  const [date, setDate] = useState("all");
  const [finance, setFinance] = useState<FinanceAction | null>(null);
  const { customers, sales, payments, expenses, purchases, suppliers } = workspace;
  const customerName = (id: string) => customers.find((customer) => customer.id === id)?.name ?? "Customer";
  const match = (day: string, ...words: (string | undefined)[]) => (date === "all" || day.startsWith(workspace.today.slice(0, 7))) && words.join(" ").toLocaleLowerCase().includes(search.toLocaleLowerCase().trim());
  const options = { sales: "Record a sale", overdue: "Remind me to follow up on ", payments: "Record a payment", expenses: "Record an expense", purchases: "Record purchase" };
  const orderBySale = new Map(workspace.orders?.filter(o=>o.saleId).map(o=>[o.saleId,o]));
  const bankByReceipt = new Map(workspace.bankRows?.filter(r=>r.paymentId).map(r=>[r.paymentId,r]));
  const salesList = [...sales].filter((sale) => match(sale.date, sale.reference, sale.item, customerName(sale.customerId)) && (tab !== "overdue" || sale.amountPaise > sale.paidPaise && sale.dueDate && sale.dueDate < workspace.today)).sort((a, b) => b.date.localeCompare(a.date));
  return <>
    <PageHead title="Transactions" subtitle="Track booked sales, collections, expenses, and supplier purchases." action={<button type="button" className="button primary" onClick={() => tab === "purchases" ? setFinance({ kind: "purchase" }) : onAsk(options[tab])}><CirclePlus size={17} /> {options[tab].trim()}</button>} />
    {(workspace.v3?.orders || workspace.v3?.reconciliation || workspace.v3?.reports) && <div className="v3-actions">
      {workspace.v3.orders && <button className="text-button" onClick={()=>open("orders")}>Quotes & orders <ArrowRight size={14}/></button>}
      {workspace.v3.reconciliation && <button className="text-button" onClick={()=>open("reconciliation")}>Reconcile bank credits <ArrowRight size={14}/></button>}
      {workspace.v3.reports && <button className="text-button" onClick={()=>open("statements")}>Customer statements <ArrowRight size={14}/></button>}
    </div>}
    <section className="panel data-panel"><div className="data-toolbar"><div className="segmented" aria-label="Transaction types">{ledgerTabs.map((value) => <button type="button" key={value} className={tab === value ? "active" : ""} aria-pressed={tab === value} onClick={() => { setTab(value); setSearch(""); }}>{value}</button>)}</div><div className="filter-row"><SearchField value={search} onChange={setSearch} label="Search transactions" /><select className="compact-select" aria-label="Filter by transaction date" value={date} onChange={(event) => setDate(event.target.value)}><option value="all">All dates</option><option value="month">This month</option></select></div></div>
      {(tab === "sales" || tab === "overdue") && <DataTable columns={["Invoice", "Customer", "Item", "Date", "Sale", "Outstanding", "Status", "Actions"]} empty="No sales match this view." rows={salesList.map((sale) => {
        const order = orderBySale.get(sale.id);
        const pending = sale.amountPaise - sale.paidPaise;
        const overdue = pending > 0 && sale.dueDate && sale.dueDate < workspace.today;
        return { id: sale.id, cells: [<div key="reference"><strong>{sale.reference}</strong>{order && <div><button className="text-button" onClick={()=>open("orders",order.id)}>{order.reference}</button></div>}</div>, customerName(sale.customerId), `${sale.quantity} × ${sale.item}`, dateLabel(sale.date), formatMoney(sale.amountPaise), <strong key="total">{formatMoney(pending)}</strong>, <span key="status" className={`pill ${overdue ? "danger" : pending === 0 ? "green" : "amber"}`}>{overdue ? "Overdue" : pending === 0 ? "Paid" : sale.paidPaise ? "Part paid" : "Open"}</span>, <div className="row-links" key="actions">{pending > 0 && <button type="button" className="text-button" onClick={() => onAsk(`Record a payment for ${sale.reference}`)}>Record payment</button>}{sale.paidPaise === 0 && <button type="button" className="text-button" onClick={() => setFinance({ kind: "adjust", recordType: "sale", id: sale.id, label: sale.reference, value: sale.amountPaise })}>Reverse</button>}</div>] };
      })} />}
      {tab === "payments" && <DataTable columns={["Invoice", "Customer", "Received on", "Payment", "Actions"]} empty="No payment records match." rows={[...payments].sort((a, b) => b.date.localeCompare(a.date)).flatMap((payment) => {
        const sale = sales.find(({ id }) => id === payment.saleId);
        if (!match(payment.date, sale?.reference, sale ? customerName(sale.customerId) : undefined, bankByReceipt.get(payment.id)?.reference)) return [];
        const bank = bankByReceipt.get(payment.id);
        return [{ id: payment.id, cells: [<div key="invoice">{sale?.reference ?? "—"}{bank && <div><button className="text-button" onClick={()=>open("reconciliation",bank.id)}>Matched · {bank.reference || bank.account}</button></div>}</div>, sale ? customerName(sale.customerId) : "—", dateLabel(payment.date), <strong key="amount">{formatMoney(payment.amountPaise)}</strong>, <button key="reverse" type="button" className="text-button" onClick={() => setFinance({ kind: "adjust", recordType: "payment", id: payment.id, label: `payment on ${sale?.reference ?? dateLabel(payment.date)}`, value: payment.amountPaise })}>Reverse</button>] }];
      })} />}
      {tab === "expenses" && <DataTable columns={["Expense", "Category", "Date", "Amount", "Actions"]} empty="No expenses match." rows={[...expenses].filter((entry) => match(entry.date, entry.description, entry.category)).sort((a, b) => b.date.localeCompare(a.date)).map((entry) => ({ id: entry.id, cells: [entry.description, entry.category, dateLabel(entry.date), <strong key="amount">{formatMoney(entry.amountPaise)}</strong>, <button key="reverse" type="button" className="text-button" onClick={() => setFinance({ kind: "adjust", recordType: "expense", id: entry.id, label: entry.description, value: entry.amountPaise })}>Reverse</button>] }))} />}
      {tab === "purchases" && <DataTable columns={["Reference", "Supplier", "Item", "Date", "Due", "Total", "Payable", "Actions"]} empty="No supplier purchases match." rows={purchases.flatMap((purchase) => {
        const supplier = suppliers.find(({ id }) => id === purchase.supplierId)?.name;
        if (!match(purchase.date, purchase.reference, purchase.item, supplier)) return [];
        return [{ id: purchase.id, cells: [purchase.reference, supplier ?? "—", `${purchase.quantity} × ${purchase.item}`, dateLabel(purchase.date), purchase.dueDate ? dateLabel(purchase.dueDate) : "—", formatMoney(purchase.totalPaise), <strong key="amount">{formatMoney(purchase.totalPaise - purchase.paidPaise)}</strong>, purchase.paidPaise < purchase.totalPaise ? <button type="button" className="text-button" key="record" onClick={() => setFinance({ kind: "supplier_payment", purchase })}>Record payment</button> : "—"] }];
      })} />}
    </section>
    {tab === "purchases" && <section className="panel data-panel separated"><div className="panel-heading"><h2>Supplier payments</h2></div><DataTable columns={["Purchase", "Supplier", "Date", "Amount"]} empty="No supplier payments match." rows={(workspace.supplierPayments ?? []).flatMap((payment) => {
      const purchase = purchases.find(({ id }) => id === payment.purchaseId);
      const supplier = suppliers.find(({ id }) => id === purchase?.supplierId)?.name;
      return match(payment.date, purchase?.reference, purchase?.item, supplier) ? [{ id: payment.id, cells: [purchase?.reference ?? "—", supplier ?? "—", dateLabel(payment.date), formatMoney(payment.amountPaise)] }] : [];
    })} /></section>}
    {finance && <FinanceForm action={finance} workspace={workspace} mutate={mutate} onClose={() => setFinance(null)} />}
  </>;
}

type Contact = Customer | Supplier;

export function Contacts({ workspace, kind, filter, mutate, onAsk, onCollect, open }: { open?:(page:Page,filter?:string)=>void; workspace: Workspace; onCollect?: (customerId: string) => void; kind: "customer" | "supplier"; filter: string; mutate: Mutate; onAsk: (text: string) => void }) {
  const customers = kind === "customer";
  const label = customers ? "Customers" : "Suppliers";
  const contacts = customers ? workspace.customers : workspace.suppliers;
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string>(filter);
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [finance, setFinance] = useState<FinanceAction | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = contacts.find(({ id }) => id === selected);
  const shown = contacts.filter(({ name, email, phone }) => `${name} ${email} ${phone}`.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      await mutate({ type: kind, ...(customers ? {preferredLanguage: form.get("preferredLanguage") || null} : {}), id: editing && editing !== "new" ? editing.id : undefined, name: form.get("name"), email: form.get("email"), phone: form.get("phone") });
      setEditing(null);
    } catch (reason) { setError(errorMessage(reason)); } finally { setBusy(false); }
  }

  return <>
    <PageHead title={label} subtitle={customers ? "Review customer balances and payment histories." : "Track supplier purchases, payables, and draft requests."} action={<button className="button primary" type="button" onClick={() => { setError(""); setEditing("new"); }}><CirclePlus size={17} /> Add {kind}</button>} />
    <section className="panel data-panel"><div className="data-toolbar"><h2>{label} <span className="count">{contacts.length}</span></h2><SearchField value={search} onChange={setSearch} label={`Search ${label.toLowerCase()}`} /></div>
      <DataTable columns={["Name", "Email", "Phone", customers ? "Outstanding" : "Payable", "Profile"]} empty={`No ${label.toLowerCase()} match.`} rows={shown.map((contact, index) => ({ id: contact.id, cells: [<button type="button" className="contact-name" key="name" onClick={() => setSelected(contact.id)}><span className={`avatar avatar-${index % 4}`}>{initials(contact.name)}</span><strong>{contact.name}</strong></button>, contact.email || "—", contact.phone || "—", formatMoney("outstandingPaise" in contact ? contact.outstandingPaise : contact.payablePaise), <button className="icon-button" key="open" aria-label={`View ${contact.name}`} onClick={() => setSelected(contact.id)} type="button"><ArrowUpRight size={17} /></button>] }))} />
    </section>
    {!customers && <section className="panel data-panel separated"><div className="panel-heading"><h2>Purchase requests</h2><button className="text-button" type="button" onClick={() => onAsk("Draft a purchase request")}>Draft request <ArrowRight size={16} /></button></div><DataTable columns={["Item", "Quantity", "Supplier", "Date", "Status"]} empty="No purchase requests yet." rows={workspace.purchaseRequests.map((entry) => ({ id: entry.id, cells: [entry.item, entry.quantity, workspace.suppliers.find(({ id }) => id === entry.supplierId)?.name ?? "To select", dateLabel(entry.date), <span key="state" className="pill amber">Draft</span>] }))} /></section>}
    {current && !editing && <Modal title={current.name} onClose={() => setSelected("")}>
      <div className="stack"><div className="contact-summary"><span><small>{customers ? "Outstanding balance" : "Payable balance"}</small><strong>{formatMoney("outstandingPaise" in current ? current.outstandingPaise : current.payablePaise)}</strong></span><button className="button secondary" type="button" onClick={() => { setError(""); setEditing(current); }}><Pencil size={15} /> Edit profile</button></div>
        <dl className="details-grid"><div><dt>Email</dt><dd>{current.email || "—"}</dd></div><div><dt>Phone</dt><dd>{current.phone || "—"}</dd></div></dl>
        {customers ? <><h3>Recent invoices</h3><DataTable columns={["Invoice", "Item", "Sale", "Balance"]} empty="No invoices for this customer." rows={workspace.sales.filter(({ customerId }) => customerId === current.id).slice(0, 15).map((sale) => ({ id: sale.id, cells: [sale.reference, sale.item, formatMoney(sale.amountPaise), formatMoney(sale.amountPaise - sale.paidPaise)] }))} /><h3>Payment history</h3><DataTable columns={["Date", "Invoice", "Amount"]} empty="No payments for this customer." rows={workspace.payments.flatMap((entry) => {
          const sale = workspace.sales.find(({ id, customerId }) => id === entry.saleId && customerId === current.id);
          return sale ? [{ id: entry.id, cells: [dateLabel(entry.date), sale.reference, formatMoney(entry.amountPaise)] }] : [];
        })} /><h3>Reminders</h3><DataTable columns={["Reminder", "Due", "Status"]} empty="No reminders for this customer." rows={workspace.tasks.filter(({ customerId }) => customerId === current.id).map((entry) => ({ id: entry.id, cells: [entry.title, dateLabel(entry.date), entry.status] }))} />{workspace.v3?.reports && open && <button className="button secondary" type="button" onClick={()=>open("statements",current.id)}>View statement</button>}{workspace.v3?.orders && open && <button className="button secondary" type="button" onClick={()=>open("orders",JSON.stringify({customerId:current.id}))}>Create quote</button>}{"outstandingPaise" in current && current.outstandingPaise > 0 && <button type="button" className="button secondary" onClick={() => onCollect?.(current.id)}>Collect payment</button>}<button className="button primary" type="button" onClick={() => onAsk(`Record a sale to ${current.name}`)}>Record a sale</button></> : <><h3>Purchase history</h3><DataTable columns={["Reference", "Item", "Total", "Paid"]} empty="No purchases for this supplier." rows={workspace.purchases.filter(({ supplierId }) => supplierId === current.id).map((entry) => ({ id: entry.id, cells: [entry.reference, entry.item, formatMoney(entry.totalPaise), formatMoney(entry.paidPaise)] }))} /><h3>Payment history</h3><DataTable columns={["Purchase", "Date", "Amount"]} empty="No payments for this supplier." rows={(workspace.supplierPayments ?? []).flatMap((payment) => {
          const purchase = workspace.purchases.find(({ id, supplierId }) => id === payment.purchaseId && supplierId === current.id);
          return purchase ? [{ id: payment.id, cells: [purchase.reference, dateLabel(payment.date), formatMoney(payment.amountPaise)] }] : [];
        })} /><div className="wrap-row"><button className="button primary" type="button" onClick={() => setFinance({ kind: "purchase", supplierId: current.id })}>Record purchase</button><button className="button secondary" type="button" onClick={() => onAsk(`Draft a purchase request for ${current.name}`)}>Draft purchase request</button></div></>}
      </div>
    </Modal>}
    {editing && <Modal title={`${editing === "new" ? "Add" : "Edit"} ${kind}`} onClose={() => setEditing(null)}><form onSubmit={(event) => void save(event)} className="stack form-stack">
      <label>Name<input name="name" required maxLength={120} defaultValue={editing === "new" ? "" : editing.name} autoFocus /></label>
      <label>Email<input name="email" type="email" maxLength={200} defaultValue={editing === "new" ? "" : editing.email} /></label>
      {customers && <label>Reminder language<select name="preferredLanguage" defaultValue={editing !== "new" && "preferredLanguage" in editing ? editing.preferredLanguage ?? "" : ""}><option value="">Assistant language</option>{languageOptions.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>}
      <label>Phone<input name="phone" type="tel" maxLength={35} defaultValue={editing === "new" ? "" : editing.phone} /></label>
      {error && <ErrorMessage>{error}</ErrorMessage>}<button className="button primary" type="submit" disabled={busy}>{busy ? "Saving…" : `Save ${kind}`}</button>
    </form></Modal>}
    {finance && <FinanceForm action={finance} workspace={workspace} mutate={mutate} onClose={() => setFinance(null)} />}
  </>;
}

const taskTabs = ["Today", "Upcoming", "Completed", "Approvals", "All"] as const;
type TaskTab = typeof taskTabs[number];

export function Tasks({ workspace, filter, mutate, onReview }: { workspace: Workspace; filter: string; mutate: Mutate; onReview: (planId: string) => void }) {
  const [tab, setTab] = useState<TaskTab>(filter ? "All" : "Today");
  const [editing, setEditing] = useState<Task | "new" | null>(workspace.tasks.find(({ id }) => id === filter) ?? null);
  const [cancel, setCancel] = useState<Task | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const all = [...workspace.tasks].sort((a, b) => a.date.localeCompare(b.date));
  const shown = all.filter((task) => tab === "All" || tab === "Completed" && task.status === "completed" || tab === "Today" && task.status === "open" && task.date <= workspace.today || tab === "Upcoming" && task.status === "open" && task.date > workspace.today);

  async function save(update: Record<string, unknown>, key: string) {
    setBusy(key); setError("");
    try { await mutate({ type: "task", ...update }); setEditing(null); setCancel(null); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(null); }
  }

  return <>
    <PageHead title="Tasks" subtitle="Stay on top of collections, reminders, and purchase commitments." action={<button type="button" className="button primary" onClick={() => { setError(""); setEditing("new"); }}><CirclePlus size={17} /> Create reminder</button>} />
    <section className="panel data-panel"><div className="data-toolbar"><div className="segmented" aria-label="Task views">{taskTabs.map((value) => <button type="button" key={value} aria-pressed={tab === value} className={tab === value ? "active" : ""} onClick={() => setTab(value)}>{value}</button>)}</div><span className="inline-muted"><CalendarClock size={15} /> India Standard Time</span></div>
      {error && !editing && !cancel && <div className="panel-inset"><ErrorMessage>{error}</ErrorMessage></div>}
      {tab === "Approvals" ? <DataTable columns={["Request", "Date", "Status", "Review"]} empty="No pending approvals." rows={workspace.plans.filter(({ status }) => status === "proposed").map((plan) => ({ id: plan.id, cells: [plan.text, dateLabel(plan.createdAt), <span className="pill amber" key="status">Pending</span>, <button className="text-button" key="review" type="button" onClick={() => onReview(plan.id)}>Review <ArrowRight size={15} /></button>] }))} /> : shown.length ? <ul className="task-list">{shown.map((task) => <li key={task.id}>
        <button className={`task-check ${task.status === "completed" ? "checked" : ""}`} type="button" aria-label={task.status === "completed" ? `Completed: ${task.title}` : `Mark ${task.title} complete`} disabled={Boolean(busy) || task.status !== "open"} onClick={() => void save({ id: task.id, status: "completed" }, task.id)}>{task.status === "completed" && <Check size={14} />}</button>
        <div className="task-main"><strong>{task.title}</strong><small>{dateLabel(task.date)}{task.time ? ` · ${task.time} IST` : ""}{task.repeat === "weekly" ? " · Every week" : ""}</small></div>
        <span className={`pill ${task.status === "completed" ? "green" : task.status === "cancelled" ? "neutral" : task.date < workspace.today ? "danger" : task.priority === "high" ? "amber" : "neutral"}`}>{task.status === "open" && task.date < workspace.today ? "Overdue" : task.status === "open" && task.priority === "high" ? "High priority" : task.status}</span>
        {task.status === "open" && <div className="task-actions"><button className="icon-button" title="Edit reminder" aria-label={`Edit ${task.title}`} onClick={() => { setError(""); setEditing(task); }} type="button"><Pencil size={16} /></button><button className="icon-button" title="Snooze one day" aria-label={`Snooze ${task.title} one day`} disabled={Boolean(busy)} onClick={() => void save({ id: task.id, date: shiftDate(task.date >= workspace.today ? task.date : workspace.today, 1) }, task.id)} type="button"><Clock3 size={16} /></button><button className="icon-button" title="Cancel reminder" aria-label={`Cancel ${task.title}`} onClick={() => setCancel(task)} type="button"><X size={16} /></button></div>}
      </li>)}</ul> : <Empty>No reminders in this view.</Empty>}
    </section>
    {editing && <Modal title={editing === "new" ? "Create a reminder" : "Edit reminder"} onClose={() => setEditing(null)}><form className="stack form-stack" onSubmit={(event) => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void save({ id: editing === "new" ? undefined : editing.id, title: data.get("title"), date: data.get("date"), time: data.get("time") || null, priority: data.get("priority"), repeat: data.get("repeat") }, editing === "new" ? "new" : editing.id);
    }}><label>Reminder<input name="title" required maxLength={200} defaultValue={editing === "new" ? "" : editing.title} autoFocus /></label><div className="field-grid"><label>Date<input name="date" type="date" required defaultValue={editing === "new" ? workspace.today : editing.date} /></label><label>Time (IST)<input name="time" type="time" defaultValue={editing === "new" ? "" : editing.time ?? ""} /></label><label>Priority<select name="priority" defaultValue={editing === "new" ? "normal" : editing.priority}><option value="normal">Normal</option><option value="high">High</option></select></label><label>Repeat<select name="repeat" defaultValue={editing === "new" ? "none" : editing.repeat}><option value="none">Never</option><option value="weekly">Every week</option></select></label></div>{error && <ErrorMessage>{error}</ErrorMessage>}<button className="button primary" type="submit" disabled={Boolean(busy)}>{busy ? "Saving…" : "Save reminder"}</button></form></Modal>}
    {cancel && <Modal title="Cancel reminder?" onClose={() => setCancel(null)}><div className="stack"><p>{cancel.title}</p>{error && <ErrorMessage>{error}</ErrorMessage>}<button type="button" className="button danger-button" disabled={Boolean(busy)} onClick={() => void save({ id: cancel.id, status: "cancelled" }, cancel.id)}>Cancel reminder</button></div></Modal>}
  </>;
}

export function Insights({ workspace, open }: { workspace: Workspace; open: (page: Page, filter?: string) => void }) {
  const overdue = workspace.sales.filter(({ dueDate, amountPaise, paidPaise }) => dueDate && dueDate < workspace.today && amountPaise > paidPaise);
  const areas = Object.entries(workspace.expenses.reduce<Record<string, number>>((summary, entry) => { summary[entry.category] = (summary[entry.category] ?? 0) + entry.amountPaise; return summary; }, {})).sort((a, b) => b[1] - a[1]);
  const today = workspace.tasks.filter((task) => task.status === "open" && task.date === workspace.today).length;
  const balances = ["Not due", "1–30 days overdue", "31–60 days overdue", "Over 60 days overdue"].map((name) => ({ name, total: 0 }));
  for (const sale of workspace.sales) {
    const index = !sale.dueDate || sale.dueDate >= workspace.today ? 0 : sale.dueDate >= shiftDate(workspace.today, -30) ? 1 : sale.dueDate >= shiftDate(workspace.today, -60) ? 2 : 3;
    balances[index].total += sale.amountPaise - sale.paidPaise;
  }
  const currentMonth = workspace.today.slice(0, 7);
  const previousMonth = shiftDate(`${currentMonth}-01`, -1).slice(0, 7);
  const monthly = (month: string) => workspace.sales.filter(({ date }) => date.startsWith(month));
  const currentSales = monthly(currentMonth), previousSales = monthly(previousMonth);
  const totalOf = (records: typeof currentSales) => records.reduce((sum, record) => sum + record.amountPaise, 0);
  return <>

    <section className="panel briefing"><div className="panel-heading"><div><h2>Daily briefing</h2><p>{dateLabel(workspace.today, true)}</p></div><Wallet size={23} /></div><p>You have <button className="text-button" type="button" onClick={() => open("customers")}>{formatMoney(workspace.totals.receivablesPaise)} outstanding</button>, <button className="text-button" type="button" onClick={() => open("ledger", "overdue")}>{overdue.length} overdue {overdue.length === 1 ? "invoice" : "invoices"}</button>, and <button className="text-button" type="button" onClick={() => open("tasks")}>{today} {today === 1 ? "task" : "tasks"} due today</button>. Supplier payables total <button className="text-button" type="button" onClick={() => open("suppliers")}>{formatMoney(workspace.totals.payablePaise)}</button>.</p></section>
    <div className="dashboard-grid separated"><CashChart workspace={workspace} /><section className="panel simple-panel"><div className="panel-heading"><h2>Receivables ageing</h2></div><dl className="value-list">{balances.map(({ name, total }) => <div key={name}><dt>{name}</dt><dd>{formatMoney(total)}</dd></div>)}</dl><button type="button" className="text-button" onClick={() => open("ledger", "overdue")}>View overdue invoices <ArrowRight size={15} /></button></section>
      <section className="panel simple-panel"><div className="panel-heading"><h2>Expense breakdown</h2></div>{areas.length ? <dl className="value-list">{areas.map(([category, total]) => <div key={category}><dt>{category}</dt><dd>{formatMoney(total)}</dd></div>)}</dl> : <Empty>No expenses recorded.</Empty>}<button className="text-button" type="button" onClick={() => open("ledger", "expenses")}>View expenses <ArrowRight size={15} /></button></section>
      <section className="panel simple-panel"><div className="panel-heading"><h2>Sales by month</h2></div><dl className="value-list"><div><dt>This month to date</dt><dd>{currentSales.length ? formatMoney(totalOf(currentSales)) : "No entries"}</dd></div><div><dt>Previous month</dt><dd>{previousSales.length ? formatMoney(totalOf(previousSales)) : "No entries"}</dd></div></dl><button className="text-button" type="button" onClick={() => open("ledger", "sales")}>View booked sales <ArrowRight size={15} /></button></section>
    </div>
  </>;
}

export function Settings({ workspace, mutate, onWorkspaceSwitch }: { workspace: Workspace; mutate: Mutate; onWorkspaceSwitch: () => void }) {
  const [confirmation, setConfirmation] = useState<"reset" | "onboard" | "new_demo" | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>, type: "profile" | "onboard") {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const profile = { name: fields.get("name"), owner: fields.get("owner"), category: fields.get("category"), phone: fields.get("phone"), email: fields.get("email"), gstin: fields.get("gstin"), language: fields.get("language") };
    await submit(type, profile);
  }

  async function submit(type: "profile" | "onboard" | "reset" | "new_demo", profile?: Record<string, unknown>) {
    setError(""); setSaved(false); setBusy(true);
    try {
      await mutate({ type, profile });
      setConfirmation("");
      if (type === "profile") setSaved(true);
      else onWorkspaceSwitch();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <>
    <PageHead title="Settings" subtitle="Manage the business profile and workspace." />
    <section className="panel simple-panel settings-panel"><div className="panel-heading"><div><h2>Business profile</h2><p>{workspace.profile.demo ? "Utsav is a synthetic demo business." : "This business is tied to your current workspace session."}</p></div><span className={`pill ${workspace.profile.demo ? "amber" : "green"}`}>{workspace.profile.demo ? "Demo" : "Business workspace"}</span></div>
      <form className="stack form-stack" key={workspace.profile.name} onSubmit={(event) => void save(event, "profile")}><ProfileFields profile={workspace.profile} />
        {error && !confirmation && <ErrorMessage>{error}</ErrorMessage>}{saved && <SuccessMessage>Business profile saved.</SuccessMessage>}<button type="submit" className="button primary" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
      </form>
    </section>
    <section className="panel simple-panel settings-panel separated"><div className="panel-heading"><div><h2>Workspace options</h2><p>Start an isolated workspace or restore the sample records.</p></div></div><div className="wrap-row">
      <button type="button" className="button secondary" onClick={() => { setError(""); setConfirmation("onboard"); }}>Create a business</button>
      {workspace.profile.demo ? <button type="button" className="button secondary" onClick={() => { setError(""); setConfirmation("reset"); }}>Reset demo</button> : <button type="button" className="button secondary" onClick={() => { setError(""); setConfirmation("new_demo"); }}>Try a demo workspace</button>}
      <Link className="button secondary" href="/evaluation">Evaluation <ArrowUpRight size={15} /></Link>
    </div></section>
    {confirmation === "onboard" && <Modal title="Create your business" onClose={() => setConfirmation("")}><form className="stack form-stack" onSubmit={(event) => void save(event, "onboard")}><ProfileFields /><p className="inline-muted">Creating a workspace replaces this browser’s current workspace session.</p>{error && <ErrorMessage>{error}</ErrorMessage>}<button className="button primary" disabled={busy} type="submit">{busy ? "Creating…" : "Create business"}</button></form></Modal>}
    {(confirmation === "reset" || confirmation === "new_demo") && <Modal title={confirmation === "reset" ? "Reset demo workspace?" : "Open a demo workspace?"} onClose={() => setConfirmation("")}><div className="stack"><p>{confirmation === "reset" ? "Current demo changes will be removed and the synthetic records restored." : "This replaces the current workspace session in this browser."}</p>{error && <ErrorMessage>{error}</ErrorMessage>}<button className={`button ${confirmation === "reset" ? "danger-button" : "primary"}`} disabled={busy} type="button" onClick={() => void submit(confirmation)}>{busy ? "Working…" : confirmation === "reset" ? "Reset demo" : "Open demo"}</button></div></Modal>}
  </>;
}

function ProfileFields({ profile }: { profile?: Profile }) {
  return <div className="field-grid"><label>Business name<input name="name" required maxLength={100} defaultValue={profile?.name} /></label><label>Owner name<input name="owner" required maxLength={100} defaultValue={profile?.owner} /></label><label>Category<input name="category" maxLength={120} defaultValue={profile?.category} /></label><label>Phone<input name="phone" type="tel" maxLength={35} defaultValue={profile?.phone} /></label><label>Email<input name="email" type="email" maxLength={200} defaultValue={profile?.email} /></label><label>GSTIN <span>(optional)</span><input name="gstin" maxLength={15} defaultValue={profile?.gstin} /></label><label>Preferred language<select name="language" defaultValue={profile?.language ?? ("en-IN" satisfies Language)}>{languageOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label><label>Currency<input value="INR" readOnly /></label><label>Timezone<input value="Asia/Kolkata" readOnly /></label></div>;
}
