/** Synthetic owner workflow, no provider keys or imported production records. */
export const sharma = {
  business: "Hisaab Test Gifts",
  customer: "Sharma Enterprises",
  product: "Gift hampers",
  shippingUnits: 200,
  openingUnits: 220,
  unitRupees: 400,
  unitCost: 260,
  extras: 2000,
  salePaise: 8_000_000,
  advancePaise: 3_000_000,
  balancePaise: 5_000_000,
} as const;

export function statementCsv(date: string) {
  return [
    "Date,Reference,Amount,Description",
    date + ",UPI30000,30000,Sharma Enterprises advance",
    date + ",UPI50000,50000,Sharma Enterprises final",
  ].join("\n");
}
