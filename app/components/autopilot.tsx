"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, BellRing, CalendarDays, CheckCheck, ClockAlert, Copy, FileWarning, Pause, Play, ReceiptText, RefreshCw } from "lucide-react";
import { previewRule, ruleTitle } from "../../lib/autopilot";
import type { AutomationRule, RuleRun, RuleSpec, Workspace } from "../../lib/contracts";
import { parseRule } from "../../lib/rule-parser";
import type { Page } from "./dashboard";
import type { Mutate } from "./data-pages";
import { Empty, errorMessage, ErrorMessage, Modal, SuccessMessage } from "./ui";
import styles from "./autopilot.module.css";

type Props = {
  workspace: Workspace;
  initialText: string;
  mutate: Mutate;
  open: (page: Page, filter?: string) => void;
};
const example = "Agar koi payment 15 din overdue ho jaaye toh mujhe yaad dilana aur customer ke liye WhatsApp message ready rakhna.";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const templates = [
  { label: "Overdue payments", icon: BellRing, spec: { kind: "overdue", threshold: 15, draft: true } },
  { label: "Missed promises", icon: ClockAlert, spec: { kind: "missed", threshold: 0, draft: true } },
  { label: "Weekly collections", icon: CalendarDays, spec: { kind: "weekly", threshold: 1, draft: false } },
  { label: "Invoice mismatch", icon: FileWarning, spec: { kind: "discrepancy", threshold: 10, draft: false } },
  { label: "Payment receipt", icon: ReceiptText, spec: { kind: "receipt", threshold: 0, draft: true } },
] as const;
const descriptions = {
  overdue: "Add a reminder in Tasks for each qualifying invoice. A current payment promise defers the reminder.",
  missed: "Add a reminder in Tasks when a promised payment date has passed and a balance remains.",
  weekly: "Save a weekly collections summary in Run history on the selected day, India time.",
  discrepancy: "Add an alert in Tasks when a matched invoice exceeds the purchase order total by more than this percentage.",
  receipt: "Prepare a receipt in Run history for each new customer payment. Earlier payments are excluded.",
};
const runTime = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});

function sameRule(a: RuleSpec, b: RuleSpec) {
  return a.kind === b.kind && a.threshold === b.threshold && a.draft === b.draft;
}

function displayRule(rule: RuleSpec) {
  if (rule.kind === "overdue" || rule.kind === "missed") {
    return `${ruleTitle(rule)} · ${rule.draft ? "Reminder and draft" : "Reminder only"}`;
  }
  return ruleTitle(rule);
}

