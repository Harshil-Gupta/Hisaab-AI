"use client";

import { useRef, useState, type FormEvent } from "react";
import { formatMoney, type Purchase, type Workspace } from "../../lib/contracts";
import type { Mutate } from "./data-pages";
import { ErrorMessage, errorMessage, Modal } from "./ui";

export type FinanceAction =
  | { kind: "purchase"; supplierId?: string }
  | { kind: "supplier_payment"; purchase: Purchase }
  | { kind: "adjust"; recordType: "sale" | "payment" | "expense"; id: string; label: string; value: number };

export function parsePaise(value: FormDataEntryValue | null) {
  const number = /^(\d{1,11})(?:\.(\d{1,2}))?$/.exec(String(value ?? "").trim());
  if (!number) throw new Error("Enter a rupee amount with up to two decimal places.");
  const paise = Number(number[1]) * 100 + Number((number[2] ?? "").padEnd(2, "0"));
  if (paise <= 0) throw new Error("Enter an amount greater than zero.");
  return paise;
}

export function FinanceForm({ action, workspace, mutate, onClose }: { action: FinanceAction; workspace: Workspace; mutate: Mutate; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previousPayment = useRef<{ identity: string; requestId: string } | undefined>(undefined);
  const tracked = action.kind === "adjust" && action.recordType === "sale" &&
    workspace.orders?.some(order=>order.saleId===action.id && order.lines.some(line=>line.productId));
  const title = action.kind === "purchase" ? "Record supplier purchase" : action.kind === "supplier_payment" ? "Record supplier payment" : "Reverse ledger entry";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (action.kind === "purchase") {
        await mutate({ type: action.kind, confirmed: true, supplierId: values.get("supplierId"), reference: values.get("reference"), item: values.get("item"), quantity: Number(values.get("quantity")), totalPaise: parsePaise(values.get("amount")), date: values.get("date"), dueDate: values.get("dueDate") || null });
      } else if (action.kind === "supplier_payment") {
        const amountPaise = parsePaise(values.get("amount"));
        if (amountPaise > action.purchase.totalPaise - action.purchase.paidPaise) throw new Error("Payment exceeds the open balance for this purchase.");
        const date = values.get("date");
        const identity = `${action.purchase.id}:${amountPaise}:${date}`;
        if (previousPayment.current?.identity !== identity) previousPayment.current = { identity, requestId: crypto.randomUUID() };
        await mutate({ type: action.kind, confirmed: true, amountPaise, purchaseId: action.purchase.id, date, requestId: previousPayment.current.requestId });
      } else {
        await mutate({ type: action.kind, confirmed: true, recordId: action.id, recordType: action.recordType, reason: values.get("reason"),
          stockDecision:tracked ? values.get("stockDecision") : undefined });
      }
      onClose();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <Modal title={title} onClose={onClose}><form className="stack form-stack" onSubmit={(event) => void submit(event)}>
    {action.kind === "purchase" && <div className="field-grid">
      <label>Supplier<select name="supplierId" defaultValue={action.supplierId ?? ""} required><option value="">Select a supplier</option>{workspace.suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></label><label>Purchase reference<input name="reference" required maxLength={120} /></label>
      <label>Item<input name="item" required maxLength={120} /></label><label>Quantity<input name="quantity" type="number" required min={1} max={1_000_000} defaultValue={1} /></label>
      <label>Purchase total (₹)<input name="amount" inputMode="decimal" required /></label><label>Purchase date<input name="date" type="date" required defaultValue={workspace.today} /></label><label>Due date<input name="dueDate" type="date" /></label>
    </div>}
    {action.kind === "supplier_payment" && <><div className="contact-summary"><span><small>Available balance on {action.purchase.reference}</small><strong>{formatMoney(action.purchase.totalPaise - action.purchase.paidPaise)}</strong></span></div>
      <div className="field-grid"><label>Payment amount (₹)<input name="amount" inputMode="decimal" required /></label><label>Payment date<input name="date" type="date" required defaultValue={workspace.today} /></label></div>
    </>}
    {action.kind === "adjust" && <><p>Reverse {action.label} for <strong>{formatMoney(action.value)}</strong>. This preserves the original entry in the ledger history.</p><label>Reason<input name="reason" required maxLength={200} /></label></>}
    {tracked && <label>Goods returned<select required name="stockDecision" defaultValue="">
      <option disabled value="">Select what happened to the goods</option>
      <option value="return">All returned · restore stock</option>
      <option value="no_return">None returned · keep stock unchanged</option>
    </select></label>}
    <label className="financial-confirm"><input type="checkbox" required /> I confirm this ledger change.</label>
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <button type="submit" className={`button ${action.kind === "adjust" ? "danger-button" : "primary"}`} disabled={busy}>{busy ? "Saving…" : title}</button>
  </form></Modal>;
}
