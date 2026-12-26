import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { invoiceSchema, type DocumentRecord, type DocumentReply } from "@/lib/contracts";
import { demoInvoice, extractInvoice } from "@/lib/server/ai";
import { endpoint, HttpError, json, readJson, readUpload, requireSession, sameOrigin, workspace } from "@/lib/server/http";
import { reconcile } from "@/lib/server/reconciliation";
import { saveDocument } from "@/lib/server/store";

const patchBody = z.object({ id: z.string().min(1).max(100), invoice: invoiceSchema });
const sampleId = "sample-packcraft-invoice";

export function GET(request: NextRequest) {
  return endpoint(async () => {
    const businessId = await requireSession(request);
    const id = request.nextUrl.searchParams.get("id");
    const data = await workspace(businessId);
    const document = data.documents.find((entry) => entry.id === id);
    if (!document) throw new HttpError(404, "This document was not found.");
    return json<DocumentReply>({ document, findings: reconcile(document, data), workspace: data });
  });
}

export function POST(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    const data = await workspace(id);
    const sample = request.headers.get("content-type")?.startsWith("application/json");
    let document: DocumentRecord;
    if (sample) {
      z.object({ sample: z.literal(true) }).parse(await readJson(request));
      if (!data.profile.demo) throw new HttpError(403, "The synthetic invoice is available in a demo workspace.");
      document = data.documents.find((entry) => entry.id === sampleId) ?? {
        id: sampleId, name: "PackCraft sample invoice", invoice: invoiceSchema.parse(demoInvoice),
        createdAt: new Date().toISOString(), reviewed: false, source: "mock",
      };
    } else {
      const { file } = await readUpload(request, 3 * 1024 * 1024);
      const upload = await validatedFile(file, data.mode === "mock");
      const invoice = invoiceSchema.parse(await extractInvoice(upload));
      document = { id: randomUUID(), name: upload.name, invoice, createdAt: new Date().toISOString(), reviewed: false, source: data.mode };
    }
    await saveDocument(id, document);
    const snapshot = await workspace(id);
    return json<DocumentReply>({ document, findings: reconcile(document, snapshot), workspace: snapshot });
  });
}

export function PATCH(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const businessId = await requireSession(request);
    const { id, invoice } = patchBody.parse(await readJson(request, 96_000));
    const data = await workspace(businessId);
    const existing = data.documents.find((entry) => entry.id === id);
    if (!existing) throw new HttpError(404, "This document was not found.");
    const document: DocumentRecord = { ...existing, reviewed: true, invoice };
    await saveDocument(businessId, document);
    const snapshot = await workspace(businessId);
    return json<DocumentReply>({ document, findings: reconcile(document, snapshot), workspace: snapshot });
  });
}

async function validatedFile(file: File, mock: boolean) {
  const header = Buffer.from(await file.slice(0, 12).arrayBuffer());
  let type: string | undefined;
  if (header.toString("ascii", 0, 5) === "%PDF-") type = "application/pdf";
  if (header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) type = "image/png";
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) type = "image/jpeg";
  if (mock && file.name.toLowerCase().endsWith(".json")) type = "application/json";
  if (!type) throw new HttpError(415, "Choose a PDF, PNG or JPEG invoice.");
  const name = file.name.split(/[\\/]/).at(-1)?.replace(/\p{Cc}/gu, "").slice(0, 160) || "Invoice";
  return new File([file], name, { type });
}
