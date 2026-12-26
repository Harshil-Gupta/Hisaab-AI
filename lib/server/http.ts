import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { ProviderError, providerMode } from "@/lib/server/ai";
import { createWorkspace, getWorkspace, StoreError, workspaceExists } from "@/lib/server/store";

const sessionCookie = "hisaab_workspace";
const sessionId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function json<T>(body: T, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function endpoint(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof HttpError || error instanceof StoreError) {
      return json({ error: error.message }, error.status);
    }
    if (error instanceof ZodError) return json({ error: "Check the required fields and try again." }, 400);
    if (error instanceof ProviderError) {
      return json({ error: error.message }, error.status);
    }
    console.error("Hisaab request failed", error instanceof Error ? error.name : typeof error);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}

export async function existingSession(request: NextRequest): Promise<string | null> {
  const id = request.cookies.get(sessionCookie)?.value;
  return id && sessionId.test(id) && await workspaceExists(id) ? id : null;
}

export async function requireSession(request: NextRequest): Promise<string> {
  const id = await existingSession(request);
  if (!id) throw new HttpError(401, "Open the workspace to start a session.");
  return id;
}

export async function newSession(demo: boolean): Promise<string> {
  const id = randomUUID();
  await createWorkspace(id, demo);
  return id;
}

export function writeSession<T>(response: NextResponse<T>, request: NextRequest, id: string) {
  response.cookies.set(sessionCookie, id, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "strict",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return response;
}

export async function workspace(id: string) {
  return { ...await getWorkspace(id), mode: providerMode() };
}

export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const host = request.headers.get("host");
  const expected = process.env.HISAAB_ORIGIN || (host ? `${request.nextUrl.protocol}//${host}` : request.nextUrl.origin);
  if ((origin && origin !== expected) || fetchSite === "cross-site") {
    throw new HttpError(403, "Requests must come from this workspace.");
  }
}

async function boundedBody(request: Request, maxBytes: number) {
  const length = Number(request.headers.get("content-length"));
  if (length > maxBytes) throw new HttpError(413, "This upload is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "The request body is missing.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "This upload is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export async function readJson(request: Request, maxBytes = 32_768): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new HttpError(415, "Send a JSON request.");
  }
  const body = await boundedBody(request, maxBytes);
  try {
    return JSON.parse(body.toString("utf8")) as unknown;
  } catch {
    throw new HttpError(400, "The request contains invalid JSON.");
  }
}

export async function readUpload(request: Request, maxBytes: number) {
  const type = request.headers.get("content-type");
  if (!type?.startsWith("multipart/form-data")) throw new HttpError(415, "Select a file to upload.");
  const body = await boundedBody(request, maxBytes + 16_384);
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(body), { headers: { "Content-Type": type } }).formData();
  } catch {
    throw new HttpError(400, "The file upload could not be read.");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new HttpError(400, "Select a nonempty file.");
  if (file.size > maxBytes) throw new HttpError(413, "This upload is too large.");
  return { file, form };
}
