import type { NextRequest } from "next/server";
import { z } from "zod";
import { draftSchema, languageSchema, type AssistantReply } from "@/lib/contracts";
import { needsRuleClarification, parseRule } from "@/lib/rule-parser";
import { isPlanCorrection, planInstruction } from "@/lib/server/ai";
import { localized } from "@/lib/server/ai/values";
import { answerMetric } from "@/lib/server/answers";
import { collectionReply } from "@/lib/server/collection-assistant";
import { intelligenceReply } from "@/lib/server/intelligence-assistant";
import { endpoint, json, readJson, requireSession, sameOrigin, workspace } from "@/lib/server/http";
import { saveMessage, savePlan } from "@/lib/server/store";
import { assistantV3 } from "@/lib/server/v3/assistant";

const instruction = z.object({ text: z.string().trim().min(1).max(2000), language: languageSchema, contextId:z.string().max(200).optional() });

export function POST(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    const { text, language, contextId } = instruction.parse(await readJson(request));
    const data = await workspace(id);
    const review = assistantV3(text,language,data,contextId);
    if (review) {
      // Quote and stock requests can only navigate to a review. Never pass them
      // through the financial planner, even if the related module is disabled.
      await saveMessage(id,"user",text);
      await saveMessage(id,"assistant",review.text,undefined,undefined,review.handoff);
      return json<AssistantReply>({text:review.text,source:data.mode,workspace:await workspace(id)});
    }
    const rule = parseRule(text);
    if (rule || needsRuleClarification(text)) {
      const reply = rule
        ? localized(language, "Review the rule and preview its effects in Autopilot. I haven’t activated this rule.", "ऑटोपायलट में नियम और उसका असर देखें। अभी नियम चालू नहीं हुआ है।", "ಆಟೋಪೈಲಟ್‌ನಲ್ಲಿ ನಿಯಮ ಮತ್ತು ಅದರ ಪರಿಣಾಮ ಪರಿಶೀಲಿಸಿ. ನಿಯಮ ಇನ್ನೂ ಸಕ್ರಿಯವಾಗಿಲ್ಲ.")
        : localized(language, "I couldn’t match that to one supported rule. Try “Every Monday summarize pending collections”.", "एक नियम समझ नहीं आया। ऐसा लिखें “Har Monday pending collections ka summary banao”.", "ಒಂದೇ ನಿಯಮ ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. “Every Monday summarize pending collections” ಎಂದು ಬರೆಯಿರಿ.");
      const requestId = rule ? `autopilot:${crypto.randomUUID()}` : undefined;
      await saveMessage(id, "user", text, undefined, requestId);
      await saveMessage(id, "assistant", reply, undefined, requestId && `${requestId}:review`);
      return json<AssistantReply>({ text: reply, source: data.mode, workspace: await workspace(id) });
    }
    const answer = intelligenceReply(text, language, data) ?? collectionReply(text, language, data);
    if (answer) {
      await saveMessage(id, "user", text);
      // Server-issued message IDs keep the review link available in conversation history.
      const messageId = "target" in answer ? `intelligence:${answer.target}:${crypto.randomUUID()}`
        : answer.filter ? `vasooli:${crypto.randomUUID()}:${answer.filter}` : undefined;
      await saveMessage(id, "assistant", answer.text, undefined, messageId);
      return json<AssistantReply>({ text: answer.text, source: data.mode, workspace: await workspace(id) });
    }
    const pending = data.plans.find((plan) => plan.status === "proposed" && plan.text === text);
    if (pending) return json<AssistantReply>({ text: pending.draft.summary, plan: pending, source: data.mode, workspace: data });

    const draft = draftSchema.parse(await planInstruction(text, language, data));
    await saveMessage(id, "user", text);
    const previous = isPlanCorrection(text) ? data.plans.find((plan) => plan.status === "proposed") : undefined;
    const plan = !draft.clarification && draft.actions.length ? await savePlan(id, text, draft, previous?.id) : undefined;
    const reply = draft.clarification ?? (draft.metric ? answerMetric(draft, data, language) : draft.summary);
    await saveMessage(id, "assistant", reply, plan?.id);
    return json<AssistantReply>({ text: reply, plan, source: data.mode, workspace: await workspace(id) });
  });
}
