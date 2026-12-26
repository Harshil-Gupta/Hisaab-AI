import { expect, test } from "@playwright/test";
import type { AssistantReply, DocumentReply, Workspace } from "../lib/contracts";
import { demoCommand, sampleVoiceTranscript } from "../lib/contracts";

test("Sharma order runs from conversation through review to the ledger", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByText("Utsav Corporate Gifts").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("desktop-overview.png"), fullPage: true });
  const initial = await (await page.request.get("/api/workspace")).json() as Workspace;
  await page.getByRole("button", { name: "Record a sale and advance" }).click();
  await expect(page.getByRole("heading", { name: "Ask Hisaab" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message Hisaab" })).toHaveValue(demoCommand);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Review proposed actions")).toBeVisible();
  await expect(page.getByText("₹50,000", { exact: true })).toBeVisible();
  const draft = await (await page.request.get("/api/workspace")).json() as Workspace;
  expect(draft.totals).toEqual(initial.totals);
  const plan = draft.plans.find((item) => item.status === "proposed");
  expect(plan?.draft.actions.map((action) => action.type)).toEqual(["sale", "payment", "reminder", "purchase_request"]);

  await page.getByRole("button", { name: "Confirm actions" }).click();
  await expect(page.getByText("Execution summary")).toBeVisible();
  const changed = await (await page.request.get("/api/workspace")).json() as Workspace;
  expect(changed.totals.salesPaise - initial.totals.salesPaise).toBe(8_000_000);
  expect(changed.totals.receivedPaise - initial.totals.receivedPaise).toBe(3_000_000);
  expect(changed.totals.receivablesPaise - initial.totals.receivablesPaise).toBe(5_000_000);
  expect(changed.tasks.length).toBe(initial.tasks.length + 1);
  expect(changed.purchaseRequests.length).toBe(initial.purchaseRequests.length + 1);
  const replay = await page.request.post("/api/assistant/confirm", { data: { planId: plan?.id, decision: "confirm", language: "en-IN" } });
  expect(replay.ok()).toBe(true);
  expect((await replay.json() as AssistantReply).workspace.totals).toEqual(changed.totals);
  await page.reload();
  await expect(page.getByText("Utsav Corporate Gifts").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("sample invoice review surfaces purchase-order evidence without changing the ledger", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Utsav Corporate Gifts").first()).toBeVisible();
  await page.getByRole("button", { name: "Documents", exact: true }).first().click();
  const sample = page.getByRole("button", { name: /sample invoice/i }).first();
  await expect(sample).toBeVisible();
  await sample.click();
  await expect(page.getByText(/price discrepancy of ₹5,000/i).first()).toBeVisible();

  const response = await page.request.post("/api/documents", { data: { sample: true } });
  expect(response.ok()).toBe(true);
  const before = await response.json() as DocumentReply;
  await page.getByLabel("Total amount (₹)", { exact: true }).fill("40000");
  await page.getByLabel("Unit price (₹)", { exact: true }).fill("400");
  await page.getByLabel("Line total (₹)", { exact: true }).fill("40000");
  await page.getByRole("button", { name: "Save reviewed invoice" }).click();
  await expect(page.getByText("Invoice review saved.")).toBeVisible();
  const after = await (await page.request.get(`/api/documents?id=${before.document.id}`)).json() as DocumentReply;
  expect(after.document.reviewed).toBe(true);
  expect(after.findings.some((finding) => finding.title === "Purchase order total matches")).toBe(true);
  expect(after.workspace.totals).toEqual(before.workspace.totals);
});

test("the bundled voice sample loads an editable transcript and approval remains cancellable", async ({ page }) => {
  await page.goto("/#assistant");
  await expect(page.getByRole("heading", { name: "Ask Hisaab" })).toBeVisible();
  await page.getByText("Synthetic English recording").click();
  await page.getByRole("button", { name: "Use sample transcript" }).click();
  await expect(page.getByRole("textbox", { name: "Message Hisaab" })).toHaveValue(sampleVoiceTranscript);
  await expect(page.getByText(/Demo transcript/)).toBeVisible();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Review proposed actions")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Plan cancelled.", { exact: true })).toBeVisible();
  const data = await (await page.request.get("/api/workspace")).json() as Workspace;
  expect(data.sales).toHaveLength(60);
});

test("mobile overview stays within the viewport and the voice entry point works", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Financial overview" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("mobile-overview.png"), fullPage: true });
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ask Hisaab" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record voice" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("business sessions cannot confirm foreign plans or write cross-origin", async ({ browser, baseURL }) => {
  const first = await browser.newContext({ baseURL });
  const second = await browser.newContext({ baseURL });
  try {
    await first.request.get("/api/workspace");
    await second.request.get("/api/workspace");
    const response = await first.request.post("/api/assistant", { data: { text: demoCommand, language: "hinglish" } });
    expect(response.ok()).toBe(true);
    const proposal = await response.json() as AssistantReply;
    const foreign = await second.request.post("/api/assistant/confirm", { data: { planId: proposal.plan?.id, decision: "confirm", language: "en-IN" } });
    expect(foreign.status()).toBe(404);
    const crossSite = await first.request.post("/api/assistant/confirm", { headers: { origin: "https://unrelated.example" }, data: { planId: proposal.plan?.id, decision: "confirm", language: "en-IN" } });
    expect(crossSite.status()).toBe(403);
    const stats = await (await first.request.get("/api/workspace")).json() as Workspace;
    expect(stats.plans.find((plan) => plan.id === proposal.plan?.id)?.status).toBe("proposed");
  } finally {
    await first.close();
    await second.close();
  }
});

test("business onboarding starts with an empty ledger and preserves the profile on reload", async ({ page }) => {
  await page.goto("/#settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("button", { name: "Create a business" }).click();
  const dialog = page.getByRole("dialog", { name: "Create your business" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Business name").fill("Test Gifting Studio");
  await dialog.getByLabel("Owner name").fill("Kavya");
  await dialog.getByLabel("Category").fill("Gifting");
  await dialog.getByLabel("Preferred language").selectOption("kn-IN");
  await dialog.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByRole("heading", { name: /Kavya/ })).toBeVisible();
  const response = await page.request.get("/api/workspace");
  const snapshot = await response.json() as Workspace;
  expect(snapshot.profile).toMatchObject({ name: "Test Gifting Studio", owner: "Kavya", language: "kn-IN", demo: false, currency: "INR", timezone: "Asia/Kolkata" });
  expect(snapshot.sales).toHaveLength(0);
  expect(snapshot.customers).toHaveLength(0);
  expect((await page.request.post("/api/workspace", { data: { type: "reset" } })).status()).toBe(403);
  await page.reload();
  await expect(page.getByRole("heading", { name: /Kavya/ })).toBeVisible();
});

test("the evaluation dashboard reports mock results", async ({ page }) => {
  await page.goto("/#settings");
  await page.getByRole("link", { name: "Evaluation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Evaluation", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /\d+ of \d+ cases passed/ })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Invoice reconciliation" })).toBeVisible();
});
