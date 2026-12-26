import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { languageSchema, sampleVoiceTranscript } from "@/lib/contracts";
import { providerMode, speak, transcribe } from "@/lib/server/ai";
import { endpoint, HttpError, json, readJson, readUpload, requireSession, sameOrigin, workspace } from "@/lib/server/http";

const speech = z.object({ text: z.string().trim().min(1).max(1600), language: languageSchema });
const sample = z.object({ sample: z.literal(true) });

export function POST(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    const source = providerMode();
    if (request.headers.get("content-type")?.startsWith("application/json")) {
      const input = await readJson(request);
      if (sample.safeParse(input).success) {
        if (!(await workspace(id)).profile.demo) throw new HttpError(403, "The synthetic recording is available in a demo workspace.");
        if (source === "mock") return json({ transcript: sampleVoiceTranscript, language: "en-IN", source });
        const content = await readFile(join(process.cwd(), "public", "samples", "sharma-order.wav"));
        const result = await transcribe(new File([content], "sharma-order.wav", { type: "audio/wav" }), "en-IN");
        return json({ ...result, source });
      }
      const { text, language } = speech.parse(input);
      const result = await speak(text, language);
      return json({ ...result, source });
    }
    const { file, form } = await readUpload(request, 3 * 1024 * 1024);
    const language = languageSchema.parse(form.get("language") ?? "hinglish");
    const type = file.type.split(";")[0];
    if (!audioTypes.has(type) && !(type === "" && /\.(webm|wav|mp3|m4a|mp4|ogg|opus|flac)$/i.test(file.name))) {
      throw new HttpError(415, "Choose a WAV, MP3, WebM, Ogg, M4A or FLAC recording.");
    }
    const result = await transcribe(file, language);
    return json({ ...result, source });
  });
}

const audioTypes = new Set(["audio/webm", "video/webm", "audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp4", "video/mp4", "audio/x-m4a", "audio/ogg", "application/ogg", "audio/opus", "audio/flac"]);
