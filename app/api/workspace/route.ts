import type { NextRequest } from "next/server";
import { z } from "zod";
import { endpoint, existingSession, HttpError, json, newSession, readJson, requireSession, sameOrigin, workspace, writeSession } from "@/lib/server/http";
import { mutateWorkspace } from "@/lib/server/store";

export function GET(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const existing = await existingSession(request);
    if (existing) return json(await workspace(existing));
    const id = await newSession(true);
    return writeSession(json(await workspace(id)), request, id);
  });
}

export function POST(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    const command = z.looseObject({ type: z.string() }).parse(await readJson(request, 512_000));
    if (command.type === "onboard" || command.type === "new_demo") {
      const replacement = await newSession(command.type === "new_demo");
      if (command.type === "onboard") {
        await mutateWorkspace(replacement, { type: "profile", profile: command.profile });
      }
      return writeSession(json(await workspace(replacement)), request, replacement);
    }
    if (command.type === "reset" && !(await workspace(id)).profile.demo) {
      throw new HttpError(403, "Reset is available for demo businesses.");
    }
    await mutateWorkspace(id, command);
    return json(await workspace(id));
  });
}
