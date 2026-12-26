import type { RuleSpec } from "./contracts";

const weekdays = [
  ["sunday", "raviwar", "ravivar"], ["monday", "somwar", "somvar"],
  ["tuesday", "mangalwar", "mangalvar"], ["wednesday", "budhwar", "budhvar"],
  ["thursday", "guruwar", "guruvar"], ["friday", "shukrawar", "shukravar"],
  ["saturday", "shaniwar", "shanivar"],
];

const weekly = /^(?:every|each|har) ([a-z]+) (?:ko )?(.+)$/u;
const summary = /^(?:summari[sz]e (?:all )?(?:pending |outstanding )?collections|(?:prepare |show me |give me )?(?:a )?(?:summary of (?:pending |outstanding )?collections|(?:pending |outstanding )?collections? summary)|(?:pending |outstanding )?collections? (?:ka |ki )?summary (?:banao|dikhao|dena))$/u;
const receiptAction = /^(?:(?:draft|prepare|create) (?:a )?receipt(?: draft)?|receipt (?:ka )?(?:draft |ready )?(?:banao|banana|rakhna))$/u;
const receiptEvent = /^(?:(?:on |for |after )?(?:every|each) (?:new )?(?:customer )?payment(?: received)?|(?:when|whenever) (?:a |any )?(?:new )?(?:customer )?payment (?:is received|comes in|is recorded)|(?:when|whenever) (?:a |any )?customer (?:pays|makes a payment)|har (?:naye )?(?:customer )?payment (?:par|pe)|jab bhi (?:customer )?payment (?:aaye|mile))$/u;

const overdue = /^(?:when|whenever|if|agar|jab bhi|for every) (?:(?:a|an|any|koi) )?(?:customer )?(?:payment|invoice) (?:(?:is|becomes|gets|reaches) )?([1-9]\d{0,2}) (?:days?|din) (?:overdue|late)(?: ho (?:jaaye|jaye|jayein))?$/u;
const missed = /^(?:(?:when|whenever|if) (?:(?:a|any|the) )?(?:customer misses (?:a |their )?(?:payment promise|promise to pay|promised payment(?: date)?)|(?:payment promise|promised payment) is missed)|(?:agar|jab bhi) (?:koi )?customer (?:payment )?promise miss kare)$/u;
const reminder = /^(?:remind me|alert me|notify me|(?:create|add) (?:a )?(?:reminder|follow up(?: task)?)|(?:mujhe )?yaad (?:dilana|dilao|dila dena)|reminder (?:banao|lagao))$/u;
const message = /^(?:(?:draft|prepare|write|create) (?:a )?(?:whatsapp )?(?:(?:payment )?(?:message|reminder)|draft)(?: for (?:the )?customer)?|(?:customer ke liye )?(?:whatsapp )?(?:message|reminder) (?:ready rakhna|draft (?:karna|karo)|banao))$/u;

function followUpAction(action: string) {
  const parts = action.split(/ (?:and|aur) /u);
  if (parts.length === 1 && reminder.test(action)) return false;
  if (parts.length === 2 && reminder.test(parts[0]) && message.test(parts[1])) return true;
  return null;
}

// Match complete clauses, never a substring. Unparsed conditions, extra actions and
// negations must not silently turn into broader rules.
export function parseRule(input: string): RuleSpec | null {
  if (input.length > 2000) return null;
  const text = input.normalize("NFKC").toLowerCase().trim()
    .replace(/[.!]$/u, "").replace(/,\s+/gu, " ").replace(/follow-up/gu, "follow up")
    .replace(/\s+/gu, " ").replace(/^please /u, "");
  const schedule = weekly.exec(text);
  if (schedule && summary.test(schedule[2])) {
    const threshold = weekdays.findIndex(names => names.includes(schedule[1]));
    return threshold < 0 ? null : { kind: "weekly", threshold, draft: false };
  }

  const variance = /^flag (?:supplier )?invoices (?:that are )?(?:more than |over )?([1-9]\d{0,2}) ?(?:%|percent) (?:above|over|higher than) (?:the |their )?(?:po|purchase order)(?: total)?$/u.exec(text)
    ?? /^flag (?:supplier )?invoices (?:that )?(?:exceed|exceeding) (?:their |the )?(?:po|purchase order)(?: total)? by (?:more than )?([1-9]\d{0,2}) ?(?:%|percent)$/u.exec(text)
    ?? /^(?:if|when) an invoice exceeds (?:its |the )?(?:po|purchase order)(?: total)? by (?:more than )?([1-9]\d{0,2}) ?(?:%|percent) (?:then )?(?:flag it|alert me)$/u.exec(text)
    ?? /^(?:agar|jab bhi) invoice po se ([1-9]\d{0,2}) ?(?:%|percent) (?:zyada|jyada) ho (?:toh? )?flag (?:karo|karna)$/u.exec(text);
  if (variance) {
    const threshold = Number(variance[1]);
    return threshold <= 100 ? { kind: "discrepancy", threshold, draft: false } : null;
  }

  // Both “when ... remind me” and “remind me when ...” use the same grammar.
  const eventFirst = /^(?:if|when|whenever|on|for|every|each|after|agar|jab|har) /u.test(text);
  const boundary = eventFirst
    ? text.search(/ (?:then|toh?|remind|alert|notify|create|add|mujhe|yaad|reminder|draft|prepare|receipt) (?!pay\b)/u)
    : text.search(/ (?:if|when|whenever|on|for every|for each|every|each|after|agar|jab|har) /u);
  if (boundary < 0) return null;
  const event = eventFirst ? text.slice(0, boundary) : text.slice(boundary + 1);
  const action = eventFirst ? text.slice(boundary + 1).replace(/^(?:then|toh?) /u, "") : text.slice(0, boundary);
  if (receiptEvent.test(event) && receiptAction.test(action)) return { kind: "receipt", threshold: 0, draft: true };
  const draft = followUpAction(action);
  if (draft === null) return null;
  const late = overdue.exec(event.replace(/overdue (?:by|for) (\d+ days?)$/u, "$1 overdue"));
  if (late && Number(late[1]) <= 365) return { kind: "overdue", threshold: Number(late[1]), draft };
  if (missed.test(event)) return { kind: "missed", threshold: 0, draft };
  return null;
}

// Unsupported automation requests should not reach the one-off transaction planner.
export function needsRuleClarification(input: string) {
  const text = input.toLowerCase();
  if (/\b(?:autopilot|automate|automation|create a rule|set up a rule)\b/u.test(text)) return true;
  if (!/\b(?:if|when|whenever|every|each|agar|jab bhi|har|flag)\b/u.test(text)) return false;
  if (!/\b(?:remind|reminder|notify|alert|yaad|draft|send|prepare|summary|summari[sz]e|create|flag|bhejo|banao|banana|ready)\b/u.test(text)) return false;
  return /\b(?:overdue|promises?|promised|receipts?|po|purchase order|summari[sz]e|summary)\b/u.test(text);
}
