"use client";

import { useRef, useState, type FormEvent } from "react";
import { Bell, CalendarCheck, ChevronRight, Copy, IndianRupee, MessageSquare, Phone, Search } from "lucide-react";
import { collectionQueue, dueForCollection, paymentDraft, type CollectionRow } from "../../lib/collections";
import { formatMoney, type Language, type Sale, type Workspace } from "../../lib/contracts";
import type { Mutate } from "./data-pages";
import { parsePaise } from "./finance-actions";
import { dateLabel, Empty, errorMessage, ErrorMessage, initials, languageOptions, Modal, shiftDate, SuccessMessage } from "./ui";
import styles from "./vasooli.module.css";

type Props = { workspace: Workspace; mutate: Mutate; language: Language; filter: string };
type Tone = "gentle" | "firm";
const filters = ["Open", "Overdue", "Collect today", "Promised", "Drafts", "Settled"] as const;
type Filter = typeof filters[number];
const activityLabels = { draft: "Draft saved", promise: "Payment promised", followup: "Follow-up set", note: "Call logged" };
const eventTools = [
  { id: "draft", icon: MessageSquare, label: "Draft message" },
  { id: "note", icon: Phone, label: "Log call" },
  { id: "promise", icon: CalendarCheck, label: "Set promise" },
  { id: "followup", icon: Bell, label: "Follow up" },
  { id: "payment", icon: IndianRupee, label: "Record payment" },
] as const;
type Tool = typeof eventTools[number]["id"];

