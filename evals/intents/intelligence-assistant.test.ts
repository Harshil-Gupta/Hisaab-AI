import { describe, expect, it } from "vitest";
import { demoCommand, sampleVoiceTranscript, type ForecastInputs, type Language, type Workspace } from "../../lib/contracts";
import { intelligenceReply } from "../../lib/server/intelligence-assistant";

const today = "2026-12-25";
const saved: ForecastInputs = {
  asOf: today, horizon: 14, openingPaise: 6_000_000, expensePaise: 140_000, spendPaise: 50_000, rates: [40, 70, 100],
};
const data: Workspace = {
  mode: "mock", today, forecastInputs: saved,
  profile: { name: "Test", owner: "Demo", category: "Gifts", phone: "", email: "", currency: "INR", timezone: "Asia/Kolkata", language: "en-IN", gstin: "", demo: true },
  customers: [{ id: "c", name: "Demo", aliases: [], phone: "", email: "", outstandingPaise: 3_000_000 }],
  sales: [{ id: "s", customerId: "c", reference: "INV-1", item: "Gifts", quantity: 1, amountPaise: 3_000_000, paidPaise: 0, date: today, dueDate: "2026-12-31" }],
  purchases: [{ id: "p", supplierId: "v", reference: "PO-1", item: "Gifts", quantity: 1, totalPaise: 1_200_000, paidPaise: 0, date: today, dueDate: today }],
  totals: { salesPaise: 0, receivedPaise: 0, receivablesPaise: 3_000_000, expensesPaise: 0, overduePaise: 0, payablePaise: 1_200_000, netCashPaise: 0 },
  payments: [], suppliers: [], expenses: [], tasks: [], purchaseRequests: [], documents: [], series: [], plans: [], messages: [],
};

describe("Business Intelligence in the assistant", () => {
  it("shows an early shortfall even with positive closing cash, without changing saved settings", () => {
    const before = structuredClone(data);
    const answer = intelligenceReply("Can I spend ₹50,000 in the next 7 days?", "en-IN", data);
    expect(answer?.target).toBe("forecast");
    expect(answer?.text).toContain("7-day cash forecast");
    expect(answer?.text).toContain("Opening ₹60,000 · supplier dues ₹12,000 · expenses ₹700");
    expect(answer?.text).toContain("40% collected · low -₹2,600 · close ₹9,300");
    expect(answer?.text).toContain("70% collected · low -₹2,600 · close ₹18,300");
    expect(answer?.text).toContain("100% collected · low -₹2,600 · close ₹27,300");
    expect(answer?.text).toContain("first shortfall 2026-12-25");
    expect(data).toEqual(before);
  });

  it("uses the saved spend, expense and horizon by default", () => {
    const answer = intelligenceReply("What is my cash forecast?", "en-IN", data);
    expect(answer?.text).toContain("14-day cash forecast");
    expect(answer?.text).toContain("₹500 spent today");
    expect(answer?.text).toContain("close ₹58,100");
    expect(answer?.text).toContain("nonnegative");
  });

  it.each<[string, Language]>([
    ["Kya main agle 14 din mein ₹20,000 kharch kar sakta hoon?", "hinglish"],
    ["क्या मैं अगले ७ दिन में ₹२०,००० खर्च कर सकता हूँ?", "hi-IN"],
    ["ನಾನು ಮುಂದಿನ ೩೦ ದಿನಗಳಲ್ಲಿ ₹೨೦,೦೦೦ ಖರ್ಚು ಮಾಡಬಹುದೇ?", "kn-IN"],
    ["Can we afford 20k?", "en-IN"],
  ])("recognizes %s", (input, language) => {
    expect(intelligenceReply(input, language, data)).toMatchObject({ target: "forecast", text: expect.stringContaining("₹20,000") });
  });

  it.each([undefined, { ...saved, openingPaise: null }, { ...saved, asOf: "2026-12-24" }])("requires today's opening cash", forecastInputs => {
    const answer = intelligenceReply("Can I spend ₹50,000?", "en-IN", { ...data, forecastInputs });
    expect(answer?.text).toContain("today’s opening cash balance");
    expect(answer?.text).not.toContain("collected");
  });

  it("accepts an explicit zero opening balance", () => {
    const answer = intelligenceReply("Show my cash forecast", "en-IN", { ...data, forecastInputs: { ...saved, openingPaise: 0 } });
    expect(answer?.text).toContain("first shortfall");
  });

  it.each([
    "Can I spend money in the next 7 days?", "Can I spend ₹1,000 or ₹2,000?", "Can I spend ₹500 per week?",
    "Can I spend ₹20,000 in 8 days?", "Can I spend -₹500?", "Can I spend ₹-200?", "Can I spend $20?",
    "Can I spend ₹1.234?", "Can I spend 50%?", "Can I spend ₹500 tomorrow?", "Cash forecast for 7 days or 30 days?",
  ])("does not guess when given %s", input => {
    expect(intelligenceReply(input, "en-IN", data)?.text).toContain("one positive rupee amount");
  });

  it.each(["Open the margin simulator", "Profit margin kitna hoga?", "मार्जिन कितना होगा?", "ಮಾರ್ಜಿನ್ ಎಷ್ಟು?"])("opens a margin scenario for %s", input => {
    expect(intelligenceReply(input, "en-IN", data)?.target).toBe("margin");
  });

  it.each([demoCommand, sampleVoiceTranscript, "Show cash received this week", "Aaj kis kis se payment lena hai?",
    "Every Monday summarize pending collections", "Last month ka kharcha kya tha?", "Record ₹500 expense", "परिवहन खर्च ₹२५०० दर्ज करो।",
    "ಸಾರಿಗೆ ವೆಚ್ಚ ₹೨೫೦೦ ದಾಖಲಿಸಿ", "Remind me to check profit margins on Monday",
  ])("leaves %s to existing handlers", input => {
    expect(intelligenceReply(input, "en-IN", data)).toBeNull();
  });
});
