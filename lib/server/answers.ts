import { formatMoney, type Draft, type Language, type Plan, type Workspace } from "@/lib/contracts";

function forLanguage(language: Language, english: string, hindi: string, kannada: string) {
  if (language === "kn-IN") return kannada;
  if (language === "hi-IN" || language === "hinglish") return hindi;
  return english;
}

function periodStart(today: string, period: Draft["period"]) {
  if (period === "month") return `${today.slice(0, 7)}-01`;
  if (period === "week") {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
  }
  return "0000-00-00";
}

type MetricData = Pick<Workspace, "today" | "sales" | "payments" | "customers" | "tasks" | "purchases" | "expenses" | "totals">;

export function answerMetric(draft: Draft, data: MetricData, language: Language) {
  const from = periodStart(data.today, draft.period);
  const sales = data.sales.filter((sale) => sale.date >= from && sale.date <= data.today);
  const overdue = sales.filter((sale) => sale.dueDate && sale.dueDate < data.today && sale.amountPaise > sale.paidPaise);
  const tasks = data.tasks.filter((task) => task.status === "open" && task.date <= data.today);
  const money = formatMoney;
  const localized = (english: string, hindi: string, kannada: string) => forLanguage(language, english, hindi, kannada);
  const range = draft.period === "month" ? localized("This month", "इस महीने", "ಈ ತಿಂಗಳು")
    : draft.period === "week" ? localized("This week", "इस हफ़्ते", "ಈ ವಾರ")
      : localized("In your records", "आपके रिकॉर्ड में", "ನಿಮ್ಮ ದಾಖಲೆಗಳಲ್ಲಿ");

  switch (draft.metric) {
    case "largest_receivable": {
      const balances = new Map<string, number>();
      for (const sale of sales) balances.set(sale.customerId, (balances.get(sale.customerId) ?? 0) + sale.amountPaise - sale.paidPaise);
      const top = [...balances].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
      if (!top.length) return localized(`${range}, there are no outstanding customer payments.`, `${range} कोई ग्राहक भुगतान बाकी नहीं है।`, `${range} ಗ್ರಾಹಕರಿಂದ ಯಾವುದೇ ಹಣ ಬಾಕಿ ಇಲ್ಲ.`);
      const value = money(top[0][1]);
      const names = top.filter(([, amount]) => amount === top[0][1]).map(([id]) => data.customers.find((customer) => customer.id === id)?.name ?? id).join(", ");
      return localized(`${range}, the largest outstanding balance is ${value} from ${names}.`, `${range} सबसे ज़्यादा बकाया ${names} से ${value} है।`, `${range} ಅತಿ ಹೆಚ್ಚು ಬಾಕಿ ${names} ಅವರಿಂದ ${value}.`);
    }
    case "cash_received": {
      const value = money(data.payments.filter((payment) => payment.date >= from && payment.date <= data.today).reduce((total, payment) => total + payment.amountPaise, 0));
      return localized(`${range}, customer payments received total ${value}.`, `${range} ग्राहकों से ${value} मिले।`, `${range} ಗ್ರಾಹಕರಿಂದ ${value} ಸ್ವೀಕರಿಸಲಾಗಿದೆ.`);
    }
    case "overdue": {
      const value = money(overdue.reduce((total, sale) => total + sale.amountPaise - sale.paidPaise, 0));
      const references = overdue.slice(0, 8).map((sale) => sale.reference).join(", ");
      const detail = references ? ` (${references}${overdue.length > 8 ? ", …" : ""})` : "";
      return localized(`${range}, ${overdue.length} overdue invoices total ${value}${detail}.`, `${range} ${overdue.length} अतिदेय चालानों में ${value} बाकी हैं${detail}।`, `${range} ${overdue.length} ಅವಧಿ ಮೀರಿದ ಇನ್‌ವಾಯ್ಸ್‌ಗಳಲ್ಲಿ ${value} ಬಾಕಿ ಇದೆ${detail}.`);
    }
    case "sales": {
      const value = money(sales.reduce((total, sale) => total + sale.amountPaise, 0));
      return localized(`${range}, booked sales total ${value} across ${sales.length} transactions.`, `${range} ${sales.length} बिक्री में ${value} दर्ज हुए।`, `${range} ${sales.length} ಮಾರಾಟಗಳಲ್ಲಿ ಒಟ್ಟು ${value} ದಾಖಲಾಗಿದೆ.`);
    }
    case "expenses": {
      const groups = new Map<string, number>();
      for (const expense of data.expenses.filter((entry) => entry.date >= from && entry.date <= data.today)) {
        groups.set(expense.category, (groups.get(expense.category) ?? 0) + expense.amountPaise);
      }
      const value = money([...groups.values()].reduce((total, amount) => total + amount, 0));
      const largest = [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([category, amount]) => `${category} ${money(amount)}`).join(", ");
      return localized(`${range}, recorded expenses total ${value}.`, `${range} ${value} का खर्च दर्ज हुआ।`, `${range} ಒಟ್ಟು ${value} ವೆಚ್ಚ ದಾಖಲಾಗಿದೆ.`) + (largest ? ` ${largest}.` : "");
    }
    case "payables": {
      const purchases = draft.period && draft.period !== "all"
        ? data.purchases.filter((purchase) => purchase.dueDate && purchase.dueDate >= from && (draft.period === "month" ? purchase.dueDate.slice(0, 7) === data.today.slice(0, 7) : daysApart(from, purchase.dueDate) < 7))
        : data.purchases;
      const value = money(purchases.reduce((total, purchase) => total + purchase.totalPaise - purchase.paidPaise, 0));
      return localized(`${range}, supplier payments outstanding total ${value}.`, `${range} सप्लायरों को ${value} देना बाकी है।`, `${range} ಪೂರೈಕೆದಾರರಿಗೆ ಒಟ್ಟು ${value} ಪಾವತಿಸಲು ಬಾಕಿಯಿದೆ.`);
    }
    case "today": {
      const selected = draft.taskDate ? data.tasks.filter((task) => task.status === "open" && task.date === draft.taskDate) : tasks;
      const titles = selected.slice(0, 6).map((task) => task.title).join(", ");
      const summary = draft.taskDate
        ? localized(`${selected.length} tasks are due on ${draft.taskDate}.`, `${draft.taskDate} को ${selected.length} काम हैं।`, `${draft.taskDate} ರಂದು ${selected.length} ಕಾರ್ಯಗಳಿವೆ.`)
        : localized(`There are ${tasks.length} tasks due today or overdue.`, `आज या पहले के ${tasks.length} काम बाकी हैं।`, `ಇಂದು ಅಥವಾ ಅವಧಿ ಮೀರಿದ ${tasks.length} ಕಾರ್ಯಗಳಿವೆ.`);
      return summary + (titles ? ` ${titles}.` : "");
    }
    default:
      return localized(
        `You have ${money(data.totals.receivablesPaise)} outstanding, including ${money(data.totals.overduePaise)} overdue. Supplier payables total ${money(data.totals.payablePaise)}. ${tasks.length} tasks are due today or overdue.`,
        `कुल बकाया ${money(data.totals.receivablesPaise)} है। इसमें ${money(data.totals.overduePaise)} की तारीख निकल चुकी है। सप्लायरों को ${money(data.totals.payablePaise)} देना है। आज या पहले के ${tasks.length} काम बाकी हैं।`,
        `ಒಟ್ಟು ಬಾಕಿ ${money(data.totals.receivablesPaise)}. ಅದರಲ್ಲಿ ${money(data.totals.overduePaise)} ಅವಧಿ ಮೀರಿದೆ. ಪೂರೈಕೆದಾರರಿಗೆ ${money(data.totals.payablePaise)} ಕೊಡಬೇಕು. ಇಂದು ಅಥವಾ ಅವಧಿ ಮೀರಿದ ${tasks.length} ಕೆಲಸಗಳಿವೆ.`,
      );
  }
}

