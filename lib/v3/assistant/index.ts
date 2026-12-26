import type { Workspace } from "@/lib/contracts";
import type { OrderSeed } from "@/lib/v3/orders";

// Persist only the navigation target or the client-editable fields. Private costs
// and discounts on saved quotes are always reloaded from the server snapshot.
export type Handoff =
  | { page:"orders"; seed:OrderSeed }
  | { page:"stock"; productId:string }
  | { page:"statements"; customerId:string }
  | { page:"reconciliation" };

export type OpenV3 = (page:Handoff["page"],filter:string)=>void;

export function reviewTarget(link:Handoff, workspace:Workspace) {
  const flags=workspace.v3;
  if (!flags?.assistant) return null;
  switch(link.page) {
    case "orders":
      if (!flags.orders || (!flags.stock && link.seed.lines?.some(line=>line.productId))) return null;
      return {label:"Review quote",filter:JSON.stringify(link.seed)};
    case "stock":
      return flags.stock ? {label:"View inventory",filter:link.productId} : null;
    case "statements":
      return flags.reports ? {label:"Open statement",filter:link.customerId} : null;
    case "reconciliation":
      return flags.reconciliation ? {label:"Review unmatched payments",filter:"unmatched"} : null;
  }
}
