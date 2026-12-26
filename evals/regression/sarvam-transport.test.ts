import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { liveSpeak, liveTranscribe, liveTranslate } from "../../lib/server/ai/media";
import { meter, providerUsage, sarvam } from "../../lib/server/ai/transport";

const receipt = z.object({ value: z.string() });

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", "stubbed-local-test-key");
  vi.stubEnv("AI_REQUESTS_PER_MINUTE", "9999");
  vi.stubEnv("AI_DAILY_BUDGET_PAISE", "999999");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Sarvam request adapter", () => {
  it("does not retry non-idempotent POST after a provider failure", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(sarvam("/example", receipt, { body: { data: "test" } })).rejects.toMatchObject({ status: 502 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retries an idempotent read once on a transient failure", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json({ value: "ready" }));
    vi.stubGlobal("fetch", fetcher);
    await expect(sarvam("/example", receipt)).resolves.toEqual({ value: "ready" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps upstream authentication body and credentials out of the application error", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ detail: "upstream confidential information" }, { status: 403 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(sarvam("/example", receipt)).rejects.toMatchObject({ status: 503, message: "Sarvam rejected the server credentials or denied access to this feature." });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("fails safely when the provider omits expected response fields", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ unrelated: [] })));
    await expect(sarvam("/example", receipt)).rejects.toMatchObject({ status: 502, message: expect.stringContaining("could not read") });
  });

  it("blocks invalid audio input before making a remote request", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(liveTranscribe(new File(["not audio"], "fake.png", { type: "image/png" }), "en-IN")).rejects.toMatchObject({ status: 422 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends Hinglish audio to Saaras codemix with automatic language detection", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ transcript: "Payment मिला", language_code: "hi-IN" }));
    vi.stubGlobal("fetch", fetcher);
    const file = new File([new Uint8Array([1, 2, 3])], "voice.webm", { type: "audio/webm" });
    await expect(liveTranscribe(file, "hinglish")).resolves.toEqual({ transcript: "Payment मिला", language: "hi-IN" });
    const [url, { body }] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/speech-to-text");
    expect(body.get("file").name).toBe("voice.webm");
    expect(body.get("language_code")).toBe("unknown");
    expect(body.get("mode")).toBe("codemix");
  });

  it("replays cached identical spoken summaries without a second call", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ audios: ["YQ=="] }));
    vi.stubGlobal("fetch", fetcher);
    const text = "Safe replay check ₹450, invoice PCS-9.";
    const first = await liveSpeak(text, "hi-IN");
    await expect(liveSpeak(text, "hi-IN")).resolves.toEqual(first);
    expect(first.mimeType).toBe("audio/mpeg");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("restores protected reference, amount and party name in a translation", async () => {
    const fetcher = vi.fn().mockImplementation(async (_url, options) => {
      const { input } = JSON.parse(options.body);
      return Response.json({ translated_text: input.replace("Please pay", "कृपया भुगतान करें") });
    });
    vi.stubGlobal("fetch", fetcher);
    await expect(liveTranslate("Sharma Enterprises: Please pay ₹8,000 for INV-118.", "hi-IN", ["Sharma Enterprises"])).resolves.toBe("Sharma Enterprises: कृपया भुगतान करें ₹8,000 for INV-118.");
    const [, { body }] = fetcher.mock.calls[0];
    expect(JSON.parse(body).input).not.toContain("₹8,000");
  });

  it("rejects translated content if a reference or amount was dropped", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ translated_text: "कृपया भुगतान करें" })));
    await expect(liveTranslate("Please pay ₹8,000", "hi-IN")).rejects.toMatchObject({ message: expect.stringContaining("did not preserve") });
  });

  it("checks the configured request and spending caps before billing", async () => {
    const operation = vi.fn();
    vi.stubEnv("AI_DAILY_BUDGET_PAISE", "0");
    await expect(meter("planning", 1, operation)).rejects.toMatchObject({ status: 429, message: expect.stringContaining("daily") });
    vi.stubEnv("AI_DAILY_BUDGET_PAISE", "999999");
    vi.stubEnv("AI_REQUESTS_PER_MINUTE", "0");
    await expect(meter("planning", 1, operation)).rejects.toMatchObject({ status: 429, message: expect.stringContaining("Too many") });
    expect(operation).not.toHaveBeenCalled();
    expect(providerUsage()).toMatchObject({ estimatedBudgetPaise: 999999, requestsPerMinute: 0 });
  });
});
