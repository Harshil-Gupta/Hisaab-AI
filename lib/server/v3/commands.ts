import { createHash } from "node:crypto";
import { z } from "zod";
import { orderCommand } from "../../v3/orders";
import { stockCommand } from "../../v3/stock";
import { bankCommand } from "../../v3/reconciliation";
import { StoreError, todayInIndia, type Sql } from "../db/database";
import { postFinancialAction } from "../db/operations";
import { applyOrder } from "./orders";
import { applyStock, moveOrderStock } from "./stock";
import { applyBank } from "./reconciliation";
import { v3Enabled } from "./index";

const envelope = z.looseObject({type:z.string(),requestId:z.string().uuid(),confirmed:z.literal(true)});
function validate<T>(schema:z.ZodType<T>,data:unknown) {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new StoreError("Invalid request. Check " + (parsed.error.issues[0]?.path.join(".") || "the submitted fields") + ".",400);
  return parsed.data;
}

export function isV3Command(input:unknown) {
  return input !== null && typeof input === "object" && "type" in input && typeof input.type === "string"
    && /^(quote|stock|bank)_/.test(input.type);
}

// Parse and bind all values before opening the business transaction. Only validated
// values enter the fingerprint. A reused request ID cannot authorize a changed payload.
export function prepareCommand(input:unknown) {
  const {requestId,confirmed,...body}=validate(envelope,input);
  const command = body.type.startsWith("quote_")
    ? {feature:"orders" as const, payload:validate(orderCommand,body)}
    : body.type.startsWith("stock_")
      ? {feature:"stock" as const,payload:validate(stockCommand,body)}
      : {feature:"reconciliation" as const,payload:validate(bankCommand,body)};
  if (!v3Enabled(command.feature)) throw new StoreError("Feature is currently unavailable.",404);
  const hash = createHash("sha256").update(JSON.stringify({confirmed,command})).digest("hex");
  return async (sql:Sql,id:string) => {
    const key = "v3-"+requestId;
    const [existing] = await sql.query<{hash:string}>(`SELECT detail->>'hash' AS hash FROM hisaab.audit_logs
      WHERE business_id=$1 AND id=$2`,[id,key]);
    if (existing) {
      if (existing.hash!==hash) throw new StoreError("This request ID was used with different details.",409);
      return;
    }
    let reference = requestId;
    if (command.feature==="orders") {
      const cmd=command.payload;
      reference=cmd.id;
      if (!v3Enabled("stock") && cmd.type==="quote_save" && cmd.lines.some(line=>line.productId)) {
        throw new StoreError("Enable Inventory before quoting tracked products.",409);
      }
      await applyOrder(sql,id,cmd,{
        async postSale(customerId,item,quantity,amountPaise,dueDate) {
          return postFinancialAction(sql,id,{type:"sale",id:"dispatch",dependsOn:[],customerId,item,quantity,amountPaise,dueDate},todayInIndia());
        },
        async stock(order,action) {
          if (!order.lines.some(line=>line.productId)) return;
          if (!v3Enabled("stock")) throw new StoreError("Enable Inventory before changing a tracked order.",409);
          await moveOrderStock(sql,id,order,action);
        },
      });
    } else if (command.feature==="stock") {
      if ("productId" in command.payload) reference=command.payload.productId;
      await applyStock(sql,id,command.payload);
    } else {
      if ("id" in command.payload) reference=command.payload.id;
      await applyBank(sql,id,command.payload,(saleId,amountPaise,date,expectedPaise)=>
        postFinancialAction(sql,id,{type:"payment",id:"deposit",dependsOn:[],saleId,amountPaise},date,expectedPaise));
    }
    await sql.query("INSERT INTO hisaab.audit_logs (business_id,id,event,reference,detail) VALUES ($1,$2,$3,$4,$5)",
      [id,key,command.payload.type,reference,JSON.stringify({hash})]);
  };
}
