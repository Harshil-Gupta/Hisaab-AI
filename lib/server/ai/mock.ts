import { formatMoney, invoiceSchema, type Action, type Draft, type Invoice, type Language, type Metric, type Workspace } from "../../contracts";
import { isPlanCorrection, localized, localDigits, normalized, numbersIn, reminderDate, reminderTime } from "./values";

const saleWords = /\b(?:sale|sold|shipped|dispatched|bhej(?:e|a|i)|bech(?:a|e|i)|maal|order hai)\b|बिक्री|बेच|भेज|ಮಾರಾಟ|ಮಾರಿದೆ|ಕಳುಹಿ/iu;
const expenseWords = /\b(?:expense|spent|kharch[ae]?)\b|खर्च|व्यय|ಖರ್ಚು|ವೆಚ್ಚ/iu;
const paymentWords = /\b(?:payment|paid|advance|deposit|received|mila|aa ga(?:ya|yi))\b|भुगतान|पेमेंट|एडवांस|मिल[ाी]|ಪಾವತಿ|ಮುಂಗಡ|ಪಡೆದ/iu;
const incomingWords = /\b(?:paid|advance|deposit|received|collected|mila|aa ga(?:ya|yi))\b|मिल[ाी]|आ ग[यई]|एडवांस|मुंगड|ಪಡೆದ|ಮುಂಗಡ/iu;
const reminderWords = /\b(?:remind(?:er)?|yaad|follow[ -]?up)\b|याद|ರಿಮೈಂಡರ್|ನೆನಪಿ|ಜ್ಞಾಪಿ/iu;
const recurringWords = /\b(?:every|each)\s+(?:week\b|monday\b|tuesday\b|wednesday\b|thursday\b|friday\b|saturday\b|sunday\b)|\bhar\s+(?:hafte|somv?ar|mangalv?ar|budhv?ar|guruv?ar|shukrav?ar|shaniv?ar|raviv?ar)\b|हर\s+(?:हफ्ते|हफ़्ते|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार)|ಪ್ರತಿ\s+(?:ವಾರ|ಸೋಮವಾರ|ಮಂಗಳವಾರ|ಬುಧವಾರ|ಗುರುವಾರ|ಶುಕ್ರವಾರ|ಶನಿವಾರ|ಭಾನುವಾರ)/iu;
const purchaseWords = /\b(?:purchase request|reorder|mang(?:wana|wane|wao|va)|order more|supplier se|request .* supplier)\b|ऑर्डर मंग|मंगव|ಖರೀದಿ|ತರಿಸ/iu;
const productWords = /\b(?:(?:more|aur)\s+)?(?:gift\s+)?(?:hampers?|diaries|bottles?|notebooks?|mugs?|boxes|items?|units?)\b|हैम्पर|हैंपर|हैपर|डायरी|बोतल|किताब|मग|डिब्ब|ಉಡುಗೊರೆ|ಹ್ಯಾಂಪರ್|ಡಿಯರಿ|ಬಾಟಲಿ/iu;
const unsupported = /\b(?:transfer money|wire (?:money|funds)|pay (?:him|her|them|the supplier) now|send (?:an? )?(?:email|message|whatsapp)|delete|remove.*(?:sale|payment))\b|पैसे भेज|हटा दो|ಹಣವನ್ನು ಕಳುಹಿಸಿ/iu;
const asks = /\b(?:who|how much|show|what|which|kitn[aei]|kaun|kis|kya|briefing|total)\b|कितन|किस|कौन|दिखा|ಎಷ್ಟು|ಯಾರು|ತೋರಿಸಿ|ಯಾವ/iu;

function clarify(language: Language, english: string, hindi: string, kannada: string): Draft {
  const clarification = localized(language, english, hindi, kannada);
  return { summary: clarification, clarification, actions: [], metric: null };
}

