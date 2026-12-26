import { z } from "zod";
import { dateSchema } from "@/lib/contracts";

const amount = z.number().int().min(0).max(1_000_000_000_000);
const key = z.string().trim().min(1).max(200);
const lineSchema = z.strictObject({
  id: key, productId: key.nullable(), description: key,
  quantity: z.number().int().min(1).max(1_000_000),
  unitPaise: amount, unitCostPaise: amount,
});
const change = { id: z.string().uuid(), revision: z.number().int().positive() };
export const orderCommand = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("quote_save"), id: change.id, revision: z.number().int().nonnegative(),
    customerId: key, validUntil: dateSchema, extraPaise: amount,
    discountBps: z.number().int().min(0).max(9999),
    lines: z.array(lineSchema).min(1).max(50),
  }),
  z.strictObject({ type: z.literal("quote_accept"), ...change }),
  z.strictObject({ type: z.literal("quote_cancel"), ...change }),
  z.strictObject({ type: z.literal("quote_dispatch"), ...change, dueDate: dateSchema.nullable() }),
]);
export type OrderCommand = z.infer<typeof orderCommand>;
export type OrderLine = z.infer<typeof lineSchema>;
export const orderSeedSchema = z.object({
  id: change.id.optional(), revision: change.revision.optional(), customerId:key.optional(), validUntil:dateSchema.optional(),
  lines:z.array(lineSchema.partial()).min(1).max(50).optional(), extraPaise:amount.optional(),
  discountBps:z.number().int().min(0).max(9999).optional(),
});
export type OrderSeed = z.infer<typeof orderSeedSchema>;

type Terms = Pick<Extract<OrderCommand,{type:"quote_save"}>, "lines"|"discountBps"|"extraPaise">;

export function quoteTotals({lines,discountBps,extraPaise}: Terms) {
  let gross = 0n;
  let cost = BigInt(extraPaise);
  let quantity = 0;
  for (const line of lines) {
    quantity += line.quantity;
    gross += BigInt(line.quantity)*BigInt(line.unitPaise);
    cost += BigInt(line.quantity)*BigInt(line.unitCostPaise);
  }
  if (quantity > 1_000_000) throw new Error("Reduce the order to at most 10,00,000 units.");
  if (gross > 1_000_000_000_000n || cost > 1_000_000_000_000n) throw new Error("This quote exceeds the supported amount.");
  // The order discount rounds once, half-up, matching the margin simulator.
  const discount = (gross*BigInt(discountBps)+5000n)/10000n;
  const net = gross-discount;
  if (net <= 0n) throw new Error("Enter a positive order value after discount.");
  const profit = net-cost;
  const points = ((profit < 0n ? -profit : profit)*10000n+net/2n)/net;
  const fraction = (points%100n).toString().padStart(2,"0").replace(/0+$/, "");
  const margin = `${profit<0n?"−":""}${points/100n}${fraction?"."+fraction:""}%`;
  return {
    grossPaise: Number(gross), discountPaise: Number(discount), totalPaise: Number(net), quantity,
    costPaise: Number(cost), profitPaise: Number(profit), margin,
  };
}

export type Order = Terms & ReturnType<typeof quoteTotals> & {
  id:string; reference:string; revision:number; status:"draft"|"accepted"|"cancelled"|"dispatched";
  customerId:string; customerName:string; businessName:string; validUntil:string;
  saleId:string|null; createdAt:string; updatedAt:string; acceptedAt:string|null;
  version:number; dueDate:string|null;
};

// Build the customer view from an allowlist. The print document uses this DTO exclusively.
export function customerCopy(order:Order) {
  const {reference,customerName,businessName,validUntil,version,discountPaise,grossPaise,totalPaise} = order;
  return { reference,customerName,businessName,validUntil,version,discountPaise,grossPaise,totalPaise,
    lines: order.lines.map(({description,quantity,unitPaise})=>({description,quantity,unitPaise})) };
}