export function Autopilot({ workspace, initialText, mutate, open }: Props) {
  const [input, setInput] = useState(initialText);
  const [review, setReview] = useState<RuleSpec | null>(() => initialText ? parseRule(initialText) : null);
  const [unrecognized, setUnrecognized] = useState(!!initialText && !review);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const request = useRef<{ rule: RuleSpec; requestId: string } | null>(null);
  const rules = workspace.rules ?? [];
  const active = rules.filter((rule) => rule.enabled).length;
  const runs = workspace.ruleRuns ?? [];

  function clear() {
    setNotice("");
    setError("");
    setUnrecognized(false);
  }
  function choose(rule: RuleSpec | null) {
    clear();
    setUnrecognized(!rule);
    setReview(rule);
  }
  async function submit(command: Record<string, unknown>, success: string) {
    if (busy) return;
    setBusy(true);
    clear();
    try {
      const data = await mutate(command);
      if (command.type === "enable_rule") {
        request.current = null;
        setReview(null);
        setInput("");
      }
      if (command.type === "run_rules") {
        const known = new Set(runs.map((run) => run.id));
        const count = (data.ruleRuns ?? []).filter((run) => !known.has(run.id)).length;
        setNotice(count ? `Added ${count} new ${count === 1 ? "entry" : "entries"} to Run history.` : "Checked active rules. No new matches.");
      } else setNotice(success);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  function enable(rule: RuleSpec) {
    if (!request.current || !sameRule(request.current.rule, rule)) request.current = { rule, requestId: crypto.randomUUID() };
    void submit({ type: "enable_rule", rule, confirmed: true, requestId: request.current.requestId }, "Rule enabled.");
  }
  function toggle({ id, enabled }: AutomationRule) {
    void submit({ type: "toggle_rule", id, enabled: !enabled, confirmed: true }, enabled ? "Rule paused." : "Rule resumed.");
  }

  return <>
    <div className="page-head">
      <div><h1>Business Autopilot</h1><p>Rules run when you open your workspace, when records change and daily while open.</p></div>
      <button className={`button secondary ${styles.run}`} disabled={busy || !active} onClick={() => void submit({ type: "run_rules" }, "")}>
        <RefreshCw size={15} /> Run now
      </button>
    </div>
    <section className={`panel ${styles.composer}`}>
      <div className="panel-heading">
        <h2><label htmlFor="rule-input">Describe a rule</label></h2>
        <button className="text-button" disabled={busy} onClick={() => { clear(); setInput(example); }}>Use example</button>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); choose(parseRule(input.trim())); }}>
        <textarea id="rule-input" rows={2} maxLength={500} disabled={busy} value={input} placeholder={example}
          onChange={(event) => { clear(); setInput(event.target.value); }} />
        <div className={styles.submit}>
          <small>Review every rule first. Messages stay as drafts.</small>
          <button className="button primary" disabled={busy || !input.trim()}>Review rule <ArrowRight size={15} /></button>
        </div>
      </form>
      {unrecognized && <ErrorMessage>Choose a template below or describe one rule at a time.</ErrorMessage>}
      <div className={styles.templates} aria-label="Rule templates">
        {templates.map(({ label, icon: Icon, spec }) => <button key={spec.kind} disabled={busy} onClick={() => choose(spec)}>
          <Icon size={16} />{label}
        </button>)}
      </div>
    </section>
    {!review && error && <ErrorMessage>{error}</ErrorMessage>}
    {notice && <SuccessMessage>{notice}</SuccessMessage>}
    <div className="section-heading"><h2>Your rules</h2><small>{active} active · {rules.length - active} paused</small></div>
    <section className="panel" aria-label="Your rules">
      {!rules.length && <Empty>Choose a template or describe your first rule above.</Empty>}
      {rules.map((rule) => {
        const count = runs.filter((run) => run.ruleId === rule.id).length;
        return <article className={styles.rule} key={rule.id}>
          <div className={styles.info}>
            <div className="wrap-row">
              <span className={`pill ${rule.enabled ? "green" : "neutral"}`}>{rule.enabled ? "Active" : "Paused"}</span>
              <strong>{displayRule(rule)}</strong>
            </div>
            <small>Created {runTime.format(new Date(rule.createdAt))} IST · {count} recent {count === 1 ? "entry" : "entries"}</small>
          </div>
          <button className="button secondary" disabled={busy} onClick={() => toggle(rule)}>
            {rule.enabled ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Resume</>}
          </button>
        </article>;
      })}
    </section>
    <RunHistory workspace={workspace} open={open} />
    {review && <Modal title="Review rule" onClose={() => { setReview(null); clear(); }}>
      <Review workspace={workspace} initial={review} busy={busy} error={error} enable={enable} onChange={clear} />
    </Modal>}
  </>;
}

