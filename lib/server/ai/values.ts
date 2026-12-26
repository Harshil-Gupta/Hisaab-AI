import type { Language } from "../../contracts";

const digitSets = ["०१२३४५६७८९", "೦೧೨೩೪೫೬೭೮೯"];

export function localDigits(value: string): string {
  return value.replace(/[०-९೦-೯]/g, (digit) => String(digitSets.find((set) => set.includes(digit))?.indexOf(digit)));
}

export function normalized(value: string): string {
  return localDigits(value.normalize("NFKC")).toLocaleLowerCase("en-IN")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

const spokenNumbers: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, cheh: 6, saat: 7, aath: 8, nau: 9,
  das: 10, gyarah: 11, barah: 12, pandrah: 15, bees: 20, tees: 30, chaalis: 40, pachaas: 50,
  pachis: 25, pachees: 25, saath: 60, sattar: 70, assi: 80, nabbe: 90,
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9,
  दस: 10, पंद्रह: 15, पन्द्रह: 15, बीस: 20, पच्चीस: 25, तीस: 30, चालीस: 40, पचास: 50,
  साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90,
  ಒಂದು: 1, ಎರಡು: 2, ಮೂರು: 3, ನಾಲ್ಕು: 4, ಐದು: 5, ಹತ್ತು: 10, ಹದಿನೈದು: 15,
  ಇಪ್ಪತ್ತು: 20, ಮೂವತ್ತು: 30, ಐವತ್ತು: 50, ಎಂಭತ್ತು: 80,
};

const scales: Record<string, number> = {
  hundred: 100, sau: 100, सौ: 100, ನೂರು: 100,
  thousand: 1_000, hazaar: 1_000, hazar: 1_000, हजार: 1_000, हज़ार: 1_000, ಸಾವಿರ: 1_000, k: 1_000,
  lakh: 100_000, lakhs: 100_000, lac: 100_000, लाख: 100_000, ಲಕ್ಷ: 100_000,
  crore: 10_000_000, crores: 10_000_000, करोड़: 10_000_000, ಕೋಟಿ: 10_000_000,
};

const identifyNumber = new RegExp(`(?<![\\p{L}\\p{M}\\d])(?:[+-]?\\d[\\d,]*(?:\\.\\d+)?(?:\\s*(?:${Object.keys(scales).join("|")}))?|(?:${Object.keys(spokenNumbers).join("|")})(?:[ -]+(?:${Object.keys(spokenNumbers).join("|")}))?(?:\\s+(?:${Object.keys(scales).join("|")}))?)(?![\\p{L}\\p{M}\\d])`, "giu");
const scaleSuffix = new RegExp(`(\\d)(${Object.keys(scales).join("|")})$`, "u");

export function amountPaise(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = localDigits(String(value)).toLocaleLowerCase("en-IN").trim()
    .replace(/^(?:₹|inr\s*|rs\.?\s*)/iu, "")
    .replace(/\s*(?:rupees?|rupaye|रुपये|रुपए|रुपया|ರೂಪಾಯಿ|ರೂ)\.?$/iu, "")
    .trim().replace(scaleSuffix, "$1 $2");
  const tokens = text.split(/[\s-]+/u);
  const scale = scales[tokens.at(-1) ?? ""];
  if (scale) tokens.pop();
  if (scale && /^[+-]?\d/u.test(text) && !/^[+-]?\d[\d,]*(?:\.\d+)?\s/u.test(text)) return null;
  const base = scale ? (text.match(/^[+-]?\d[\d,]*(?:\.\d+)?(?=\s)/u)?.[0] ?? tokens.join(" ")) : text;
  if (base.includes(",") && !/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/u.test(base)) return null;
  const numberText = base.replace(/,/g, "");
  const digits = /^(\d+)(?:\.(\d{1,2}))?$/u.exec(numberText);
  if (digits) {
    const paise = (Number(digits[1]) * 100 + Number((digits[2] ?? "").padEnd(2, "0"))) * (scale ?? 1);
    return Number.isSafeInteger(paise) && paise > 0 && paise <= 1_000_000_000_000 ? paise : null;
  }
  if (!scale) return null;
  const words = base.split(/[\s-]+/u);
  if (words.some((word) => !Object.hasOwn(spokenNumbers, word))) return null;
  const paise = words.reduce((total, word) => total + spokenNumbers[word], 0) * scale * 100;
  return paise > 0 && paise <= 1_000_000_000_000 ? paise : null;
}

export function numbersIn(text: string) {
  return Array.from(localDigits(text).matchAll(identifyNumber), (match) => {
    const value = match[0].trim().replace(/,+$/u, "");
    const index = match.index;
    return { value, index, end: index + value.length, paise: amountPaise(value) };
  }).filter(({ value }) => /\d/u.test(value) || amountPaise(value) !== null);
}

