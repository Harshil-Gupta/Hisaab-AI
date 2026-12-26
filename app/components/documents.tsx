"use client";

import { ArrowDownToLine, ArrowUpRight, CircleAlert, FileText, Languages, Plus, Upload, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { DocumentReply, Invoice, Language, Workspace } from "../../lib/contracts";
import { formatMoney, invoiceSchema } from "../../lib/contracts";
import { api, Busy, dateLabel, Empty, ErrorMessage, errorMessage, SuccessMessage } from "./ui";

const samplePdf = "/samples/packcraft-invoice.pdf";
const maxFileSize = 3 * 1024 * 1024;

function amountText(amount: number | null): string {
  return amount === null ? "" : (amount / 100).toFixed(2);
}

function parseAmount(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const found = /^(\d{1,11})(?:\.(\d{1,2}))?$/.exec(text);
  if (!found) throw new Error("Use nonnegative rupee amounts with up to two decimal places.");
  return Number(found[1]) * 100 + Number((found[2] ?? "").padEnd(2, "0"));
}

export function Documents({ workspace, language, onWorkspace, initialText }: { workspace: Workspace; language: Language; onWorkspace: (workspace: Workspace) => void; initialText?: string }) {
  const [selected, setSelected] = useState<DocumentReply | null>(null);
  const [currentSource, setCurrentSource] = useState<{ documentId: string; url: string; type: string } | null>(null);
  const [editId, setEditId] = useState(0);
  const [lines, setLines] = useState<Invoice["lines"]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(initialText ? "Opening document review…" : "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const sourceUrl = useRef("");

  useEffect(() => () => { if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current); }, []);

  useEffect(() => {
    if (!initialText) return;
    let active=true;
    api<DocumentReply>(`/api/documents?id=${encodeURIComponent(initialText)}`)
      .then(reply => {
        if (!active) return;
        setSelected(reply);
        setLines(reply.document.invoice.lines);
      })
      .catch(reason => {if (active) setError(errorMessage(reason));})
      .finally(()=>{if (active) setBusy("");});
    return ()=>{active=false;};
  },[initialText]);

  function load(reply: DocumentReply) {
    setSelected(reply);
    setLines(reply.document.invoice.lines);
    setEditId((value) => value + 1);
    setDraft("");
    onWorkspace(reply.workspace);
  }

  async function extract(file?: File) {
    setError(""); setSaved(false);
    if (file && file.size > maxFileSize) { setError("Choose a file that is 3 MB or smaller."); return; }
    setBusy("Extracting invoice details…");
    try {
      const form = new FormData();
      if (file) form.append("file", file);
      const reply = await api<DocumentReply>("/api/documents", file ? form : { sample: true });
      if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
      sourceUrl.current = file ? URL.createObjectURL(file) : "";
      setCurrentSource({ documentId: reply.document.id, url: sourceUrl.current || samplePdf, type: file?.type ?? "application/pdf" });
      load(reply);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(""); }
  }

  async function open(id: string) {
    setError(""); setSaved(false); setBusy("Opening document review…");
    try { load(await api<DocumentReply>(`/api/documents?id=${encodeURIComponent(id)}`)); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(""); }
  }

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setError(""); setSaved(false); setBusy("Saving invoice review…");
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim() || null;
    try {
      const values = {
        number: field("number"), supplier: field("supplier"), customer: field("customer"), issueDate: field("issueDate"), dueDate: field("dueDate"), purchaseOrder: field("purchaseOrder"), payment: field("payment"),
        totalPaise: parseAmount(form.get("totalPaise")), taxPaise: parseAmount(form.get("taxPaise")), discountPaise: parseAmount(form.get("discountPaise")),
        lines,
      };
      const parsed = invoiceSchema.safeParse(values);
      if (!parsed.success) throw new Error("Check the dates, line items and invoice amounts before saving.");
      load(await api<DocumentReply>("/api/documents", { id: selected.document.id, invoice: parsed.data }, "PATCH"));
      setSaved(true);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(""); }
  }

  async function draftClarification() {
    if (!selected) return;
    const { invoice } = selected.document;
    const findings = selected.findings.filter(({ severity }) => severity === "warning").map(({ detail }) => detail).join(" ");
    const message = `Hello${invoice.supplier ? ` ${invoice.supplier}` : ""}, could you please check invoice ${invoice.number ?? "in our records"}? ${findings} Please confirm the correct details. Thank you.`;
    setError("");
    if (language === "en-IN") { setDraft(message); return; }
    setBusy("Translating draft…");
    try { setDraft((await api<{ text: string }>("/api/translate", { text: message, language })).text); }
    catch (reason) { setDraft(message); setError(errorMessage(reason)); }
    finally { setBusy(""); }
  }

  const sampleSources: Record<string, string> = { "sample-packcraft-invoice": samplePdf, "document-demo-1": samplePdf, "document-demo-5": "/samples/brass-bloom-invoice.pdf", "document-demo-9": "/samples/packcraft-organisers-invoice.pdf" };
  const seededSource = workspace.profile.demo && selected?.document.source === "mock" ? sampleSources[selected.document.id] : undefined;
  const selectedSource = selected && currentSource?.documentId === selected.document.id ? currentSource : seededSource ? { url: seededSource, type: "application/pdf" } : null;
  const invoice = selected?.document.invoice;
  return <>
    <div className="page-head"><div><h1>Documents</h1><p>Extract invoice details and check them against the ledger.</p></div><div className="heading-actions">
      <input hidden ref={fileInput} type="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" onChange={(event) => { const file = event.target.files?.[0]; if (file) void extract(file); event.target.value = ""; }} />
      {workspace.profile.demo && <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => void extract()}>Open sample invoice</button>}
      <button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}><Upload size={17} /> Upload invoice</button>
    </div></div>
    {error && <ErrorMessage>{error}</ErrorMessage>}{busy && <Busy>{busy}</Busy>}
    {!selected && <section className="panel simple-panel"><div className="panel-heading"><div><h2>Invoice library</h2><p>PDF, JPEG or PNG · up to 3 MB{workspace.mode === "mock" ? " · use the sample invoice to try extraction" : ""}</p></div></div>
      {workspace.documents.length ? <div className="document-list">{workspace.documents.map((document) => <button className="document-row" key={document.id} type="button" onClick={() => void open(document.id)} disabled={Boolean(busy)}><span className="avatar avatar-0"><FileText size={18} /></span><span><strong>{document.name}</strong><small>{document.invoice.supplier ?? "Supplier unconfirmed"} · {dateLabel(document.createdAt)}</small></span><span className={`pill ${document.reviewed ? "green" : "amber"}`}>{document.reviewed ? "Reviewed" : "Needs review"}</span><ArrowUpRight size={16} /></button>)}</div> : <Empty>Upload a document or open the synthetic sample invoice.</Empty>}
    </section>}
    {selected && invoice && <>
      <div className="section-heading"><button type="button" className="text-button" onClick={() => { setSelected(null); setError(""); setSaved(false); }}>Back to invoice library</button><span className="pill neutral">{selected.document.source === "sarvam" ? "Sarvam Document AI" : "Synthetic sample"}</span></div>
      <div className="document-grid">
        <section className="panel simple-panel preview-panel"><div className="panel-heading"><div><h2>Original document</h2><p>{selected.document.name}</p></div>{selectedSource && <a href={selectedSource.url} aria-label="Open original document" title="Open original document" className="icon-button" rel="noreferrer" target="_blank"><ArrowDownToLine size={18} /></a>}</div>
          {selectedSource ? selectedSource.type.startsWith("image/") ? <div className="document-preview-image"><Image src={selectedSource.url} alt="Original invoice" width={900} height={650} unoptimized /></div> : <iframe title="Original invoice PDF" className="document-preview" sandbox={selectedSource.url.startsWith("blob:") ? "" : undefined} src={selectedSource.url} /> : <Empty>The source file is available during the original upload session.</Empty>}
        </section>
        <section className="panel simple-panel"><div className="panel-heading"><div><h2>Review fields</h2><p>{invoice.totalPaise === null ? "Total needs review" : `Extracted total ${formatMoney(invoice.totalPaise)}`}</p></div></div>
          {selected.findings.map((finding, index) => <div className={`notice ${finding.severity === "warning" ? "warning" : "info"}`} key={`${finding.title}-${index}`}><CircleAlert size={17} /><div><strong>{finding.title}</strong><p>{finding.detail}</p></div></div>)}
          {selected.findings.some(({ severity }) => severity === "warning") && <button type="button" className="button secondary separated" disabled={Boolean(busy)} onClick={() => void draftClarification()}><Languages size={16} /> Draft clarification</button>}
          {draft && <label className="review-draft">Clarification draft<textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={4} /></label>}
          <form key={editId} className="stack form-stack separated" onSubmit={(event) => void review(event)}>
            <div className="field-grid"><label>Invoice number<input name="number" defaultValue={invoice.number ?? ""} maxLength={120} /></label><label>Purchase order<input name="purchaseOrder" defaultValue={invoice.purchaseOrder ?? ""} maxLength={120} /></label><label>Supplier<input name="supplier" defaultValue={invoice.supplier ?? ""} maxLength={200} /></label><label>Customer<input name="customer" defaultValue={invoice.customer ?? ""} maxLength={200} /></label><label>Issue date<input name="issueDate" type="date" defaultValue={invoice.issueDate ?? ""} /></label><label>Due date<input name="dueDate" type="date" defaultValue={invoice.dueDate ?? ""} /></label><label>Total amount (₹)<input name="totalPaise" inputMode="decimal" defaultValue={amountText(invoice.totalPaise)} /></label><label>Tax amount (₹)<input name="taxPaise" inputMode="decimal" defaultValue={amountText(invoice.taxPaise)} /></label><label>Discount (₹)<input name="discountPaise" inputMode="decimal" defaultValue={amountText(invoice.discountPaise)} /></label><label>Payment details<input name="payment" defaultValue={invoice.payment ?? ""} maxLength={300} /></label></div>
            <fieldset className="line-fields"><legend>Line items</legend>{lines.map((line, index) => <div className="invoice-line" key={index}><label>Item<input value={line.item} required maxLength={200} onChange={(event) => { const item = event.target.value; setLines((old) => old.map((row, i) => i === index ? { ...row, item } : row)); }} /></label><label>Quantity<input type="number" min="0.01" step="any" value={line.quantity ?? ""} onChange={(event) => { const quantity = event.target.valueAsNumber; setLines((old) => old.map((row, i) => i === index ? { ...row, quantity: isNaN(quantity) ? null : quantity } : row)); }} /></label><LineMoney label="Unit price (₹)" value={line.unitPaise} onChange={(unitPaise) => setLines((old) => old.map((row, i) => i === index ? { ...row, unitPaise } : row))} /><LineMoney label="Line total (₹)" value={line.totalPaise} onChange={(totalPaise) => setLines((old) => old.map((row, i) => i === index ? { ...row, totalPaise } : row))} /><button className="icon-button" type="button" aria-label={`Remove line ${index + 1}`} onClick={() => setLines((old) => old.filter((_, i) => i !== index))}><X size={16} /></button></div>)}
              <button type="button" className="text-button" disabled={lines.length >= 100} onClick={() => setLines((old) => [...old, { item: "", quantity: null, unitPaise: null, totalPaise: null }])}><Plus size={15} /> Add line</button>
            </fieldset>
            {saved && <SuccessMessage>Invoice review saved.</SuccessMessage>}
            <button type="submit" className="button primary" disabled={Boolean(busy)}>Save reviewed invoice</button>
          </form>
        </section>
      </div>
    </>}
  </>;
}

function LineMoney({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(amountText(value));
  return <label>{label}<input inputMode="decimal" value={text} pattern="[0-9]+(\.[0-9]{1,2})?" onChange={(event) => {
    const next = event.target.value;
    setText(next);
    try { onChange(parseAmount(next)); } catch { /* Invalid input stays visible for browser validation. */ }
  }} /></label>;
}
