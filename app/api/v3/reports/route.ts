import type { NextRequest } from "next/server";
import { endpoint, HttpError, json, requireSession, sameOrigin } from "@/lib/server/http";
import { scopedTransaction, todayInIndia } from "@/lib/server/db/database";
import { v3Enabled } from "@/lib/server/v3";
import { statement, statementCsv, statementQuery } from "@/lib/server/v3/reports";

export function GET(request:NextRequest) {
  return endpoint(async()=>{
    sameOrigin(request);
    const id=await requireSession(request);
    if (!v3Enabled("reports")) throw new HttpError(404,"Statements are unavailable.");
    const query=statementQuery.parse({to:todayInIndia(),...Object.fromEntries(request.nextUrl.searchParams)});
    const result=await scopedTransaction(id,sql=>statement(sql,id,query));
    if (query.format==="csv") return new Response(statementCsv(result),{headers:{
      "Content-Type":"text/csv; charset=utf-8","Cache-Control":"private, no-store",
      "Content-Disposition":'attachment; filename="statement-'+query.to+'.csv"',
      "X-Content-Type-Options":"nosniff",
    }});
    return json(result);
  });
}
