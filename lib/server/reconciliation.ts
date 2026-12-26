import { formatMoney, type DocumentRecord, type Finding, type Workspace } from "@/lib/contracts";

function normalize(value: string) {
  return value.toLocaleLowerCase("en-IN").replace(/[^\p{L}\p{N}]/gu, "");
}

export function reconcile(document: DocumentRecord, workspace: Pick<Workspace, "suppliers" | "purchases" | "documents">): Finding[] {
  const { invoice } = document;
  const findings: Finding[] = [];
  const warn = (title: string, detail: string) => findings.push({ severity: "warning", title, detail });
  const info = (title: string, detail: string) => findings.push({ severity: "info", title, detail });

  const missing = [["invoice number", invoice.number], ["supplier", invoice.supplier], ["invoice date", invoice.issueDate], ["total", invoice.totalPaise]].filter(([, value]) => !value).map(([label]) => label);
  if (missing.length) warn("Fields need review", `Missing ${missing.join(", ")}. Verify against the source document.`);
  if (invoice.issueDate && invoice.dueDate && invoice.dueDate < invoice.issueDate) {
    warn("Due date precedes invoice date", `Due ${invoice.dueDate}, issued ${invoice.issueDate}.`);
  }

  for (const line of invoice.lines) {
    if (line.quantity !== null && Number.isSafeInteger(line.quantity) && line.unitPaise !== null && line.totalPaise !== null) {
      const expected = BigInt(line.quantity) * BigInt(line.unitPaise);
      if (expected !== BigInt(line.totalPaise)) warn("Line total differs", `${line.item}: ${line.quantity} × ${formatMoney(line.unitPaise)} does not equal ${formatMoney(line.totalPaise)}.`);
    }
  }

  if (invoice.lines.length && invoice.lines.every((line) => line.totalPaise !== null) && invoice.totalPaise !== null) {
    const calculated = invoice.lines.reduce((total, line) => total + (line.totalPaise ?? 0), 0) + (invoice.taxPaise ?? 0) - (invoice.discountPaise ?? 0);
    if (calculated !== invoice.totalPaise) warn("Invoice total differs", `Line totals, tax and discount sum to ${formatMoney(calculated)}. The invoice total is ${formatMoney(invoice.totalPaise)}.`);
  }

  const supplier = invoice.supplier && workspace.suppliers.find((entry) => normalize(entry.name) === normalize(invoice.supplier ?? ""));
  const candidates = workspace.purchases.filter((purchase) => purchase.supplierId === (supplier && supplier.id));
  const reference = invoice.purchaseOrder && normalize(invoice.purchaseOrder);
  let purchase = reference ? workspace.purchases.find((entry) => normalize(entry.reference) === reference) : undefined;
  if (purchase && supplier && supplier.id !== purchase.supplierId) {
    warn("Supplier differs from purchase order", `Check the supplier on ${purchase.reference} before accepting this match.`);
  }
  if (!purchase && !reference) {
    const matches = candidates.filter((entry) => invoice.lines.some((line) => normalize(line.item) === normalize(entry.item) && line.quantity === entry.quantity)
      && (!invoice.issueDate || daysBetween(entry.date, invoice.issueDate) <= 60));
    if (matches.length === 1) purchase = matches[0];
    if (matches.length > 1) info("Multiple possible purchase orders", "Add the purchase order reference to narrow the match.");
  }
  if (reference && !purchase) info("Purchase order not found", `No purchase order matches ${invoice.purchaseOrder}.`);
  if (purchase && invoice.totalPaise !== null) {
    const delta = invoice.totalPaise - purchase.totalPaise;
    if (delta) {
      warn(`Potential price discrepancy of ${formatMoney(Math.abs(delta))}`, `${purchase.reference} lists ${purchase.quantity} ${purchase.item} for ${formatMoney(purchase.totalPaise)}. The invoice lists ${formatMoney(invoice.totalPaise)}.`);
    } else {
      info("Purchase order total matches", `${purchase.reference} and the invoice both total ${formatMoney(invoice.totalPaise)}.`);
    }
  }

  const duplicate = workspace.documents.find((entry) => entry.id !== document.id && invoice.number && entry.invoice.number
    && normalize(entry.invoice.number) === normalize(invoice.number)
    && normalize(entry.invoice.supplier ?? "") === normalize(invoice.supplier ?? ""));
  if (duplicate) warn("Possible duplicate invoice", `${duplicate.name} uses the same supplier and invoice number.`);
  return findings;
}

function daysBetween(first: string, second: string) {
  return Math.abs(Date.parse(first) - Date.parse(second)) / 86_400_000;
}