function useSubmit(mutate: Mutate) {
  const lastRequest = useRef<{ key: string; requestId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(body: Record<string, unknown>, onSuccess: () => void) {
    if (busy) return;
    const key = JSON.stringify(body);
    if (lastRequest.current?.key !== key) lastRequest.current = { key, requestId: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      await mutate({ ...body, requestId: lastRequest.current.requestId });
      lastRequest.current = null;
      onSuccess();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit, setError };
}

function invoiceStatus(row: CollectionRow, today: string) {
  if (row.missed) return "Missed promise";
  if (row.promise) return `Promised ${dateLabel(row.promise)}`;
  if (row.daysLate > 0) return `${row.daysLate}d overdue`;
  if (row.sale.dueDate === today) return "Due today";
  return row.sale.dueDate ? `Due ${dateLabel(row.sale.dueDate)}` : "No due date";
}

function matchesFilter(row: CollectionRow, filter: Filter, today: string) {
  switch (filter) {
    case "Overdue": return row.daysLate > 0;
    case "Collect today": return dueForCollection(row, today);
    case "Promised": return !!row.promise;
    case "Drafts": return !!row.latestDraft;
    case "Open": return true;
    case "Settled": return false;
  }
}

export function Vasooli({ workspace, mutate, language, filter }: Props) {
  const { sales, customers, totals, today } = workspace;
  const customer = customers.find((item) => item.id === filter);
  const invoice = sales.find((item) => item.reference === filter);
  const [tab, setTab] = useState<Filter>(() => {
    if (filter === "overdue") return "Overdue";
    if (filter === "today" || filter === "drafts") return "Collect today";
    return invoice && invoice.amountPaise === invoice.paidPaise ? "Settled" : "Open";
  });
  const [query, setQuery] = useState(customer?.name ?? (["overdue", "today", "drafts"].includes(filter) ? "" : filter));
  const [selected, setSelected] = useState("");
  const [bulk, setBulk] = useState(filter === "drafts");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState("");
  const queue = collectionQueue(workspace);
  const selectedRow = queue.find(({ sale }) => sale.id === selected);
  const selectedSale = sales.find((sale) => sale.id === selected);
  const names = new Map(customers.map((customer) => [customer.id, customer.name]));
  function matches(sale: Sale) {
    if (customer && query === customer.name) return sale.customerId === customer.id;
    if (invoice && query === invoice.reference) return sale.id === invoice.id;
    return `${names.get(sale.customerId)} ${sale.reference} ${sale.item}`.toLowerCase().includes(query.trim().toLowerCase());
  }
  const shown = queue.filter((row) => matchesFilter(row, tab, today) && matches(row.sale));
  const paid = tab === "Settled" ? sales.filter((sale) => sale.paidPaise === sale.amountPaise && matches(sale)) : [];
  const due = queue.filter((row) => matchesFilter(row, "Collect today", today));
  const sum = (rows: CollectionRow[]) => rows.reduce((amount, row) => amount + row.balance, 0);
  const summaries = [
    { label: "Outstanding", value: totals.receivablesPaise, view: "Open" },
    { label: "Overdue", value: totals.overduePaise, view: "Overdue" },
    { label: "Collect today", value: sum(due), view: "Collect today" },
    { label: "Received today", value: workspace.payments.filter((payment) => payment.date === today).reduce((amount, payment) => amount + payment.amountPaise, 0) },
  ] as const;
  function changeTab(next: Filter) {
    setTab(next);
    setNotice("");
  }
  function open(saleId: string) {
    setNotice("");
    setReceipt("");
    setSelected(saleId);
  }
  return <>
    <div className="page-head">
      <div><h1>Vasooli</h1><p>Track collections, payment promises and follow-ups.</p></div>
      {tab !== "Settled" && <button className="button primary" disabled={!shown.length} onClick={() => setBulk(true)}>
        <MessageSquare size={16} /> Prepare drafts
      </button>}
    </div>
    <section className={`panel ${styles.totals}`} aria-label="Collection totals">
      {summaries.map((summary) => {
        const content = <><small>{summary.label}</small><strong>{formatMoney(summary.value)}</strong></>;
        return "view" in summary
          ? <button key={summary.label} aria-label={`View ${summary.label.toLowerCase()} invoices`} onClick={() => { changeTab(summary.view); setQuery(""); }}>{content}</button>
          : <div key={summary.label}>{content}</div>;
      })}
    </section>
    {notice && <SuccessMessage>{notice}</SuccessMessage>}
    <section className="panel separated">
      <div className="data-toolbar">
        <div className={styles.filters} aria-label="Collection filters">
          {filters.map((value) => <button key={value} aria-pressed={value === tab} onClick={() => changeTab(value)}>{value}</button>)}
        </div>
        <label className="search-field"><Search size={16} /><input type="search" aria-label="Search collections" placeholder="Customer or invoice" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      </div>
      {tab !== "Settled" && <div className={styles.summary}>
        <span>{shown.length} {shown.length === 1 ? "invoice" : "invoices"} · {formatMoney(sum(shown))} outstanding</span>
        <span title="Missed promises first, then payments due, days overdue, late payment history and amount">Highest priority first</span>
      </div>}
      {shown.map((row) => <button className={styles.invoice} key={row.sale.id} aria-label={`Open ${row.sale.reference}`} onClick={() => open(row.sale.id)}>
        <span className={`avatar avatar-${row.customer.name.length % 4}`}>{initials(row.customer.name)}</span>
        <span className={styles.identity}><strong>{row.customer.name}</strong><small>{row.sale.reference} · {row.sale.item}</small></span>
        <span className={styles.details}>
          <span className={`pill ${row.missed || (row.daysLate > 0 && !row.promise) ? "danger" : row.promise ? "amber" : "neutral"}`}>{invoiceStatus(row, today)}</span>
          {row.latestDraft && <small>Draft ready</small>}
        </span>
        <strong className={styles.amount}>{formatMoney(row.balance)}</strong>
        <ChevronRight size={17} aria-hidden />
      </button>)}
      {paid.map((sale) => <button className={styles.invoice} key={sale.id} aria-label={`Open ${sale.reference}`} onClick={() => open(sale.id)}>
        <span className="avatar avatar-0">{initials(names.get(sale.customerId) ?? "")}</span>
        <span className={styles.identity}><strong>{names.get(sale.customerId)}</strong><small>{sale.reference} · {sale.item}</small></span>
        <span className={styles.details}><span className="pill green">Paid</span></span>
        <strong className={styles.amount}>{formatMoney(sale.paidPaise)}</strong><ChevronRight size={17} aria-hidden />
      </button>)}
      {!shown.length && !paid.length && <Empty>{query ? "No invoices match this search." : "No invoices in this view."}</Empty>}
    </section>
    {selectedSale && <Modal title={`${selectedSale.reference} · ${names.get(selectedSale.customerId)}`} onClose={() => setSelected("")}>
      <div className="stack">
        <div className={styles.detailHead}>
          <div><small>{selectedSale.item} · {dateLabel(selectedSale.date, true)}</small>
            <strong>{formatMoney(selectedSale.amountPaise - selectedSale.paidPaise)} outstanding</strong>
            <small>{formatMoney(selectedSale.paidPaise)} of {formatMoney(selectedSale.amountPaise)} received</small>
          </div>
          {selectedRow && <span className={`pill ${selectedRow.missed ? "danger" : "neutral"}`}>{invoiceStatus(selectedRow, today)}</span>}
        </div>
        {selectedRow && receipt && <SuccessMessage>{receipt}</SuccessMessage>}
        {selectedRow ? <InvoiceTools key={`${selectedRow.sale.id}-${selectedRow.balance}`} row={selectedRow} today={today} language={language} mutate={mutate} onPayment={setReceipt} />
          : <SuccessMessage>Invoice fully paid.</SuccessMessage>}
        <History workspace={workspace} sale={selectedSale} />
      </div>
    </Modal>}
    {bulk && <Modal title="Prepare drafts" onClose={() => setBulk(false)}>
      <Batch rows={shown.slice(0, 100)} count={shown.length} language={language} mutate={mutate} onSaved={(count) => {
        setBulk(false);
        setNotice(`${count} ${count === 1 ? "draft" : "drafts"} saved for review in Drafts.`);
      }} />
    </Modal>}
  </>;
}

function History({ workspace, sale }: { workspace: Workspace; sale: Sale }) {
  const events = (workspace.collectionEvents ?? []).filter((event) => event.saleId === sale.id);
  const payments = workspace.payments.filter((payment) => payment.saleId === sale.id);
  const tasks = workspace.tasks.filter((task) => task.saleId === sale.id && task.status === "open");
  const timestamp = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return <section className={styles.history}>
    <h3>Invoice activity</h3>
    {tasks.map((task) => <p key={task.id}><strong>{task.title}</strong> · {dateLabel(task.date, true)}{task.time && ` at ${task.time} IST`}</p>)}
    {payments.map((payment) => {
      const bank=workspace.bankRows?.find(row=>row.paymentId===payment.id);
      return <p key={payment.id}><strong>Received {formatMoney(payment.amountPaise)}</strong> · {dateLabel(payment.date, true)}{bank && <small>Bank match · {bank.account} · {bank.reference || "No reference"}</small>}</p>;
    })}
    {events.map((event) => <div key={event.id}>
      <strong>{activityLabels[event.kind]}{event.date && ` · ${dateLabel(event.date, true)}`}</strong>
      <small>{timestamp.format(new Date(event.createdAt))} IST</small>
      {event.text && <p>{event.text}</p>}
    </div>)}
    {!payments.length && !events.length && !tasks.length && <small>No activity recorded yet.</small>}
  </section>;
}


function InvoiceTools({ row, today, language, mutate, onPayment }: Pick<Props, "language" | "mutate"> & {
  row: CollectionRow; today: string; onPayment: (receipt: string) => void;
}) {
  const { busy, error, submit, setError } = useSubmit(mutate);
  const [tool, setTool] = useState<Tool>("draft");
  const [notice, setNotice] = useState("");
  const [draftLanguage, setDraftLanguage] = useState(row.latestDraft?.language ?? row.customer.preferredLanguage ?? language);
  const [tone, setTone] = useState<Tone>(() => {
    if (row.latestDraft) return row.latestDraft.text === paymentDraft(row, draftLanguage, "firm") ? "firm" : "gentle";
    return row.missed ? "firm" : "gentle";
  });
  const [draft, setDraft] = useState(() => row.latestDraft?.text ?? paymentDraft(row, draftLanguage, tone));
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => shiftDate(today, 1));
  const [amount, setAmount] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  let amountPaise = 0;
  let amountError = "";
  if (amount) {
    try {
      amountPaise = parsePaise(amount);
      if (amountPaise > row.balance) amountError = "Payment exceeds the outstanding balance.";
    } catch (reason) { amountError = errorMessage(reason); }
  }

  function resetNotice() {
    onPayment("");
    setNotice("");
    setError("");
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetNotice();
    const invoice = { saleId: row.sale.id, expectedPaise: row.balance };
    if (tool === "payment") {
      if (amountError || !amountPaise || !confirmed) return;
      return void submit({ ...invoice, type: "customer_payment", amountPaise, confirmed }, () => {
        onPayment(`Recorded ${formatMoney(amountPaise)} against ${row.sale.reference}.`);
        setAmount("");
        setConfirmed(false);
      });
    }
    const change = tool === "draft" ? { text: draft.trim(), language: draftLanguage }
      : tool === "note" ? { text: note.trim() } : { text: "", date };
    void submit({ ...invoice, type: "collection", kind: tool, ...change }, () => {
      if (tool === "note") setNote("");
      setNotice({ draft: "Draft saved.", note: "Call note saved.", followup: "Follow-up scheduled.", promise: "Promise and follow-up saved." }[tool]);
    });
  }
  async function copy() {
    resetNotice();
    try {
      await navigator.clipboard.writeText(draft.trim());
      setNotice("Message copied.");
    } catch {
      setError("Clipboard unavailable. Select the draft and copy it manually.");
    }
  }
  return <>
    <small>{row.customer.phone && `${row.customer.phone} · `}{row.sale.dueDate && `Due ${dateLabel(row.sale.dueDate, true)} · `}
      {row.settledInvoices ? `${row.latePayments} of ${row.settledInvoices} settled invoices with a due date were paid late.` : "No prior payments with a due date to compare."}</small>
    <div className={styles.filters} aria-label="Invoice actions">
      {eventTools.map(({ id, icon: Icon, label }) => <button key={id} disabled={busy} aria-pressed={id === tool}
        onClick={() => { setTool(id); resetNotice(); setConfirmed(false); }}><Icon size={14} />{label}</button>)}
    </div>
    <form className="stack form-stack" onSubmit={save}>
      {tool === "draft" && <>
        <div className="field-grid">
          <label>Draft language<select value={draftLanguage} disabled={busy} onChange={(event) => {
            const next = event.target.value as Language;
            setDraftLanguage(next);
            setDraft(paymentDraft(row, next, tone));
            resetNotice();
          }}>{languageOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <label>Tone<select value={tone} disabled={busy} onChange={(event) => {
            const next = event.target.value as Tone;
            setTone(next);
            setDraft(paymentDraft(row, draftLanguage, next));
            resetNotice();
          }}><option value="gentle">Gentle</option><option value="firm">Firm</option></select></label>
        </div>
        <label>WhatsApp draft<textarea className={styles.text} rows={4} maxLength={1200} value={draft} disabled={busy}
          onChange={(event) => { setDraft(event.target.value); resetNotice(); }} required /></label>
        <small>Changing tone or language replaces the text. Messages are never sent automatically.</small>
        <div className="wrap-row">
          <button type="submit" className="button primary" disabled={busy || !draft.trim()}>Save draft</button>
          <button type="button" className="button secondary" disabled={busy || !draft.trim()} onClick={copy}><Copy size={15} /> Copy message</button>
        </div>
      </>}
      {tool === "note" && <>
        <label>Call note<textarea className={styles.text} rows={3} maxLength={1200} value={note} disabled={busy}
          onChange={(event) => { setNote(event.target.value); resetNotice(); }} required /></label>
        <button type="submit" className="button primary" disabled={busy || !note.trim()}>Save note</button>
      </>}
      {(tool === "promise" || tool === "followup") && <>
        <label>{tool === "promise" ? "Promised date" : "Follow-up date"}<input type="date" min={today} value={date} required disabled={busy}
          onChange={(event) => { setDate(event.target.value); resetNotice(); }} /></label>
        <small>This updates the invoice reminder in Tasks.</small>
        <button type="submit" className="button primary" disabled={busy || !date}>{tool === "promise" ? "Save promise" : "Schedule follow-up"}</button>
      </>}
      {tool === "payment" && <>
        <label>Amount received (₹)<input inputMode="decimal" required value={amount} disabled={busy}
          onChange={(event) => { setAmount(event.target.value); setConfirmed(false); resetNotice(); }} /></label>
        {amountError ? <ErrorMessage>{amountError}</ErrorMessage> : <p>Remaining balance <strong>{formatMoney(row.balance - amountPaise)}</strong> · {dateLabel(today, true)}</p>}
        <label className="financial-confirm"><input type="checkbox" required checked={confirmed} disabled={busy || !!amountError || !amountPaise}
          onChange={(event) => setConfirmed(event.target.checked)} /> I confirm this payment was received.</label>
        <button type="submit" className="button primary" disabled={busy || !confirmed}>Confirm payment</button>
      </>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {notice && <SuccessMessage>{notice}</SuccessMessage>}
    </form>
  </>;
}

function Batch({ rows, count, language, mutate, onSaved }: Pick<Props, "language" | "mutate"> & {
  rows: CollectionRow[]; count: number; onSaved: (count: number) => void;
}) {
  const { busy, error, submit } = useSubmit(mutate);
  const [tone, setTone] = useState<Tone>("gentle");
  const [excluded, setExcluded] = useState<string[]>([]);
  const items = rows.map((row) => {
    const preferred = row.customer.preferredLanguage ?? language;
    return { saleId: row.sale.id, language: preferred, text: paymentDraft(row, preferred, tone), expectedPaise: row.balance };
  });
  const chosen = items.filter((item) => !excluded.includes(item.saleId));
  return <div className="stack">
    <small>Review each draft in the customer’s preferred language. You can edit saved drafts before copying. Nothing will be sent.</small>
    {count > rows.length && <small>Showing the first {rows.length} of {count} invoices. Narrow your search to select other invoices.</small>}
    <div className={styles.filters}>
      {(["gentle", "firm"] as const).map((value) => <button key={value} disabled={busy} onClick={() => setTone(value)} aria-pressed={tone === value}>{value === "gentle" ? "Gentle" : "Firm"}</button>)}
    </div>
    <div className={styles.preview}>
      {items.map((item, index) => <label key={item.saleId}>
        <input type="checkbox" checked={!excluded.includes(item.saleId)} disabled={busy} onChange={(event) =>
          setExcluded(event.target.checked ? excluded.filter((id) => id !== item.saleId) : [...excluded, item.saleId])} />
        <span><strong>{rows[index].customer.name} · {rows[index].sale.reference}</strong><p>{item.text}</p></span>
      </label>)}
      {!items.length && <Empty>No invoices to prepare.</Empty>}
    </div>
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <div className="wrap-row">
      <button className="button primary" disabled={busy || !chosen.length} onClick={() =>
        void submit({ type: "collection_batch", items: chosen }, () => onSaved(chosen.length))}>Save drafts</button>
      <small>{chosen.length} selected</small>
    </div>
  </div>;
}
