import { z } from "zod";

export type StockAction = "reserve" | "release" | "dispatch" | "return" | "no_return";
export type StockMovement = {
  id: string;
  productId: string;
  orderId: string | null;
  lineId: string | null;
  action: StockAction | "opening" | "adjust";
  delta: number;
  reservedDelta: number;
  quantity: number;
  reason: string;
  createdAt: string;
};

export type Product = {
  id: string;
  name: string;
  onHand: number;
  reserved: number;
  available: number;
  revision: number;
  threshold: number;
  reorderQuantity: number;
  supplierId: string | null;
  reorderId: string | null;
  movements: StockMovement[];
  hasMore: boolean;
};

const id = z.string().trim().min(1).max(200);
const units = z.number().int().min(0).max(1_000_000);
const target = { productId: id, revision: z.number().int().positive() };
const settings = {
  threshold: units, reorderQuantity: units.min(1), supplierId: id.nullable(),
};

export const stockCommand = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("stock_create"), name: id, opening: units, ...settings }),
  z.strictObject({ type: z.literal("stock_adjust"), ...target, delta: z.number().int().min(-1_000_000).max(1_000_000).refine(n => n !== 0), reason: id }),
  z.strictObject({ type: z.literal("stock_settings"), ...target, ...settings }),
  z.strictObject({ type: z.literal("stock_reorder"), ...target }),
  z.strictObject({ type: z.literal("stock_archive"), ...target }),
]);
export type StockCommand = z.infer<typeof stockCommand>;