function findMetric(text: string): Metric | null {
  if (/\b(?:briefing|daily summary|good morning)\b|सारांश|ಸಾರಾಂಶ/iu.test(text)) return "briefing";
  if (saleWords.test(text) && !/\b(?:show|how much|kitna|which|total sales)\b|दिखा|ಕಾಣಿಸಿ|ಎಷ್ಟು/iu.test(text)) return null;
  if (!asks.test(text)) return null;
  if ((/\b(?:most|largest|highest|sabse (?:zyada|jyada)|sabse bada)\b|सबसे|ಹೆಚ್ಚು/iu.test(text) && paymentWords.test(text)) || /\b(?:who owes|largest receivables)\b/iu.test(text)) return "largest_receivable";
  if (/\b(?:overdue|past due|late invoices?|pending invoices?)\b|अतिदेय|ಬಾಕಿ ಇನ್ವಾಯ್ಸ್/iu.test(text)) return "overdue";
  if (/\b(?:payables?|pay suppliers?|supplier payments?)\b|देय|पैसे देने|ಪೂರೈಕೆದಾರ/iu.test(text)) return "payables";
  if (/\b(?:tasks?|reminders?|kal mujhe|kya kya karna)\b|काम|ಕಾರ್ಯ/iu.test(text)) return "today";
  if (expenseWords.test(text) || /\bexpenses\b|खर्चे/iu.test(text)) return "expenses";
  if (paymentWords.test(text) || /\b(?:collections?|cash received)\b|वसूली|ಸಂಗ್ರಹ/iu.test(text)) return "cash_received";
  if (saleWords.test(text) || /\b(?:sales|business|revenue)\b|कारोबार|ವ್ಯಾಪಾರ/iu.test(text)) return "sales";
  return null;
}

function periodOf(text: string): Draft["period"] {
  if (/\b(?:this week|weekly|is hafte|iss hafte)\b|इस हफ़्ते|इस हफ्ते|ಈ ವಾರ/iu.test(text)) return "week";
  if (/\b(?:this month|monthly|is mahine|iss mahine)\b|इस महीने|ಈ ತಿಂಗಳ/iu.test(text)) return "month";
  return "all";
}

const fixtureAliases: Record<string, string[]> = {
  "cust-sharma": ["शर्मा", "ಶರ್ಮಾ"], "cust-rahul": ["राहुल", "ರಾಹುಲ್"], "cust-gupta": ["गुप्ता", "ಗುಪ್ತಾ"],
};

function entities<T extends { id: string; name: string; aliases?: string[] }>(text: string, records: T[]): T[] {
  const words = ` ${normalized(text)} `;
  const matches = records.flatMap((record) => {
    const aliases = [record.name, ...(record.aliases ?? []), ...(fixtureAliases[record.id] ?? [])].map(normalized);
    return aliases.filter(Boolean).flatMap((alias) => {
      const start = words.indexOf(` ${alias} `);
      return start < 0 ? [] : [{ record, start, end: start + alias.length + 2 }];
    });
  });
  const distinct = matches.filter((match) => !matches.some((other) => other.start <= match.start && other.end >= match.end && (other.start < match.start || other.end > match.end)));
  return [...new Map(distinct.map(({ record }) => [record.id, record])).values()];
}

function productName(text: string): string {
  if (/hamper|हैम्पर|हैंपर|हैपर|ಹ್ಯಾಂಪರ್|ಉಡುಗೊರೆ/iu.test(text)) return "Gift Hampers";
  if (/diar(?:y|ies)|डायरी|ಡಿಯರಿ/iu.test(text)) return "Diaries";
  if (/bottles?|बोतल|ಬಾಟಲಿ/iu.test(text)) return "Water Bottles";
  if (/notebooks?|किताब/iu.test(text)) return "Notebooks";
  if (/mugs?|मग/iu.test(text)) return "Mugs";
  if (/boxes|डिब्ब/iu.test(text)) return "Packaging Boxes";
  return "Business sale";
}

