import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { demoCommand } from "../lib/contracts";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  if (!process.env.SARVAM_API_KEY) {
    console.error("Set SARVAM_API_KEY in .env before running live evaluations.");
    process.exitCode = 1;
    return;
  }
  process.env.AI_MODE = "live";
  process.env.DATABASE_URL = "";
  process.env.HISAAB_DATA_DIR = "memory://";
  const ai = await import("../lib/server/ai");
  const store = await import("../lib/server/store");
  const { reconcile } = await import("../lib/server/reconciliation");
  const id = randomUUID();
  let failures = 0;
  async function run(label: string, evaluation: () => Promise<boolean>) {
    const start = performance.now();
    try {
      if (!await evaluation()) throw new Error("Unexpected result");
      console.log(`PASS ${label} (${Math.round(performance.now() - start)} ms)`);
    } catch (error) {
      failures++;
      const reason = error instanceof ai.ProviderError ? error.message : "Unexpected result";
      console.log(`FAIL ${label} (${Math.round(performance.now() - start)} ms) ${reason}`);
    }
  }

  try {
    await store.createWorkspace(id, true);
    const workspace = await store.getWorkspace(id);
    await run("Hinglish multi-action planning and amount extraction", async () => {
      const plan = await ai.planInstruction(demoCommand, "hinglish", workspace);
      return !plan.clarification && plan.actions.some((action) => action.type === "sale" && action.amountPaise === 8_000_000)
        && plan.actions.some((action) => action.type === "payment" && action.amountPaise === 3_000_000)
        && plan.actions.some((action) => action.type === "reminder") && plan.actions.some((action) => action.type === "purchase_request");
    });
    await run("Saaras transcription of bundled synthetic voice", async () => {
      const recording = await readFile("public/samples/sharma-order.wav");
      const result = await ai.transcribe(new File([recording], "sharma-order.wav", { type: "audio/wav" }), "en-IN");
      return /Sharma/i.test(result.transcript) && /hampers/i.test(result.transcript);
    });
    await run("Bulbul narration", async () => {
      const result = await ai.speak("तीस हज़ार रुपये मिले। पचास हज़ार रुपये बाकी हैं।", "hi-IN");
      return Boolean(result.audio && result.mimeType.startsWith("audio/"));
    });
    await run("Translated draft preserves business values", async () => {
      const result = await ai.translate("Please confirm ₹50,000 for invoice PCS-2417.", "hi-IN");
      return result.includes("₹50,000") && result.includes("PCS-2417") && /[\u0900-\u097F]/u.test(result);
    });
    await run("Document AI invoice extraction and reconciliation", async () => {
      const pdf = await readFile("public/samples/packcraft-invoice.pdf");
      const invoice = await ai.extractInvoice(new File([pdf], "packcraft-invoice.pdf", { type: "application/pdf" }));
      const findings = reconcile({ id: "evaluation", name: "Synthetic invoice", invoice, createdAt: new Date().toISOString(), reviewed: false, source: "sarvam" }, workspace);
      return invoice.totalPaise === 4_500_000 && findings.some((finding) => finding.title.includes("5,000"));
    });
    console.log("Process usage estimates", ai.providerUsage());
  } finally {
    await store.closeDatabase();
  }
  if (failures) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error("Live evaluation could not start.", error instanceof Error ? error.name : "Unknown error");
  process.exitCode = 1;
});
