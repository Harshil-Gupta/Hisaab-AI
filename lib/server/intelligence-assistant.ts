import { forecastSchema, formatMoney, type ForecastInputs, type Language, type Workspace } from "../contracts";
import { defaultForecast, forecast } from "../intelligence";
import { localDigits, localized, numbersIn } from "./ai/values";

const margin = /\b(?:margins?|unit economics|break[ -]?even|profit simulator)\b|मार्जिन|मार्जीन|ಲಾಭಾಂಶ|ಮಾರ್ಜಿನ್/u;
const projection = /\b(?:forecast|cash ?flow projection|cash projection|projected cash|cash outlook|cash kitna bachega|kitna cash bachega)\b|कैश फोरकास्ट|नकदी का अनुमान|कितना कैश बचेगा|नकदी बचेगी|ನಗದು ಮುನ್ಸೂಚನೆ|ನಗದು ಎಷ್ಟು ಉಳಿಯುತ್ತದೆ/u;
const spend = /\b(?:afford|spend|spending|kharch(?:a)?)\b|खर्च|ಖರ್ಚು|ವೆಚ್ಚ/u;
const hypothetical = /\b(?:can i|can we|could i|could we|what if|afford|sakta|sakti|sakte|agar)\b|सकत|अगर|ಬಹುದ|ಮಾಡಿದರೆ/u;
const transaction = /\b(?:record|book|log|spent|paid|received|sold|remind me|yaad dilana|kiya)\b|दर्ज|किया|याद दिला|ದಾಖಲಿ|ಪಡೆದ|ಮಾಡಿದೆ/u;
const period = /(?<![\d.+-])(\d+)[ -]*(?:days?\b|din\b|दिन|ದಿನ)/gu;

