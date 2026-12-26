import type { NextRequest } from "next/server";
import { z } from "zod";
import { endpoint, HttpError, json, requireSession, sameOrigin } from "@/lib/server/http";
import { scopedTransaction } from "@/lib/server/db/database";
import { v3Enabled } from "@/lib/server/v3";
import { earlierMovements } from "@/lib/server/v3/stock";

export function GET(request: NextRequest) {
  return endpoint(async () => {
    sameOrigin(request);
    const id = await requireSession(request);
    if (!v3Enabled("stock")) throw new HttpError(404,"Inventory is unavailable.");
    const params = request.nextUrl.searchParams;
    const productId = z.string().min(1).max(200).parse(params.get("product"));
    const before = z.string().uuid().parse(params.get("before"));
    return json(await scopedTransaction(id,sql=>earlierMovements(sql,id,productId,before)));
  });
}
