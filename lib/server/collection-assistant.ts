import { collectionQueue, dueForCollection } from "../collections";
import { formatMoney, type Language, type Workspace } from "../contracts";
import { localized, normalized } from "./ai/values";

const payment = /\b(?:payments?|collections?|vasooli|vasuli|paisa|paise|balance|dues?)\b|पैसे|भुगतान|पेमेंट|वसूली|ಬಾಕಿ|ಹಣ|ಪಾವತಿ/u;
const who = /\b(?:who|whom|which customers?|kis|kisse|kaun)\b|किस|किनसे|कौन|ಯಾರ|ಯಾವ ಗ್ರಾಹ/u;
const followUp = /\b(?:collect|follow ?up|chase|owe[sd]?|vasooli|vasuli|lena|leni|maangna)\b|लेना|लेनी|वसूली|फॉलो|ಮಾಡಬೇಕು|ವಸೂಲಿ|ಪಡೆಯ|ಕೇಳ|ಫಾಲೋ/u;
const today = /\b(?:today|aaj)\b|आज|ಇಂದು|ಇವತ್ತು/u;
const reminders = /\b(?:reminders?|messages?)\b|रिमाइंडर|संदेश|ಜ್ಞಾಪನೆ|ರಿಮೈಂಡರ್|ಸಂದೇಶ/u;
const draft = /\b(?:prepare|create|draft|write|make|send|bana[o]?|bhejo|bhej)\b|बना|तैयार|भेज|ತಯಾರ|ಮಾಡಿ|ಕಳುಹಿ/u;
const otherIntent = /\b(?:paid|made a payment|received|collected|sold|advance|expenses?|record|spent|suppliers?|payables?|remind me|set|every|largest|most|sabse|tomorrow|yesterday|month|week|mila|kharcha)\b|मिला|दर्ज|खर्च|सबसे|मुझे|हर |पिछले|ಸ್ವೀಕರಿ|ಖರ್ಚು|ಪ್ರತಿ|ಹೆಚ್ಚು/u;
const outgoing = /\b(?:i owe|we owe|i pay|we pay|dena|deni|dene|karni|karna)\b|देना|देनी|देने|करनी|करना|ಕೊಡಬೇಕು|ಪಾವತಿಸಬೇಕು|ಪಾವತಿ ಮಾಡಬೇಕು/u;

/** Only read the scoped ledger here. Draft preparation and review happen in Vasooli. */
export function collectionReply(input: string, language: Language, data: Workspace) {
  const text = normalized(input);
  if (otherIntent.test(text)) return null;
  const prepare = reminders.test(text) && draft.test(text) && payment.test(text);
  if (!prepare && outgoing.test(text) && !/follow ?up|फॉलो|ಫಾಲೋ/u.test(text)) return null;
  const queue = (who.test(text) && (followUp.test(text) || (today.test(text) && payment.test(text))))
    || (today.test(text) && /\b(?:collections|follow ?ups|vasooli|vasuli)\b|वसूली|ವಸೂಲಿ/u.test(text));
  const lookup = /\b(?:how much|kitna|kitne|balance|outstanding)\b|कितन|ಎಷ್ಟು/u.test(text)
    && /\b(?:owe[sd]?|outstanding|lena|baaki|balance)\b|बाकी|बकाया|ಬಾಕಿ/u.test(text);
  if (!prepare && !queue && !lookup) return null;

  const say = (english: string, hindi: string, kannada: string) => localized(language, english, hindi, kannada);
  const contains = (value: string) => {
    const term = normalized(value);
    return !!term && ` ${text} `.includes(` ${term} `);
  };
  const invoices = data.sales.filter(sale => contains(sale.reference));
  const customers = data.customers.filter(customer => [customer.name, ...customer.aliases].some(contains));
  const invoice = invoices[0];
  const customer = customers[0];
  const bulk = /\b(?:everyone|all|sabko|sabhi)\b|सभी|सबको|ಎಲ್ಲ/u.test(text)
    || (/\b(?:reminders|messages)\b/u.test(text) && !/\b(?:for (?!today\b)|to |ko\b)/u.test(text));
  const unknownReference = !invoice && /\b(?:inv|invoice) ?\d+\b/u.test(text);
  if (invoices.length > 1 || customers.length > 1 || (invoice && customer && invoice.customerId !== customer.id)
      || unknownReference || (!invoice && !customer && !queue && !bulk)) {
    return { text: say("Please give one exact invoice reference so I can check the balance.", "बकाया देखने के लिए एक सही बिल नंबर बताएं।", "ಬಾಕಿ ನೋಡಲು ಸರಿಯಾದ ಒಂದು ಬಿಲ್ ಸಂಖ್ಯೆ ನೀಡಿ.") };
  }

  const named = !!(invoice || customer);
  const rows = collectionQueue(data).filter(row => {
    if (invoice) return row.sale.id === invoice.id;
    if (customer) return row.customer.id === customer.id;
    return dueForCollection(row, data.today);
  });
  const filter = invoice?.reference ?? customer?.id ?? (prepare && rows.length ? "drafts" : "today");
  if (!rows.length) return {
    filter,
    text: named ? say("There is no outstanding balance.", "कोई रकम बाकी नहीं है।", "ಯಾವುದೇ ಬಾಕಿ ಇಲ್ಲ.")
      : say("No payment follow-ups are due today.", "आज किसी से भुगतान के लिए संपर्क नहीं करना है।", "ಇಂದು ಪಾವತಿಗಾಗಿ ಯಾರನ್ನೂ ಸಂಪರ್ಕಿಸುವ ಅಗತ್ಯವಿಲ್ಲ."),
  };

  const total = formatMoney(rows.reduce((sum, row) => sum + row.balance, 0));
  const lines = [named ? say(`Outstanding balance **${total}**`, `कुल बकाया **${total}**`, `ಒಟ್ಟು ಬಾಕಿ **${total}**`)
    : say(`Today’s payment follow-ups **${total}**`, `आज की वसूली **${total}**`, `ಇಂದಿನ ವಸೂಲಿ **${total}**`)];
  for (const row of rows.slice(0, 5)) {
    const promise = row.missed ? say(" · missed promise", " · वादे की तारीख बीत गई", " · ಮಾತು ಕೊಟ್ಟ ದಿನಾಂಕ ಮೀರಿದೆ") : "";
    const detail = `${row.customer.name} · ${row.sale.reference} · ${formatMoney(row.balance)}${promise}`;
    if (lines.join("\n").length + detail.length > 1300) break;
    lines.push(detail);
  }
  const remaining = rows.length - lines.length + 1;
  if (remaining) lines.push(say(`See ${remaining} more in Vasooli.`, `वसूली में ${remaining} और बिल देखें।`, `ವಸೂಲಿಯಲ್ಲಿ ಇನ್ನೂ ${remaining} ಬಿಲ್ ನೋಡಿ.`));
  if (prepare) lines.push(say("Open Vasooli to choose the language and review each draft. Nothing has been sent.", "वसूली में भाषा चुनें और हर संदेश देखें। कोई संदेश नहीं भेजा गया है।", "ವಸೂಲಿಯಲ್ಲಿ ಭಾಷೆ ಆಯ್ಕೆ ಮಾಡಿ ಪ್ರತಿ ಕರಡನ್ನು ಪರಿಶೀಲಿಸಿ. ಯಾವುದೇ ಸಂದೇಶ ಕಳುಹಿಸಿಲ್ಲ."));
  return { text: lines.join("\n"), filter };
}
