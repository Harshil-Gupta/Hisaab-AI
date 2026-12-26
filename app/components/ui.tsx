"use client";

import { AlertCircle, ArrowDownLeft, ArrowUpRight, Banknote, CalendarDays, CircleCheck, ClipboardList, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { Action, Language, Workspace } from "../../lib/contracts";
import { formatMoney } from "../../lib/contracts";

export const languageOptions: { value: Language; label: string; speech: string }[] = [
  { value: "en-IN", label: "English", speech: "en-IN" },
  { value: "hi-IN", label: "हिन्दी", speech: "hi-IN" },
  { value: "hinglish", label: "Hinglish", speech: "hi-IN" },
  { value: "kn-IN", label: "ಕನ್ನಡ", speech: "kn-IN" },
];

export const actionLabels: Record<Action["type"], string> = {
  sale: "Record sale", payment: "Record payment", expense: "Record expense", reminder: "Set reminder", purchase_request: "Draft purchase request",
};

export const actionIcons = { sale: ArrowUpRight, payment: ArrowDownLeft, expense: Banknote, reminder: CalendarDays, purchase_request: ClipboardList };

export function actionDetail(action: Action, workspace: Workspace): string {
  switch (action.type) {
    case "sale": {
      const customer = workspace.customers.find(({ id }) => id === action.customerId)?.name ?? "Customer";
      return `${customer} · ${action.quantity} × ${action.item} · ${formatMoney(action.amountPaise)}${action.dueDate ? ` · due ${dateLabel(action.dueDate)}` : ""}`;
    }
    case "payment": {
      const sale = workspace.sales.find(({ id }) => id === action.saleId);
      return `${formatMoney(action.amountPaise)} · ${sale?.reference ?? "applied to this sale"}`;
    }
    case "expense": return `${action.description} · ${action.category} · ${formatMoney(action.amountPaise)}`;
    case "reminder": return `${action.title} · ${dateLabel(action.date)}${action.time ? ` at ${action.time} IST` : ""}${action.repeat === "weekly" ? " · every week" : ""}`;
    case "purchase_request": {
      const supplier = workspace.suppliers.find(({ id }) => id === action.supplierId)?.name;
      return `${action.quantity} × ${action.item} · ${supplier ?? "supplier to be selected"}`;
    }
  }
}

export async function api<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch(path, body === undefined ? { cache: "no-store" } : {
    method,
    headers: multipart ? undefined : { "Content-Type": "application/json" },
    body: multipart ? body : JSON.stringify(body),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (data && typeof data === "object" && "error" in data && typeof data.error === "string") throw new Error(data.error);
    throw new Error("That request could not be completed. Please try again.");
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

export function dateLabel(date: string, full = false): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: full ? "numeric" : undefined, timeZone: "Asia/Kolkata" }).format(new Date(`${date.slice(0, 10)}T00:00:00+05:30`));
}

export function shiftDate(date: string, days: number): string {
  const point = new Date(`${date}T12:00:00Z`);
  point.setUTCDate(point.getUTCDate() + days);
  return point.toISOString().slice(0, 10);
}

export function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]?.toUpperCase()).join("") || "U";
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="modal" aria-label={title} onCancel={onClose} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="modal-inner">
      <div className="panel-heading"><h2>{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></div>
      {children}
    </div>
  </dialog>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><ClipboardList size={23} strokeWidth={1.6} /><p>{children}</p></div>;
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return <div className="notice error" role="alert"><AlertCircle size={17} /> <span>{children}</span></div>;
}

export function SuccessMessage({ children }: { children: ReactNode }) {
  return <div className="notice success" role="status"><CircleCheck size={17} /> <span>{children}</span></div>;
}

export function Busy({ children = "Loading…" }: { children?: ReactNode }) {
  return <div className="busy" role="status"><LoaderCircle className="spinner" size={19} /> {children}</div>;
}