export function isPlanCorrection(text: string): boolean {
  const instruction = text.trim();
  const explicit = /\b(?:correct|change|update|revise|amend|replace)\s+(?:(?:the|that|this|my|pending|proposed|previous)\s+)*(?:(?:sale|payment|expense|transaction|order)\s+)?(?:amount|total|value|sale|payment|expense|transaction)\b|\b(?:change|correct|make)\s+(?:that|it)\s+(?:to\s+)?|राशि बदल|रकम बदल|ಮೊತ್ತ ಬದಲಾ/iu;
  if (explicit.test(instruction)) return true;
  if (/\b(?:another|new|also)\s+(?:sale|payment|expense|reminder|transaction)\b|\b(?:add|create|record|log|schedule|book)\s+(?:a|an|another|new)\b/iu.test(instruction)) return false;
  if (!numbersIn(instruction).some(({ paise }) => paise != null)) return false;
  return /^(?:sorry\b|actually\b|i meant\b|nahi\b|correction\b|माफ़?|गलती|नहीं|ಕ್ಷಮಿಸಿ)|\binstead\s*[.!]?$/iu.test(instruction);
}

export function shiftedDate(date: string, days: number): string {
  const time = new Date(`${date}T00:00:00Z`);
  time.setUTCDate(time.getUTCDate() + days);
  return time.toISOString().slice(0, 10);
}

const weekDays = [
  ["sunday", "raviwar", "ravivar", "रविवार", "ಭಾನುವಾರ"],
  ["monday", "somvar", "somwar", "सोमवार", "ಸೋಮವಾರ"],
  ["tuesday", "mangalvar", "mangalwar", "मंगलवार", "ಮಂಗಳವಾರ"],
  ["wednesday", "budhvar", "budhwar", "बुधवार", "ಬುಧವಾರ"],
  ["thursday", "guruvar", "guruwar", "गुरुवार", "ಗುರುವಾರ"],
  ["friday", "shukravar", "shukrawar", "शुक्रवार", "ಶುಕ್ರವಾರ"],
  ["saturday", "shanivar", "shaniwar", "शनिवार", "ಶನಿವಾರ"],
];

export function reminderDate(text: string, today: string): string | null {
  const absolute = /\b\d{4}-\d{2}-\d{2}\b/u.exec(text)?.[0];
  if (absolute) {
    const date = new Date(`${absolute}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === absolute && absolute >= today ? absolute : null;
  }
  const words = ` ${normalized(text)} `;
  const day = weekDays.findIndex((names) => names.some((name) => words.includes(` ${name} `)));
  if (day >= 0) {
    const current = new Date(`${today}T00:00:00Z`).getUTCDay();
    return shiftedDate(today, (day - current + 7) % 7 || 7);
  }
  if (/\b(?:today|aaj)\b|आज|ಇಂದು/u.test(words)) return today;
  if (/\b(?:day after tomorrow|parso)\b|परसों|ನಾಡಿದ್ದು/u.test(words)) return shiftedDate(today, 2);
  if (/\b(?:tomorrow|kal)\b|कल|ನಾಳೆ/u.test(words)) return shiftedDate(today, 1);
  return null;
}

export function reminderTime(text: string): { time: string | null; ambiguous: boolean } {
  const time = /(?:\bat\s+|\bby\s+|(?<![\d:]))(2[0-3]|[01]?\d)(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?(?=\s*(?:baje|बजे)|\b)/iu;
  const candidates = Array.from(localDigits(text).matchAll(new RegExp(time.source, "giu")));
  const match = candidates.find((candidate) => candidate[2] || candidate[3] || /^(?:at|by)\b/iu.test(candidate[0]) || /^(?:\s+)?(?:baje|बजे)/iu.test(text.slice((candidate.index ?? 0) + candidate[0].length)));
  if (!match) return { time: null, ambiguous: false };
  let hour = Number(match[1]);
  const minutes = match[2] ?? "00";
  const period = match[3]?.toLowerCase().startsWith("a") ? "am" : match[3] ? "pm"
    : /\b(?:morning|subah)\b|सुबह|ಬೆಳಿಗ್ಗೆ/iu.test(text) ? "am"
    : /\b(?:evening|raat|afternoon|shaam)\b|शाम|रात|ಸಂಜೆ/iu.test(text) ? "pm" : null;
  if (!period && !match[2] && hour > 0 && hour <= 12) return { time: null, ambiguous: true };
  if (period) {
    if (hour < 1 || hour > 12) return { time: null, ambiguous: true };
    hour = hour % 12 + (period === "pm" ? 12 : 0);
  }
  return { time: `${String(hour).padStart(2, "0")}:${minutes}`, ambiguous: false };
}

export function localized(language: Language, english: string, hindi: string, kannada: string): string {
  return language === "kn-IN" ? kannada : language === "en-IN" ? english : hindi;
}
