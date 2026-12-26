"use client";

import { Boxes, BookOpenText, Files, Landmark, Workflow, HandCoins, AudioLines, Bell, ChartNoAxesCombined, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, FileText, Languages, LayoutDashboard, Menu, Mic, Settings2, Truck, Users, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { type Language, type Workspace } from "../../lib/contracts";
import { Statements } from "./v3/reports";
import { Orders } from "./v3/orders";
import { Stock } from "./v3/stock";
import { Reconciliation } from "./v3/reconciliation";
import { Assistant } from "./assistant";
import { Intelligence } from "./intelligence";
import { Contacts, Ledger, Settings, Tasks } from "./data-pages";
import { Dashboard, type Page } from "./dashboard";
import { Autopilot } from "./autopilot";
import { Vasooli } from "./vasooli";
import { Documents } from "./documents";
import { api, Busy, dateLabel, ErrorMessage, errorMessage, initials, languageOptions, Modal } from "./ui";

const navigation = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "assistant", label: "Ask Hisaab", icon: AudioLines },
  { id: "orders", label: "Quotes & orders", icon: Files },
  { id: "stock", label: "Inventory", icon: Boxes },
  { id: "vasooli", label: "Vasooli", icon: HandCoins },
  { id: "autopilot", label: "Autopilot", icon: Workflow },
  { id: "ledger", label: "Transactions", icon: Wallet },
  { id: "reconciliation", label: "Reconciliation", icon: Landmark },
  { id: "customers", label: "Customers", icon: Users },
  { id: "statements", label: "Statements", icon: BookOpenText },
  { id: "suppliers", label: "Suppliers", icon: Truck },
  { id: "documents", label: "Documents", icon: FileText },
  { id: "tasks", label: "Tasks", icon: ClipboardCheck },
  { id: "insights", label: "Intelligence", icon: ChartNoAxesCombined },
  { id: "settings", label: "Settings", icon: Settings2 },
] as const;