function readNumbers(text: string) {
  return numbersIn(text).map((number) => {
    const before = text.slice(Math.max(0, number.index - 24), number.index);
    const after = text.slice(number.end, number.end + 32);
    const tagged = /(?:₹|\b(?:inr|rs\.?))\s*$/iu.test(before) || /^\s*(?:₹|rupees?|rupaye|रुपये|रुपए|ರೂಪಾಯಿ|ರೂ)(?!\p{L})/iu.test(after);
    const negative = /[-−]\s*(?:₹|\b(?:inr|rs\.?))?\s*$/iu.test(before);
    const quantity = !tagged && new RegExp(`^\\s+${productWords.source}`, "iu").test(after);
    const calendar = !tagged && (/[\d]:$/u.test(before) || /^:\d|^-\d|[0-9]-$/u.test(after) || /\d-$/u.test(before) || /\b(?:at|by)\s*$/iu.test(before) || /^\s*(?:am|pm|baje|बजे)\b/iu.test(after));
    return { ...number, paise: negative ? null : number.paise, tagged, quantity, calendar, before, after };
  }).filter(({ calendar }) => !calendar);
}

type ReadNumber = ReturnType<typeof readNumbers>[number];

function likelyPayment(candidates: ReadNumber[]) {
  return candidates.find(({ after }) => /^\s*(?:(?:rupees?|रुपये|ರೂಪಾಯಿ)\s+)?(?:advance|deposit|paid|received|mila|payment aa|पेमेंट|एडवांस|अग्रिम|भुगतान|ಮುನ್ಪಾವತಿ|ಮುಂಗಡ|ಪಾವತಿ)/iu.test(after))
    ?? candidates.find(({ before }) => /(?:advance(?: of)?|deposit(?: of)?|paid|received|payment of|एडवांस|अग्रिम|ಮುಂಗಡ)\s*(?:₹\s*)?$/iu.test(before));
}

function contextSale(text: string, workspace: Workspace, customerId?: string) {
  const explicit = workspace.sales.find(({ reference, id }) => [reference, id].some((value) => value && text.toLowerCase().includes(value.toLowerCase())));
  if (explicit && (!customerId || explicit.customerId === customerId)) return explicit;
  const referenced = workspace.plans.filter(({ status }) => status === "completed").slice(0, 6)
    .flatMap(({ results }) => results.filter(({ type, status }) => type === "sale" && status === "completed"));
  const recent = workspace.sales.find((sale) => sale.id === referenced[0]?.recordId && sale.paidPaise < sale.amountPaise && (!customerId || sale.customerId === customerId));
  if (recent && /\b(?:he|she|they|that|this|isme|usme|usne|unhone|baaki)\b|उसने|इसमें|बाकी|ಅವರು/u.test(text.toLowerCase())) return recent;
  const available = workspace.sales.filter((sale) => sale.customerId === customerId && sale.paidPaise < sale.amountPaise);
  return available.length === 1 ? available[0] : undefined;
}

function accessoryClause(text: string, marker: RegExp) {
  const match = marker.exec(text);
  if (!match) return text;
  const before = text.slice(0, match.index);
  const after = text.slice(match.index);
  const previousBoundary = Math.max(before.lastIndexOf(". "), before.lastIndexOf(" aur "), before.lastIndexOf(" and "), before.lastIndexOf("; "));
  const nextBoundary = after.search(/(?:\. |\s+and\s+|\s+aur\s+|; )/iu);
  return text.slice(previousBoundary < 0 ? 0 : previousBoundary + 2, nextBoundary < 0 ? undefined : match.index + nextBoundary);
}

function singleAmount(candidates: ReadNumber[]) {
  const tagged = candidates.filter((number) => number.tagged);
  return tagged.length === 1 ? tagged[0]?.paise : candidates.length === 1 ? candidates[0]?.paise : null;
}

const onlyDraft = (actions: Action[], summary: string): Draft => ({ actions, summary, clarification: null, metric: null });

