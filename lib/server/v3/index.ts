import type { Workspace } from "../../contracts";

type Switches = NonNullable<Workspace["v3"]>;
export function v3Enabled(name: keyof Switches) {
  const disabled = new Set((process.env.HISAAB_DISABLE_V3 ?? "").toLowerCase().split(",").map(s=>s.trim()));
  return !disabled.has("all") && !disabled.has(name);
}

export function features():Switches {
  return {
    orders: v3Enabled("orders"), stock: v3Enabled("stock"), reconciliation: v3Enabled("reconciliation"),
    assistant: v3Enabled("assistant"), reports: v3Enabled("reports"),
  };
}