export function WorkspaceApp() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [route, setPage] = useState<Page>("overview");
  const [filter, setFilter] = useState("");
  const [language, setLanguage] = useState<Language>("en-IN");
  const [assistant, setAssistant] = useState({ text: "", mic: false, planId: "", visit: 0 });
  const [more, setMore] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [help, setHelp] = useState(false);

  async function load() {
    setError("");
    try {
      const data = await api<Workspace>("/api/workspace");
      setWorkspace(data.rules?.some(rule=>rule.enabled) ? await api<Workspace>("/api/workspace",{type:"run_rules"}) : data);
      setLanguage(data.profile.language);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  useEffect(() => {
    const start = window.setTimeout(() => {
      const hash = window.location.hash.slice(1);
      const match = navigation.find(({ id }) => id === hash);
      if (match) setPage(match.id);
      void load();
    }, 0);
    return () => window.clearTimeout(start);
  }, []);

  const today = workspace?.today;
  useEffect(() => {
    if (!today) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      const current = new Date(Date.now()+330*60000).toISOString().slice(0,10);
      if (current === today || document.hidden) return;
      try {
        const next = await api<Workspace>("/api/workspace",{type:"run_rules"});
        if (!cancelled) setWorkspace(previous => previous?.today === today ? next : previous);
      } catch { /* Retry when the workspace reconnects. */ }
    },60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  },[today]);

  function open(next: Page, nextFilter = "") {
    setPage(next);
    setFilter(nextFilter);
    setMore(false);
    setNotifications(false);
    window.history.replaceState(null, "", next === "overview" ? "/" : `#${next}`);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function ask(text = "", mic = false, planId = "") {
    setAssistant((previous) => ({ text, mic, planId, visit: previous.visit + 1 }));
    open("assistant");
  }

  async function mutate(body: Record<string, unknown>) {
    const result = await api<Workspace>("/api/workspace", body);
    setWorkspace(result);
    if (["profile", "onboard", "new_demo", "reset"].includes(String(body.type))) setLanguage(result.profile.language);
    return result;
  }

  const enabled = (id:Page) => {
    if (id==="orders" || id==="stock" || id==="reconciliation") return !!workspace?.v3?.[id];
    if (id==="statements") return !!workspace?.v3?.reports;
    return true;
  };
  const page = enabled(route) ? route : "overview";
  const pageLabel = navigation.find(({ id }) => id === page)?.label ?? "Overview";
  const openTasks = workspace?.tasks.filter(({ status, date }) => status === "open" && date <= workspace.today) ?? [];
  const badge = workspace?.profile.demo ? "Demo workspace" : "Business workspace";
  const owner = workspace?.profile.owner || "Business owner";

  function go(next: Page) {
    if (next === "assistant" && page !== "assistant") ask();
    else open(next);
  }

  const navMenu = navigation.filter(({id})=>enabled(id)).map(({ id, label, icon: Icon }) => <button key={id} type="button" className={`nav-item ${page === id ? "active" : ""}`} onClick={() => go(id)} aria-current={page === id ? "page" : undefined}><Icon size={19} strokeWidth={1.8} /><span>{label}</span></button>);

  return <div className="app-shell">
    <aside className="sidebar" aria-label="Workspace">
      <button type="button" className="brand" onClick={() => go("overview")}><span className="brand-mark"><AudioLines size={24} strokeWidth={2} /></span><span>Hisaab<span className="brand-ai"> AI</span></span></button>
      <button className="business-selector" type="button" onClick={() => go("settings")}><span className="avatar company-avatar">{initials(workspace?.profile.name ?? "Utsav Corporate")}</span><span className="business-label"><strong>{workspace?.profile.name ?? "Business workspace"}</strong><small>{workspace ? badge : "Workspace"}</small></span><ChevronDown size={14} /></button>
      <nav className="main-nav" aria-label="Main navigation">{navMenu}</nav>
      <div className="sidebar-bottom">
        <button type="button" className="nav-item" onClick={() => setHelp(true)}><CircleHelp size={18} /><span>Help & shortcuts</span></button>
        <button className="owner-selector" type="button" onClick={() => go("settings")}><span className="avatar owner-avatar">{initials(owner)}</span><span><strong>{owner}</strong><small>Workspace owner</small></span><ChevronRight size={15} /></button>
      </div>
    </aside>
    <div className="shell-content">
      <header className="topbar">
        <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{pageLabel}</strong></div>
        <button type="button" className="brand mobile-brand" onClick={() => go("overview")}><span className="brand-mark"><AudioLines size={20} /></span><span>Hisaab<span className="brand-ai"> AI</span></span></button>
        <div className="topbar-controls">
          {workspace && <span className={`mode-tag ${workspace.mode === "mock" ? "demo" : "live"}`}><i /> {workspace.mode === "mock" ? "Demo mode" : "Sarvam live"}</span>}
          <label className="language-picker"><Languages size={17} /><span className="sr-only">Assistant language</span><select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>{languageOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>
          <button className="icon-button notification-button" type="button" aria-label="Notifications" onClick={() => setNotifications(true)}><Bell size={19} />{openTasks.length > 0 && <i />}</button>
        </div>
      </header>
      <main className="main-content" id="main-content">
        {!workspace ? <div className="load-shell"><div className="assistant-orb"><AudioLines size={31} /></div>{error ? <><ErrorMessage>{error}</ErrorMessage><button className="button primary" type="button" onClick={() => void load()}>Retry</button></> : <Busy>Opening your workspace…</Busy>}</div> : <>
          {page === "overview" && <Dashboard workspace={workspace} open={open} onAsk={ask} />}
          {page === "assistant" && <Assistant key={assistant.visit} workspace={workspace} language={language} initialText={assistant.text} initialPlan={assistant.planId} requestMic={assistant.mic} onWorkspace={setWorkspace} onV3={open} onIntelligence={(target) => open("insights", target)} onAutopilot={(text) => open("autopilot", text)} onCollections={(target) => open("vasooli", target)} onDocuments={() => open("documents")} />}
          {page === "autopilot" && <Autopilot key={filter} workspace={workspace} initialText={filter} mutate={mutate} open={open} />}
          {page === "orders" && <Orders key={filter} workspace={workspace} initialText={filter} mutate={mutate} open={open} />}
          {page === "statements" && <Statements key={filter} workspace={workspace} initialText={filter} open={open} />}
          {page === "stock" && <Stock key={filter} workspace={workspace} initialText={filter} mutate={mutate} open={open} />}
          {page === "reconciliation" && <Reconciliation key={filter} workspace={workspace} initialText={filter} mutate={mutate} open={open} />}
          {page === "vasooli" && <Vasooli key={filter} workspace={workspace} language={language} filter={filter} mutate={mutate} />}
          {page === "ledger" && <Ledger key={filter} open={open} workspace={workspace} filter={filter} mutate={mutate} onAsk={ask} />}
          {page === "customers" && <Contacts key={`customers-${filter}`} workspace={workspace} kind="customer" open={open} onCollect={(id) => open("vasooli", id)} filter={filter} mutate={mutate} onAsk={ask} />}
          {page === "suppliers" && <Contacts key={`suppliers-${filter}`} workspace={workspace} kind="supplier" filter={filter} mutate={mutate} onAsk={ask} />}
          {page === "tasks" && <Tasks key={filter} workspace={workspace} filter={filter} mutate={mutate} onReview={(planId) => ask("", false, planId)} />}
          {page === "documents" && <Documents key={filter} initialText={filter} workspace={workspace} language={language} onWorkspace={setWorkspace} />}
          {page === "insights" && <Intelligence key={filter} initialText={filter} workspace={workspace} open={open} onAsk={ask} mutate={mutate} />}
          {page === "settings" && <Settings workspace={workspace} mutate={mutate} onWorkspaceSwitch={() => go("overview")} />}
        </>}
      </main>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <button type="button" aria-current={page === "overview" ? "page" : undefined} onClick={() => go("overview")}><LayoutDashboard size={20} /> Home</button>
      <button type="button" aria-current={page === "ledger" ? "page" : undefined} onClick={() => go("ledger")}><Wallet size={20} /> Ledger</button>
      <button type="button" className="mobile-speak" aria-current={page === "assistant" ? "page" : undefined} onClick={() => ask(undefined, true)}><span><Mic size={21} /></span> Speak</button>
      <button type="button" aria-current={page === "tasks" ? "page" : undefined} onClick={() => go("tasks")}><ClipboardCheck size={20} /> Tasks</button>
      <button type="button" aria-label="More pages" onClick={() => setMore(true)}><Menu size={21} /> More</button>
    </nav>
    {more && <Modal title="Workspace navigation" onClose={() => setMore(false)}><nav className="main-nav" aria-label="More workspace pages">{navMenu}</nav></Modal>}
    {notifications && <Modal title="Notifications" onClose={() => setNotifications(false)}><div className="stack">{openTasks.length ? openTasks.slice(0, 12).map((task) => <button key={task.id} className="notification-row" type="button" onClick={() => open("tasks", task.id)}><span><strong>{task.title}</strong><small>{dateLabel(task.date)}{task.time ? ` · ${task.time} IST` : ""}</small></span><ChevronRight size={16} /></button>) : <p>No reminders are due.</p>}</div></Modal>}
    {help && <Modal title="Help & shortcuts" onClose={() => setHelp(false)}><div className="stack"><p>Open Ask Hisaab to record a voice note, upload audio, or type a business instruction.</p><p><kbd>Enter</kbd> sends your message. <kbd>Shift</kbd> + <kbd>Enter</kbd> starts a new line.</p><p>Reminders appear in Tasks and Notifications while you’re using the workspace.</p><button className="button secondary" type="button" onClick={() => { setHelp(false); ask(); }}><AudioLines size={17} /> Open assistant</button></div></Modal>}
  </div>;
}
