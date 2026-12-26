import { z } from "zod";

const API = "https://api.sarvam.ai";
const pause = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export class ProviderError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message);
    this.name = "ProviderError";
  }
}

type Capability = "transcription" | "planning" | "speech" | "document" | "translation";
type Usage = { requests: number; successes: number; failures: number; estimatedPaise: number; latencyMs: number; inputTokens: number; outputTokens: number };

const state = { day: "", recent: [] as number[], usage: new Map<Capability, Usage>() };
const newUsage = (): Usage => ({ requests: 0, successes: 0, failures: 0, estimatedPaise: 0, latencyMs: 0, inputTokens: 0, outputTokens: 0 });

function integerLimit(name: string, fallback: number) {
  const value = process.env[name];
  if (!value?.trim()) return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}

function refreshUsage() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format();
  if (today !== state.day) {
    state.day = today;
    state.usage.clear();
  }
  state.recent = state.recent.filter((time) => Date.now() - time < 60_000);
}

export function providerUsage() {
  refreshUsage();
  return { date: state.day, capabilities: Object.fromEntries(Array.from(state.usage, ([capability, usage]) => [capability, { ...usage }])), estimatedBudgetPaise: integerLimit("AI_DAILY_BUDGET_PAISE", 2000), requestsPerMinute: integerLimit("AI_REQUESTS_PER_MINUTE", 20) };
}

type ResultUsage = { estimatedPaise?: number; inputTokens?: number; outputTokens?: number };

export async function meter<T>(capability: Capability, estimatedPaise: number, operation: (applyUsage: (usage: ResultUsage) => void) => Promise<T>): Promise<T> {
  refreshUsage();
  const reserved = [...state.usage.values()].reduce((total, item) => total + item.estimatedPaise, 0);
  if (reserved + estimatedPaise > integerLimit("AI_DAILY_BUDGET_PAISE", 2000)) {
    throw new ProviderError("The configured daily Sarvam usage estimate has reached its limit.", 429);
  }
  if (state.recent.length >= integerLimit("AI_REQUESTS_PER_MINUTE", 20)) {
    throw new ProviderError("Too many Sarvam requests. Try again in a minute.", 429);
  }
  const start = Date.now();
  state.recent.push(start);
  const usage = state.usage.get(capability) ?? newUsage();
  state.usage.set(capability, usage);
  usage.requests += 1;
  usage.estimatedPaise += estimatedPaise;
  try {
    const result = await operation((measured) => {
      usage.estimatedPaise += (measured.estimatedPaise ?? estimatedPaise) - estimatedPaise;
      usage.inputTokens += measured.inputTokens ?? 0;
      usage.outputTokens += measured.outputTokens ?? 0;
    });
    usage.successes += 1;
    return result;
  } catch (error) {
    usage.failures += 1;
    throw error;
  } finally {
    usage.latencyMs += Date.now() - start;
  }
}

function safeStatus(status: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError("Sarvam rejected the server credentials or denied access to this feature.", 503);
  if (status === 402) return new ProviderError("This Sarvam account has insufficient credits.", 503);
  if (status === 429) return new ProviderError("Sarvam rate-limited this request. Try again shortly.", 429);
  if (status === 400 || status === 413 || status === 422) return new ProviderError("Sarvam could not process the input. Check the content and file limits.", 422);
  return new ProviderError("Sarvam could not complete the request. Try again shortly.");
}

export async function sarvam<T>(path: string, schema: z.ZodType<T>, options: { body?: object | FormData; timeout?: number; requestId?: string; retry?: boolean } = {}): Promise<T> {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) throw new ProviderError("Set SARVAM_API_KEY on the server to use the Sarvam provider.", 503);

  const { body, timeout = 15_000, requestId, retry = !body } = options;
  const headers = new Headers({ "api-subscription-key": key, accept: "application/json" });
  if (requestId) headers.set("Idempotency-Key", requestId);
  if (body && !(body instanceof FormData)) headers.set("content-type", "application/json");

  const attempts = retry ? 2 : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(`${API}${path}`, {
        method: body ? "POST" : "GET", body: body instanceof FormData ? body : body && JSON.stringify(body),
        headers, signal: AbortSignal.timeout(timeout), cache: "no-store", redirect: "error",
      });
    } catch {
      if (attempt + 1 < attempts) {
        await pause(350);
        continue;
      }
      throw new ProviderError("Sarvam could not be reached or the request timed out.", 503);
    }

    if (!response.ok) {
      if (attempt + 1 < attempts && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        await pause(350);
        continue;
      }
      await response.body?.cancel();
      throw safeStatus(response.status);
    }
    const json: unknown = await response.json().catch(() => null);
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ProviderError("Sarvam returned a response this app could not read.");
    return parsed.data;
  }
  throw new ProviderError("Sarvam did not complete the request.");
}
