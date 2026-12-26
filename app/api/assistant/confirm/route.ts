import type { NextRequest } from "next/server";
import { z } from "zod";
import { languageSchema, type AssistantReply } from "@/lib/contracts";
import { executionReply } from "@/lib/server/answers";
import { endpoint, HttpError, json, readJson, requireSession, sameOrigin, workspace } from "@/lib/server/http";
import { cancelPlan, executePlan, getPlan, saveMessage } from "@/lib/server/store";

const command = z.object({ planId: z.string().min(1).max(80), decision: z.enum(["confirm", "cancel"]), language: languageSchema });

export function POST(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    const { planId, decision, language } = command.parse(await readJson(request));
    const before = await getPlan(id, planId);
    if (!before) throw new HttpError(404, "This action plan was not found.");
    if (before.status === "cancelled" && decision === "confirm") throw new HttpError(409, "This action plan has been cancelled.");
    if (before.status === "completed" && decision === "cancel") throw new HttpError(409, "This action plan has already been completed.");
    if (before.status === "proposed") {
      if (decision === "confirm") await executePlan(id, planId);
      else await cancelPlan(id, planId);
    }
    const plan = await getPlan(id, planId);
    if (!plan) throw new HttpError(404, "This action plan was not found.");
    const data = await workspace(id);
    const text = executionReply(plan, data, language);
    await saveMessage(id, "assistant", text, plan.id, `plan-result-${plan.id}`);
    return json<AssistantReply>({ text, plan, source: data.mode, workspace: await workspace(id) });
  });
}
