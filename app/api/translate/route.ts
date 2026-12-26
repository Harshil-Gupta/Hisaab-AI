import type { NextRequest } from "next/server";
import { z } from "zod";
import { languageSchema } from "@/lib/contracts";
import { providerMode, translate } from "@/lib/server/ai";
import { endpoint, json, readJson, requireSession, sameOrigin, workspace } from "@/lib/server/http";

const input = z.object({ text: z.string().trim().min(1).max(1600), language: languageSchema });

export function POST(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    const { text, language } = input.parse(await readJson(request));
    const data = await workspace(id);
    const protectedTerms = [data.profile.name, ...data.customers.map((customer) => customer.name), ...data.suppliers.map((supplier) => supplier.name)];
    return json({ text: await translate(text, language, protectedTerms), source: providerMode() });
  });
}