function Review({ workspace, initial, busy, error, enable, onChange }: Pick<Props, "workspace"> & {
  initial: RuleSpec; busy: boolean; error: string; enable: (rule: RuleSpec) => void; onChange: () => void;
}) {
  const [spec, setSpec] = useState(initial);
  const { kind, draft, threshold } = spec;
  const max = kind === "overdue" ? 365 : 100;
  const numeric = kind === "overdue" || kind === "discrepancy";
  const valid = !numeric || (Number.isInteger(threshold) && threshold >= 1 && threshold <= max);
  const duplicate = workspace.rules?.find((rule) => sameRule(rule, spec));
  const matches = valid ? previewRule(workspace, spec) : [];
  function update(next: RuleSpec) {
    onChange();
    setSpec(next);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid && !busy && !duplicate) enable(spec);
  }
  return <form className="stack form-stack" onSubmit={submit}>
    <div className="field-grid">
      <label>Rule type<select value={kind} disabled={busy} onChange={(event) => {
        const template = templates.find(({ spec }) => spec.kind === event.target.value);
        if (template) update(template.spec);
      }}>{templates.map(({ spec, label }) => <option key={spec.kind} value={spec.kind}>{label}</option>)}</select></label>
      {numeric && <label>{kind === "overdue" ? "Days overdue" : "Price difference (%)"}
        <input type="number" value={threshold || ""} required min="1" max={max} step="1" disabled={busy}
          onChange={(event) => update({ ...spec, threshold: Number(event.target.value) })} />
      </label>}
      {kind === "weekly" && <label>Weekday<select value={threshold} disabled={busy} onChange={(event) => update({ ...spec, threshold: Number(event.target.value) })}>
        {weekdays.map((day, index) => <option value={index} key={day}>{day}</option>)}
      </select></label>}
    </div>
    {(kind === "overdue" || kind === "missed") && <label className="financial-confirm">
      <input type="checkbox" checked={draft} disabled={busy} onChange={(event) => update({ ...spec, draft: event.target.checked })} />
      Prepare a WhatsApp draft
    </label>}
    {valid ? <>
      <div className={styles.summary}>
        <strong>{ruleTitle(spec)}</strong>
        <p>{descriptions[kind]}</p>
        {draft && <p>{kind === "receipt" ? "Copy receipts manually." : "Review drafts in Vasooli."} Nothing is sent automatically.</p>}
      </div>
      <h3>Current matches · {matches.length}</h3>
      {matches.length ? <div className={styles.matches}>
        {matches.map((match) => <article key={match.key}>
          <strong>{match.title}</strong>
          <p>{match.text.replace("Draft prepared", "New draft")}</p>
          {match.draft && <p className={styles.draft}>{match.draft.text}</p>}
        </article>)}
      </div> : <small>{kind === "receipt" ? "Waiting for new payments after activation." : "No matches today. This rule will check again when active."}</small>}
    </> : <ErrorMessage>Enter a whole number from 1 to {max}.</ErrorMessage>}
    {duplicate && <ErrorMessage>{duplicate.enabled ? "This rule is already active." : "This rule already exists. Resume it under Your rules."}</ErrorMessage>}
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <div className="wrap-row">
      <button type="submit" className="button primary" disabled={!valid || busy || !!duplicate}>{busy ? "Enabling…" : "Enable rule"}</button>
      <small>Checks current matches on activation.</small>
    </div>
  </form>;
}

function RunHistory({ workspace, open }: Pick<Props, "workspace" | "open">) {
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState("");
  const [failed, setFailed] = useState("");
  const [limit, setLimit] = useState(10);
  const rules = new Map(workspace.rules?.map((rule) => [rule.id, rule]));
  const invoices = new Map(workspace.sales.map((sale) => [sale.id, sale.reference]));
  const runs = (workspace.ruleRuns ?? []).filter((run) => !filter || run.ruleId === filter);
  async function copy(run: RuleRun) {
    setCopied("");
    setFailed("");
    try {
      await navigator.clipboard.writeText(run.text);
      setCopied(run.id);
    } catch {
      setFailed(run.id);
    }
  }
  return <>
    <div className={`section-heading ${styles.heading}`}>
      <h2>Run history</h2>
      <select aria-label="Filter run history" className="compact-select" value={filter} onChange={(event) => { setFilter(event.target.value); setLimit(10); }}>
        <option value="">All rules</option>
        {Array.from(rules.values()).map((rule) => <option key={rule.id} value={rule.id}>{displayRule(rule)}</option>)}
      </select>
    </div>
    <section className="panel" aria-label="Run history">
      {!runs.length && <Empty>New matches will appear here.</Empty>}
      {runs.slice(0, limit).map((run) => {
        const rule = rules.get(run.ruleId);
        const reference = run.saleId ? invoices.get(run.saleId) : "";
        return <article key={run.id} className={styles.entry}>
          <div className={styles.heading}>
            <strong>{run.title}</strong>
            <small>{runTime.format(new Date(run.createdAt))} IST</small>
          </div>
          <p>{run.text}</p>
          <div className="wrap-row">
            {rule?.kind === "receipt" && run.title !== "Receipt reversed" && <button className="text-button" onClick={() => void copy(run)}>
              {copied === run.id ? <><CheckCheck size={14} /> Copied</> : <><Copy size={14} /> Copy receipt</>}
            </button>}
            {(reference || rule?.kind === "weekly") && <button className="text-button" onClick={() => open("vasooli", reference || "")}>Open Vasooli <ArrowRight size={14} /></button>}
            {rule?.kind === "discrepancy" && <button className="text-button" onClick={() => open("documents")}>Open Documents <ArrowRight size={14} /></button>}
            {rule && ["discrepancy", "overdue", "missed"].includes(rule.kind) && <button className="text-button" onClick={() => open("tasks", "all")}>Open Tasks <ArrowRight size={14} /></button>}
          </div>
          {failed === run.id && <ErrorMessage>Select the receipt above and copy it manually.</ErrorMessage>}
        </article>;
      })}
      {runs.length > limit && <div className={styles.more}><button className="text-button" onClick={() => setLimit(limit + 10)}>Show more</button></div>}
    </section>
  </>;
}