function daysApart(first: string, second: string) {
  return (new Date(`${second}T00:00:00Z`).getTime() - new Date(`${first}T00:00:00Z`).getTime()) / 86_400_000;
}

export function executionReply(plan: Plan, data: Workspace, language: Language) {
  const localized = (english: string, hindi: string, kannada: string) => forLanguage(language, english, hindi, kannada);
  if (plan.status === "cancelled") return localized("Plan cancelled.", "कार्य योजना रद्द कर दी गई।", "ಯೋಜನೆಯನ್ನು ರದ್ದುಪಡಿಸಲಾಗಿದೆ.");
  if (plan.status !== "completed") return localized("The plan could not be applied. Check the action details.", "योजना पूरी नहीं हुई। कार्रवाई का विवरण देखें।", "ಯೋಜನೆ ಪೂರ್ಣವಾಗಲಿಲ್ಲ. ಕ್ರಮದ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.");
  const summary = plan.results.map((result) => {
    const action = plan.draft.actions.find((entry) => entry.id === result.id);
    if (!action || result.status !== "completed") return result.detail;
    switch (action.type) {
      case "sale": {
        const sale = data.sales.find((entry) => entry.id === result.recordId);
        const booked = formatMoney(action.amountPaise);
        const remaining = formatMoney(sale ? sale.amountPaise - sale.paidPaise : action.amountPaise);
        return localized(`Sale recorded for ${booked}. ${remaining} is outstanding.`, `${booked} की बिक्री दर्ज हुई। ${remaining} बाकी है।`, `${booked} ಮಾರಾಟ ದಾಖಲಿಸಲಾಗಿದೆ. ${remaining} ಬಾಕಿಯಿದೆ.`);
      }
      case "payment": {
        const received = formatMoney(action.amountPaise);
        return localized(`Payment of ${received} received.`, `${received} का भुगतान दर्ज हुआ।`, `${received} ಪಾವತಿ ದಾಖಲಿಸಲಾಗಿದೆ.`);
      }
      case "expense": {
        const paid = formatMoney(action.amountPaise);
        return localized(`Expense of ${paid} recorded.`, `${paid} का खर्च दर्ज हुआ।`, `${paid} ವೆಚ್ಚ ದಾಖಲಿಸಲಾಗಿದೆ.`);
      }
      case "reminder": {
        const due = [action.date, action.time && `${action.time} IST`].filter(Boolean).join(" ");
        return localized(`Reminder set for ${due}.`, `${due} का रिमाइंडर सेट हुआ।`, `${due} ಗೆ ಜ್ಞಾಪನೆ ಹೊಂದಿಸಲಾಗಿದೆ.`);
      }
      case "purchase_request":
        return localized(`Purchase request drafted for ${action.quantity} ${action.item}.`, `${action.quantity} ${action.item} का खरीद अनुरोध ड्राफ्ट किया।`, `${action.quantity} ${action.item} ಖರೀದಿ ವಿನಂತಿಯ ಕರಡು ಸಿದ್ಧವಾಗಿದೆ.`);
    }
  });
  return summary.join(" ") || localized("Actions completed.", "काम पूरे हुए।", "ಕ್ರಮಗಳು ಪೂರ್ಣಗೊಂಡಿವೆ.");
}