export function mockPlan(input: string, language: Language, workspace: Workspace): Draft {
  let text = localDigits(input.normalize("NFKC")).trim();
  const matches = entities(text, workspace.customers);
  const lastMessage = workspace.messages.at(-1);
  const latest = workspace.plans.find((plan) => plan.status === "proposed");
  if (matches.length === 1 && text.length <= 100 && ![saleWords, paymentWords, reminderWords, purchaseWords, expenseWords].some((rule) => rule.test(text)) && lastMessage?.role === "assistant" && /which customer|customer should|कौन से ग्राहक|किस ग्राहक|ಯಾವ ಗ್ರಾಹಕ/iu.test(lastMessage.text)) {
    const previous = [...workspace.messages.slice(0, -1)].reverse().find((message) => message.role === "user");
    if (previous) text = `${previous.text} (${matches[0].name})`;
  }

  if (unsupported.test(text)) return clarify(language, "I can prepare a draft or record an existing transaction. Which internal action would you like?", "मैं मसौदा बना सकता हूँ या हुए लेन-देन को दर्ज कर सकता हूँ। कौन सा काम चाहेंगे?", "ನಾನು ಕರಡು ರಚಿಸಬಹುದು ಅಥವಾ ನಡೆದ ವ್ಯವಹಾರವನ್ನು ದಾಖಲಿಸಬಹುದು. ಯಾವ ಕೆಲಸ ಬೇಕು?");
  const recurring = recurringWords.test(text);
  const detectedMetric = recurring ? null : findMetric(text);
  if (detectedMetric) return {
    ...onlyDraft([], localized(language, "Checking your business records.", "आपके कारोबार के रिकॉर्ड देख रहा हूँ।", "ನಿಮ್ಮ ವ್ಯವಹಾರದ ದಾಖಲೆಗಳನ್ನು ಪರಿಶೀಲಿಸುತ್ತಿದ್ದೇನೆ.")),
    metric: detectedMetric, period: periodOf(text), ...(detectedMetric === "today" ? { taskDate: reminderDate(text, workspace.today) } : {}),
  };

  const numbers = readNumbers(text);
  const monetary = numbers.filter(({ quantity }) => !quantity);
  if (latest && isPlanCorrection(text)) {
    const amount = singleAmount(monetary);
    const amountActions = latest.draft.actions.filter((action) => ["sale", "payment", "expense"].includes(action.type));
    const target = amountActions.length === 1 ? amountActions[0]
      : amountActions.find(({ type }) => type === (paymentWords.test(text) ? "payment" : saleWords.test(text) ? "sale" : expenseWords.test(text) ? "expense" : ""));
    if (amount && target) {
      const actions = latest.draft.actions.map((action) => action.id === target.id && "amountPaise" in action ? { ...action, amountPaise: amount } : action);
      const sale = actions.find((action) => action.type === "sale");
      const payment = actions.find((action): action is Extract<Action, { type: "payment" }> => action.type === "payment" && action.saleId === sale?.id);
      if (!sale || !payment || payment.amountPaise <= sale.amountPaise) return onlyDraft(actions, localized(language, `Updated the pending amount to ${formatMoney(amount)}. Review the revised plan.`, `लंबित राशि ${formatMoney(amount)} कर दी। कृपया योजना देखें।`, `ಬಾಕಿ ಮೊತ್ತವನ್ನು ${formatMoney(amount)} ಗೆ ಬದಲಾಯಿಸಲಾಗಿದೆ. ಯೋಜನೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.`));
    }
    return clarify(language, "Which pending amount should change, and what is the new amount?", "कौन सी लंबित राशि बदलनी है और नई राशि कितनी है?", "ಬಾಕಿ ಇರುವ ಯಾವ ಮೊತ್ತವನ್ನು ಬದಲಿಸಬೇಕು ಮತ್ತು ಹೊಸ ಮೊತ್ತ ಎಷ್ಟು?");
  }

  if (workspace.plans.some((plan) => plan.status === "completed" && normalized(plan.text) === normalized(text) && plan.createdAt.startsWith(workspace.today))) {
    return clarify(language, "This instruction was already completed today. If this is a different transaction, include its details or invoice reference.", "यह निर्देश आज पूरा हो चुका है। अलग लेन-देन है तो उसके विवरण या चालान का नंबर दें।", "ಈ ಸೂಚನೆ ಇಂದು ಪೂರ್ಣಗೊಂಡಿದೆ. ಇದು ಬೇರೆ ವ್ಯವಹಾರವಾದರೆ ಅದರ ವಿವರ ಅಥವಾ ಇನ್ವಾಯ್ಸ್ ಸಂಖ್ಯೆ ನೀಡಿ.");
  }

  const customers = entities(text, workspace.customers);
  const customer = customers.length === 1 ? customers[0] : undefined;
  const soldGoods = /\b(?:sent|delivered)\b[^.;]{0,120}\b(?:hampers?|diaries|bottles?|notebooks?|mugs?|boxes|items?|units?)\b/iu.test(text);
  const saleRequested = saleWords.test(text) || soldGoods;
  const remindRequested = reminderWords.test(text) || recurring;
  const expenseRequested = expenseWords.test(text);
  const paymentRequested = paymentWords.test(text) && (incomingWords.test(text) || (!saleRequested && !remindRequested));
  const purchaseRequested = purchaseWords.test(text);
  if ((saleRequested && !customer) || customers.length > 1) {
    const options = customers.length ? ` (${customers.map(({ name }) => name).join(", ")})` : "";
    return clarify(language, `Which customer should I use${options}?`, `कौन से ग्राहक का नाम इस्तेमाल करूँ${options}?`, `ಯಾವ ಗ್ರಾಹಕರನ್ನು ಬಳಸಬೇಕು${options}?`);
  }

  const actions: Action[] = [];
  const payment = likelyPayment(monetary);
  let sale: Extract<Action, { type: "sale" }> | undefined;
  if (saleRequested && customer) {
    const available = monetary.filter((number) => number !== payment);
    const candidate = available.find(({ before, after }) => /\b(?:total|sale of|worth|order of|for)\s*(?:₹\s*)?$/iu.test(before) || /^(?:\s+)(?:ka (?:order|maal)|की बिक्री|का ऑर्डर)/iu.test(after));
    const amount = candidate?.paise ?? singleAmount(available);
    if (!amount) return clarify(language, "What is the total sale amount in rupees?", "बिक्री की कुल राशि रुपये में कितनी है?", "ಮಾರಾಟದ ಒಟ್ಟು ಮೊತ್ತ ಎಷ್ಟು ರೂಪಾಯಿ?");
    const quantity = numbers.find((number) => number.quantity)?.paise;
    if (quantity != null && quantity % 100) return clarify(language, "How many whole units were sold?", "कितनी पूरी इकाइयाँ बिकीं?", "ಎಷ್ಟು ಪೂರ್ಣ ಘಟಕಗಳು ಮಾರಾಟವಾದವು?");
    sale = { type: "sale", id: "sale", dependsOn: [], customerId: customer.id, amountPaise: amount, item: productName(text.slice(0, purchaseRequested ? purchaseWords.exec(text)?.index : undefined)), quantity: quantity ? quantity / 100 : 1, dueDate: /\b(?:due|vence)\b|देय|ದಿನಾಂಕ/iu.test(text) ? reminderDate(text, workspace.today) : null };
    actions.push(sale);
  }

  let existingSale = sale ? undefined : contextSale(text, workspace, customer?.id);
  if (paymentRequested) {
    const amount = payment?.paise ?? (!sale ? singleAmount(monetary) : null);
    if (!amount) return clarify(language, "How much payment did you receive?", "कितना भुगतान मिला?", "ಎಷ್ಟು ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ?");
    if (!sale && !existingSale) return clarify(language, "Which sale or invoice does this payment belong to? Please give the invoice reference.", "यह भुगतान किस बिक्री या चालान का है? चालान नंबर दें।", "ಈ ಪಾವತಿ ಯಾವ ಮಾರಾಟ ಅಥವಾ ಇನ್ವಾಯ್ಸ್‌ಗೆ ಸೇರಿದೆ? ಅದರ ಸಂಖ್ಯೆ ನೀಡಿ.");
    const available = sale?.amountPaise ?? (existingSale ? existingSale.amountPaise - existingSale.paidPaise : 0);
    if (amount > available) return clarify(language, `The payment exceeds the open balance of ${formatMoney(available)}. What amount should I record?`, `भुगतान ${formatMoney(available)} की बकाया राशि से अधिक है। कितनी राशि दर्ज करूँ?`, `ಪಾವತಿ ${formatMoney(available)} ಬಾಕಿ ಮೊತ್ತಕ್ಕಿಂತ ಹೆಚ್ಚಿದೆ. ಎಷ್ಟು ದಾಖಲಿಸಬೇಕು?`);
    actions.push({ type: "payment", id: "payment", dependsOn: sale ? [sale.id] : [], saleId: sale?.id ?? existingSale!.id, amountPaise: amount });
  }

  if (expenseRequested) {
    const clause = accessoryClause(text, expenseWords);
    const expenseNumbers = readNumbers(clause).filter(({ quantity }) => !quantity);
    const amount = singleAmount(expenseNumbers);
    if (!amount) return clarify(language, "What was the expense amount in rupees?", "खर्च की राशि रुपये में कितनी थी?", "ವೆಚ್ಚದ ಮೊತ್ತ ಎಷ್ಟು ರೂಪಾಯಿ?");
    const category = /transport|shipping|delivery|freight|परिवहन|ढुलाई|ಸಾರಿಗೆ/iu.test(clause) ? "Transport" : /rent|किराया|ಬಾಡಿಗೆ/iu.test(clause) ? "Rent" : /packag|पैकेजिंग|ಪ್ಯಾಕೇಜಿಂಗ್/iu.test(clause) ? "Packaging" : "Other";
    actions.push({ type: "expense", id: "expense", dependsOn: [], amountPaise: amount, category, description: clause.trim().slice(0, 200) });
  }

  if (remindRequested) {
    const clause = accessoryClause(text, reminderWords);
    const date = reminderDate(clause, workspace.today);
    const { time, ambiguous } = reminderTime(clause);
    if (!date) return clarify(language, "What date should I use for the reminder?", "किस तारीख को याद दिलाऊँ?", "ಯಾವ ದಿನಾಂಕಕ್ಕೆ ಜ್ಞಾಪನೆ ಬೇಕು?");
    if (ambiguous) return clarify(language, "Should that reminder be in the morning or evening?", "रिमाइंडर सुबह चाहिए या शाम को?", "ಜ್ಞಾಪನೆ ಬೆಳಿಗ್ಗೆ ಬೇಕೇ ಅಥವಾ ಸಂಜೆಯೇ?");
    existingSale ??= sale ? undefined : contextSale(clause, workspace, customer?.id);
    const contact = customer?.id ?? existingSale?.customerId ?? null;
    const paymentReminder = paymentWords.test(clause) || !!sale;
    const collections = /\b(?:pending collections|outstanding collections)\b|बकाया वसूली|ಬಾಕಿ ಸಂಗ್ರಹ/iu.test(clause);
    const title = collections ? "Review pending collections"
      : paymentReminder ? `Follow up on payment${customer ? ` from ${customer.name}` : ""}` : clause.trim().slice(0, 200);
    actions.push({ type: "reminder", id: "reminder", dependsOn: sale ? (paymentRequested ? [sale.id, "payment"] : [sale.id]) : paymentRequested ? ["payment"] : [], title, date, time, customerId: contact, saleId: sale?.id ?? existingSale?.id ?? null, ...(recurring ? { repeat: "weekly" as const } : {}) });
  }

  if (purchaseRequested) {
    const marker = purchaseWords.exec(text);
    const tail = marker ? text.slice(marker.index) : text;
    const purchaseBoundary = tail.search(/(?:[.;]\s+|\s+(?:and|aur)\s+(?:record|create|remind|supplier|expense)\b)/iu);
    const clause = marker && !/^(?:mang|मंगव|ತರಿಸ)/iu.test(marker[0])
      ? tail.slice(0, purchaseBoundary < 0 ? undefined : purchaseBoundary) : accessoryClause(text, purchaseWords);
    const suppliers = entities(clause, workspace.suppliers);
    const amount = readNumbers(clause).filter(({ quantity }) => quantity).at(-1)?.paise;
    if (!amount || amount % 100) return clarify(language, "How many whole units should the purchase request contain?", "खरीद अनुरोध में कितनी पूरी इकाइयाँ चाहिए?", "ಖರೀದಿ ವಿನಂತಿಯಲ್ಲಿ ಎಷ್ಟು ಪೂರ್ಣ ಘಟಕಗಳು ಬೇಕು?");
    const item = productName(clause);
    if (item === "Business sale") return clarify(language, "Which item should I put in the purchase request?", "खरीद अनुरोध में कौन सा सामान रखें?", "ಖರೀದಿ ವಿನಂತಿಯಲ್ಲಿ ಯಾವ ವಸ್ತುವನ್ನು ಸೇರಿಸಬೇಕು?");
    actions.push({ type: "purchase_request", id: "purchase", dependsOn: [], supplierId: suppliers.length === 1 ? suppliers[0].id : null, item, quantity: amount / 100 });
  }

  if (!actions.length) return clarify(language, "What would you like to record or ask about? You can add a sale, record a payment, set a reminder, or check balances.", "क्या दर्ज करना है या क्या जानना है? बिक्री, भुगतान, रिमाइंडर या बकाया पूछ सकते हैं।", "ನೀವು ಏನು ದಾಖಲಿಸಬೇಕು ಅಥವಾ ಕೇಳಬೇಕು? ಮಾರಾಟ, ಪಾವತಿ, ಜ್ಞಾಪನೆ ಅಥವಾ ಬಾಕಿ ಬಗ್ಗೆ ಕೇಳಬಹುದು.");

  const needsSupplier = actions.some((action) => action.type === "purchase_request" && !action.supplierId);
  const summary = needsSupplier
    ? localized(language, "Review the plan. You can save the purchase request as a draft and assign a supplier later.", "योजना देखें। खरीद अनुरोध का मसौदा रख सकते हैं और आपूर्तिकर्ता बाद में चुन सकते हैं।", "ಯೋಜನೆ ಪರಿಶೀಲಿಸಿ. ಖರೀದಿ ವಿನಂತಿಯನ್ನು ಕರಡಾಗಿ ಉಳಿಸಿ ನಂತರ ಪೂರೈಕೆದಾರರನ್ನು ಆಯ್ಕೆ ಮಾಡಬಹುದು.")
    : localized(language, "Review the proposed actions before confirming.", "पुष्टि करने से पहले प्रस्तावित काम देखें।", "ದೃಢೀಕರಿಸುವ ಮೊದಲು ಸೂಚಿಸಿದ ಕ್ರಮಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.");
  return onlyDraft(actions, summary);
}

export const demoInvoice: Invoice = {
  number: "PCS-2417", supplier: "PackCraft Supplies", customer: "Utsav Corporate Gifts", issueDate: "2026-12-25", dueDate: "2027-01-08",
  purchaseOrder: "PO-1001", lines: [{ item: "Gift Hampers", quantity: 100, unitPaise: 45_000, totalPaise: 4_500_000 }],
  taxPaise: 0, discountPaise: 0, totalPaise: 4_500_000, payment: null,
};

export async function mockInvoice(file: File): Promise<Invoice> {
  if (file.size > 32_768 || !(file.type === "application/json" || file.name.toLowerCase().endsWith(".json"))) {
    throw new Error("Demo mode reads the synthetic invoice sample or a matching JSON fixture. Switch to Sarvam mode to extract PDFs and invoice photos.");
  }
  const raw: unknown = await file.text().then((text) => JSON.parse(text)).catch(() => null);
  const result = invoiceSchema.safeParse(raw);
  if (!result.success) throw new Error("The demo invoice JSON does not match the invoice format.");
  return result.data;
}