// Remove the horizon before reading currency. A day count is never a spend.
function scenarioInputs(text: string, defaults: ForecastInputs, spending: boolean) {
  const periods = [...text.matchAll(period)];
  const horizon = periods.length ? Number(periods[0][1]) : defaults.horizon;
  if (periods.length > 1 || ![7, 14, 30].includes(horizon)) return null;
  const rest = text.replace(period, " ");
  if (/[−%$€£]|[-+]\s*₹|\b(?:usd|percent|daily|monthly|weekly|every|days?|weeks?|months?|din|hafte|kal|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|(?<![\p{L}\p{M}])(?:दिन|हफ्त|महीन|ದಿನ|ತಿಂಗಳ)/u.test(rest)) return null;
  const amounts = numbersIn(rest);
  if (amounts.length !== (spending ? 1 : 0)) return null;
  const spendPaise = spending ? amounts[0].paise : defaults.spendPaise;
  if (spendPaise === null) return null;
  const parsed = forecastSchema.safeParse({
    ...defaults, horizon, spendPaise,
    expensePaise: Math.round(defaults.expensePaise * horizon / defaults.horizon),
  });
  return parsed.success ? parsed.data : null;
}

export function intelligenceReply(input: string, language: Language, data: Workspace): {
  target: "forecast" | "margin"; text: string;
} | null {
  const text = localDigits(input.normalize("NFKC").toLowerCase().trim());
  const say = (english: string, hindi: string, kannada: string) => localized(language, english, hindi, kannada);
  if (transaction.test(text)) return null;
  if (margin.test(text)) return { target: "margin", text: say(
    "Use the margin simulator to compare selling price, costs and quantity. It won’t change your ledger.",
    "मार्जिन सिम्युलेटर में बिक्री मूल्य, लागत और मात्रा की तुलना करें। बही में कोई बदलाव नहीं होगा।",
    "ಮಾರ್ಜಿನ್ ಸಿಮ್ಯುಲೇಟರ್‌ನಲ್ಲಿ ಮಾರಾಟದ ಬೆಲೆ, ವೆಚ್ಚ ಮತ್ತು ಪ್ರಮಾಣ ಹೋಲಿಸಿ. ಲೆಕ್ಕದಲ್ಲಿ ಬದಲಾವಣೆ ಆಗುವುದಿಲ್ಲ.",
  ) };
  const spending = spend.test(text);
  if (!projection.test(text) && !(spending && hypothetical.test(text))) return null;

  const inputs = scenarioInputs(text, defaultForecast(data), spending);
  if (!inputs) return { target: "forecast", text: say(
    "Use one positive rupee amount for today’s spend and a 7, 14 or 30 day forecast. For example, “Can I spend ₹5,000 in the next 7 days?”",
    "आज के खर्च की एक राशि रुपये में और 7, 14 या 30 दिन की अवधि बताएं।",
    "ಇಂದಿನ ಖರ್ಚಿಗೆ ಒಂದೇ ಮೊತ್ತವನ್ನು ರೂಪಾಯಿಯಲ್ಲಿ ಮತ್ತು 7, 14 ಅಥವಾ 30 ದಿನಗಳ ಅವಧಿ ತಿಳಿಸಿ.",
  ) };
  if (inputs.openingPaise === null || inputs.asOf !== data.today) return { target: "forecast", text: say(
    "Enter and save today’s opening cash balance in Forecast, then ask again. The ledger alone can’t tell me your available cash.",
    "पहले फ़ोरकास्ट में आज का शुरुआती नकद बैलेंस भरकर सेव करें, फिर दोबारा पूछें।",
    "ಮೊದಲು ಫೋರ್‌ಕಾಸ್ಟ್‌ನಲ್ಲಿ ಇಂದಿನ ಆರಂಭಿಕ ನಗದು ಮೊತ್ತ ನಮೂದಿಸಿ ಉಳಿಸಿ. ನಂತರ ಮತ್ತೆ ಕೇಳಿ.",
  ) };
  const result = forecast(data, inputs);
  const days = inputs.horizon;
  const planned = formatMoney(inputs.spendPaise);
  const opening = formatMoney(inputs.openingPaise);
  const suppliers = formatMoney(result.supplierPaise);
  const expenses = formatMoney(inputs.expensePaise);
  const lines = [say(
    `**${days}-day cash forecast** assuming ${planned} spent today.`,
    `**${days} दिन का नकदी अनुमान** आज ${planned} खर्च मानकर।`,
    `**${days} ದಿನಗಳ ನಗದು ಅಂದಾಜು** ಇಂದು ${planned} ಖರ್ಚು ಎಂದು ಪರಿಗಣಿಸಿ.`,
  ), say(
    `Opening ${opening} · supplier dues ${suppliers} · expenses ${expenses}`,
    `शुरुआत ${opening} · सप्लायर को देय ${suppliers} · खर्च ${expenses}`,
    `ಆರಂಭ ${opening} · ಪೂರೈಕೆದಾರರಿಗೆ ಬಾಕಿ ${suppliers} · ವೆಚ್ಚ ${expenses}`,
  )];
  for (const scenario of result.scenarios) {
    if (scenario.minimumPaise === null || scenario.closingPaise === null) continue;
    const rate = scenario.rate + "%";
    const closing = formatMoney(scenario.closingPaise);
    const low = formatMoney(scenario.minimumPaise);
    const gap = scenario.firstShortfall;
    lines.push(say(
      `${rate} collected · low ${low} · close ${closing}`,
      `${rate} वसूली · न्यूनतम ${low} · अंत में ${closing}`,
      `${rate} ವಸೂಲಿ · ಕನಿಷ್ಠ ${low} · ಕೊನೆಯಲ್ಲಿ ${closing}`,
    ) + (gap ? say(` · first shortfall ${gap}`, ` · पहली कमी ${gap}`, ` · ಮೊದಲ ಕೊರತೆ ${gap}`) : ""));
  }
  if (result.scenarios.every(row => row.minimumPaise !== null && row.minimumPaise >= 0)) {
    lines.push(say("Cash stays nonnegative in all three scenarios.", "तीनों अनुमानों में नकदी शून्य से कम नहीं होती।", "ಮೂರು ಅಂದಾಜುಗಳಲ್ಲೂ ನಗದು ಶೂನ್ಯಕ್ಕಿಂತ ಕಡಿಮೆಯಾಗುವುದಿಲ್ಲ."));
  }
  lines.push(say("These estimates leave your saved forecast unchanged.", "सेव किया गया अनुमान नहीं बदला है।", "ಉಳಿಸಿದ ಅಂದಾಜು ಬದಲಾಗಿಲ್ಲ."));
  return { target: "forecast", text: lines.join("\n") };
}
