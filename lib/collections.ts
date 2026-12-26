import { formatMoney, type CollectionEvent, type Customer, type Language, type Sale, type Workspace } from "./contracts";

export type CollectionRow = {
  sale: Sale;
  customer: Customer;
  balance: number;
  daysLate: number;
  promise: string | null;
  missed: boolean;
  latestDraft?: CollectionEvent;
  history: CollectionEvent[];
  latePayments: number;
  settledInvoices: number;
};

export function dueForCollection(row: CollectionRow, today: string) {
  const due = row.promise ?? row.sale.dueDate;
  return !!due && due <= today;
}

export function collectionQueue(data: Workspace): CollectionRow[] {
  const customers = new Map(data.customers.map(customer => [customer.id, customer]));
  const settled = new Map<string, { latePayments: number; settledInvoices: number }>();
  const lastReceipt = new Map<string, string>();
  for (const payment of data.payments) {
    if (payment.date > (lastReceipt.get(payment.saleId) ?? "")) lastReceipt.set(payment.saleId, payment.date);
  }
  for (const sale of data.sales) {
    if (sale.paidPaise !== sale.amountPaise || !sale.dueDate) continue;
    const stats = settled.get(sale.customerId) ?? { latePayments: 0, settledInvoices: 0 };
    stats.settledInvoices++;
    if ((lastReceipt.get(sale.id) ?? "") > sale.dueDate) stats.latePayments++;
    settled.set(sale.customerId, stats);
  }
  const events = new Map<string, CollectionEvent[]>();
  for (const event of data.collectionEvents ?? []) {
    const history = events.get(event.saleId) ?? [];
    history.push(event);
    events.set(event.saleId, history);
  }
  const queue: CollectionRow[] = [];
  for (const sale of data.sales) {
    const customer = customers.get(sale.customerId);
    const balance = sale.amountPaise - sale.paidPaise;
    if (!customer || balance <= 0) continue;
    const history = events.get(sale.id) ?? [];
    const promise = history.find(event => event.kind === "promise")?.date ?? null;
    const latestDraft = history.find(event => event.kind === "draft");
    const daysLate = sale.dueDate ? Math.max(0, (Date.parse(data.today) - Date.parse(sale.dueDate)) / 86400000) : 0;
    queue.push({
      sale, customer, balance, daysLate, history, promise,
      missed: !!promise && promise < data.today,
      latestDraft: latestDraft?.balancePaise === balance ? latestDraft : undefined,
      ...settled.get(customer.id) ?? { latePayments: 0, settledInvoices: 0 },
    });
  }
  const rank = (row: CollectionRow) => row.missed ? 0 : dueForCollection(row, data.today) ? 1 : 2;
  const lateShare = (row: CollectionRow) => row.latePayments / (row.settledInvoices || 1);
  return queue.sort((a, b) => rank(a) - rank(b)
    || (a.missed && b.missed ? a.promise!.localeCompare(b.promise!) : 0)
    || b.daysLate - a.daysLate || lateShare(b) - lateShare(a)
    || b.balance - a.balance || a.sale.reference.localeCompare(b.sale.reference));
}

export function paymentDraft(row: CollectionRow, language: Language, tone: "gentle" | "firm") {
  const { name } = row.customer;
  const { reference } = row.sale;
  const balance = formatMoney(row.balance);
  const firm = tone === "firm";
  switch (language) {
    case "hi-IN":
      return `नमस्ते ${name}, बिल ${reference} पर ${balance} बाकी हैं। ${firm ? "कृपया आज ही भुगतान की तारीख की पुष्टि करें।" : "कृपया बताएं कि भुगतान कब तक हो पाएगा। धन्यवाद।"}`;
    case "kn-IN":
      return `ನಮಸ್ಕಾರ ${name}, ಬಿಲ್ ${reference} ಗೆ ${balance} ಬಾಕಿಯಿದೆ. ${firm ? "ದಯವಿಟ್ಟು ಇಂದೇ ಪಾವತಿ ದಿನಾಂಕವನ್ನು ಖಚಿತಪಡಿಸಿ." : "ದಯವಿಟ್ಟು ಯಾವಾಗ ಪಾವತಿಸಬಹುದು ಎಂದು ತಿಳಿಸಿ. ಧನ್ಯವಾದಗಳು."}`;
    case "hinglish":
      return `Namaste ${name}, invoice ${reference} par ${balance} baaki hain. ${firm ? "Please aaj hi payment date confirm karein." : "Payment kab tak ho paayegi? Dhanyavaad."}`;
    case "en-IN":
      return `Hello ${name}, the outstanding balance on invoice ${reference} is ${balance}. ${firm ? "Please confirm the payment date today." : "Could you let us know when we can expect payment? Thank you."}`;
  }
}
