import { draftSchema, type Draft, type Invoice, type Language, type Workspace } from "../../contracts";
import { liveExtract, liveSpeak, liveTranscribe, liveTranslate } from "./media";
import { mockInvoice, mockPlan } from "./mock";
import { guardDraft, livePlan } from "./planning";
import { ProviderError } from "./transport";

export { demoInvoice } from "./mock";
export { ProviderError, providerUsage } from "./transport";
export { isPlanCorrection } from "./values";

export interface SpeechToTextProvider {
  transcribe(file: File, language: Language): Promise<{ transcript: string; language?: string }>;
}

export interface TextToSpeechProvider {
  speak(text: string, language: Language): Promise<{ audio: string; mimeType: string }>;
}

export interface LanguageModelProvider {
  planInstruction(text: string, language: Language, workspace: Workspace): Promise<Draft>;
}

export interface DocumentExtractionProvider {
  extractInvoice(file: File): Promise<Invoice>;
}

export interface TranslationProvider {
  translate(text: string, language: Language, protectedTerms?: string[]): Promise<string>;
}

type Provider = SpeechToTextProvider & TextToSpeechProvider & LanguageModelProvider & DocumentExtractionProvider & TranslationProvider;

const sarvamProvider: Provider = { planInstruction: livePlan, transcribe: liveTranscribe, speak: liveSpeak, extractInvoice: liveExtract, translate: liveTranslate };
const mockProvider: Provider = {
  async planInstruction(text, language, workspace) {
    const parsed = draftSchema.safeParse(mockPlan(text, language, workspace));
    if (!parsed.success) throw new ProviderError("This instruction could not be turned into a valid plan. Check the quantities and amounts.", 422);
    return guardDraft(parsed.data, workspace, language);
  },
  async transcribe() {
    throw new ProviderError("Demo mode has no live transcription. Try a sample voice command or type an instruction.", 422);
  },
  async speak() {
    return { audio: "", mimeType: "audio/mpeg" };
  },
  async extractInvoice(file) {
    try {
      return await mockInvoice(file);
    } catch (error) {
      throw new ProviderError(error instanceof Error ? error.message : "The demo invoice could not be read.", 422);
    }
  },
  async translate() {
    throw new ProviderError("Live translation needs Sarvam mode. The original draft is available to edit in demo mode.", 422);
  },
};

export function providerMode(): "mock" | "sarvam" {
  if (process.env.AI_MODE?.toLowerCase() !== "live") return "mock";
  if (process.env.AI_PROVIDER && process.env.AI_PROVIDER.toLowerCase() !== "sarvam") {
    throw new ProviderError("This application is configured for the Sarvam provider.", 503);
  }
  return "sarvam";
}

function current(): Provider {
  return providerMode() === "sarvam" ? sarvamProvider : mockProvider;
}

export async function planInstruction(text: string, language: Language, workspace: Workspace): Promise<Draft> {
  if (!text.trim() || text.length > 2500) throw new ProviderError("Enter an instruction of up to 2,500 characters.", 422);
  return current().planInstruction(text.trim(), language, workspace);
}

export function transcribe(file: File, language: Language) {
  return current().transcribe(file, language);
}

export function speak(text: string, language: Language) {
  return current().speak(text, language);
}

export function extractInvoice(file: File) {
  return current().extractInvoice(file);
}

export function translate(text: string, language: Language, protectedTerms?: string[]) {
  return current().translate(text, language, protectedTerms);
}
