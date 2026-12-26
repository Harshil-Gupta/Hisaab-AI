import { describe, expect, it } from "vitest";
import { demoCommand, sampleVoiceTranscript, type Language, type Sale, type Workspace } from "../../lib/contracts";
import { collectionReply } from "../../lib/server/collection-assistant";

const sale: Sale = {
  id: "a", customerId: "rahul", reference: "INV-11", item: "Gifts", quantity: 1,
  amountPaise: 100_000, paidPaise: 20_050, date: "2026-12-10", dueDate: "2026-12-20",
};
const data: Workspace = {
  mode: "mock", today: "2026-12-25",
  profile: { name: "Test", owner: "Demo", category: "Gifts", phone: "", email: "", currency: "INR", timezone: "Asia/Kolkata", language: "en-IN", gstin: "", demo: true },
  customers: [
    { id: "rahul", name: "Rahul Stores", aliases: ["Rahul", "राहुल"], phone: "", email: "", outstandingPaise: 0 },
    { id: "asha", name: "Asha Enterprises", aliases: ["Asha"], phone: "", email: "", outstandingPaise: 0 },
  ],
  sales: [
    sale, { ...sale, id: "b", reference: "INV-110", paidPaise: 100_000 },
    { ...sale, id: "c", reference: "INV-12", customerId: "asha", dueDate: "2026-12-25", paidPaise: 0 },
    { ...sale, id: "d", reference: "INV-13", customerId: "asha", dueDate: "2026-12-26" },
  ],
  totals: { salesPaise: 0, receivedPaise: 0, receivablesPaise: 0, expensesPaise: 0, overduePaise: 0, payablePaise: 0, netCashPaise: 0 },
  payments: [], suppliers: [], expenses: [], tasks: [], purchases: [], purchaseRequests: [], documents: [], series: [], plans: [], messages: [],
};

describe("Vasooli in the assistant", () => {
  it.each<[string, Language]>([
    ["Who should I follow up with today?", "en-IN"],
    ["Aaj kis kis se payment lena hai?", "hinglish"],
    ["आज किस-किस से पेमेंट लेना है?", "hi-IN"],
    ["ಇಂದು ಯಾರಿಂದ ಹಣ ಪಡೆಯಬೇಕು?", "kn-IN"],
  ])("uses today's open invoice balances for %s", (input, lang) => {
    const answer = collectionReply(input, lang, data);
    expect(answer?.filter).toBe("today");
    expect(answer?.text).toContain("₹1,799.50");
    expect(answer?.text).toContain("Rahul Stores · INV-11 · ₹799.50");
    expect(answer?.text).toContain("Asha Enterprises · INV-12 · ₹1,000");
    expect(answer?.text).not.toMatch(/INV-110|INV-13/);
  });

  it("respects promises and prioritizes missed commitments", () => {
    const event = { kind: "promise" as const, text: "", language: null, balancePaise: 100_000, createdAt: data.today };
    const answer = collectionReply("Today's collections", "en-IN", { ...data, collectionEvents: [
      { ...event, id: "1", saleId: "a", date: "2026-12-27" },
      { ...event, id: "2", saleId: "d", date: "2026-12-24" },
    ] });
    expect(answer?.text.split("\n")[1]).toMatch(/INV-13.*missed promise/);
    expect(answer?.text).not.toContain("INV-11");
  });

  it.each([
    "sabko unki language mein payment reminder bana do",
    "prepare collection reminders",
    "draft payment reminders for today",
    "send payment reminders to everyone",
    "सभी के लिए पेमेंट रिमाइंडर बनाओ",
    "ಎಲ್ಲರಿಗೂ ಪಾವತಿ ಜ್ಞಾಪನೆ ತಯಾರಿಸಿ",
  ])("only offers draft review for %s", input => {
    expect(collectionReply(input, "en-IN", data)).toMatchObject({ filter: "drafts", text: expect.stringContaining("Nothing has been sent") });
    expect(collectionReply(input, "en-IN", { ...data, sales: [] })).toMatchObject({ filter: "today", text: expect.stringContaining("No payment follow-ups") });
  });

  it("filters exact customers and invoice references, including settled invoices", () => {
    expect(collectionReply("How much does Rahul owe?", "en-IN", data)).toMatchObject({ filter: "rahul", text: expect.stringContaining("₹799.50") });
    expect(collectionReply("राहुल का कितना बकाया है?", "hi-IN", data)?.filter).toBe("rahul");
    expect(collectionReply("Draft a payment reminder for INV-110", "en-IN", data)).toEqual({ filter: "INV-110", text: "There is no outstanding balance." });
    expect(collectionReply("Draft a payment reminder for INV-11", "en-IN", data)?.filter).toBe("INV-11");
  });

  it.each(["Draft payment reminders for Unknown", "Draft payment reminder for Rahul INV-12", "Check balance on INV-32", "How much do Rahul and Asha owe?"])("asks for a reference for %s", input => {
    expect(collectionReply(input, "en-IN", data)).toEqual({ text: expect.stringContaining("exact invoice reference") });
  });

  it.each(["Who do I owe today?", "Aaj kis ko payment dena hai?", "आज किसको पेमेंट करनी है?", "ಇಂದು ಯಾರಿಗೆ ಪಾವತಿ ಮಾಡಬೇಕು?"])("does not confuse outgoing payments with collections for %s", input => {
    expect(collectionReply(input, "en-IN", data)).toBeNull();
  });

  it.each([demoCommand, sampleVoiceTranscript, "Record payment for INV-11", "Who paid today?", "Record a ₹100 expense", "Every Friday show me pending collections", "Remind me to follow up with Rahul today", "Aaj Rahul se payment follow up karna", "इस महीने किस ग्राहक से सबसे ज़्यादा पेमेंट बाकी है?"])("preserves the existing planner for %s", input => {
    expect(collectionReply(input, "en-IN", data)).toBeNull();
  });
});
