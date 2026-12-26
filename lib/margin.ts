export type QuoteInput = {
  quantity: string;
  unitPrice: string;
  unitCost: string;
  extraCosts: string;
  discount: string;
  target: string;
};

const scale = 10_000n; // Basis points

function hundredths(value: string, label: string) {
  const parts = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!parts) throw new Error(`${label} must be a non-negative number with up to two decimal places.`);
  return BigInt(parts[1]) * 100n + BigInt((parts[2] ?? "").padEnd(2, "0"));
}

function rate(value: string, label: string) {
  const points = hundredths(value, label);
  if (points >= scale) throw new Error(`${label} must be below 100%.`);
  return points;
}

function paise(value: bigint) {
  // Also leave enough precision for formatMoney's conversion to rupees.
  if (value <= -100_000_000_000_000n || value >= 100_000_000_000_000n) {
    throw new Error("This quote is too large. Reduce the quantity, prices or percentages.");
  }
  return Number(value);
}

function marginLabel(profit: bigint, net: bigint) {
  if (!net) return null;
  const magnitude = profit < 0n ? -profit : profit;
  const points = (magnitude * scale + net / 2n) / net;
  if (!points && profit) return profit < 0n ? ">−0.01%" : "<0.01%";
  const fraction = (points % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${profit < 0n ? "−" : ""}${points / 100n}${fraction ? "." + fraction : ""}%`;
}

export function simulateMargin(input: QuoteInput) {
  const units = input.quantity.trim();
  if (!/^\d{1,7}$/.test(units) || Number(units) < 1 || Number(units) > 1_000_000) {
    throw new Error("Enter a whole quantity between 1 and 10,00,000.");
  }
  const quantity = BigInt(units);
  const unitPrice = hundredths(input.unitPrice, "Unit selling price");
  const unitCost = hundredths(input.unitCost, "Unit cost");
  const extras = hundredths(input.extraCosts.trim() || "0", "Extra costs");
  const discount = rate(input.discount.trim() || "0", "Discount");
  const target = rate(input.target, "Target margin");
  const gross = quantity * unitPrice;
  const discountAmount = (gross * discount + scale / 2n) / scale;
  const net = gross - discountAmount;
  const cost = quantity * unitCost + extras;
  const profit = net - cost;

  // Round the discount half up once on the order. Net therefore rounds half
  // down, so the unrounded net must strictly exceed requiredNet − 0.5 paise.
  function minimumPrice(requiredNet: bigint) {
    if (!requiredNet) return 0n;
    return (requiredNet * scale - scale / 2n) / (quantity * (scale - discount)) + 1n;
  }
  const denominator = scale - target;
  // A percentage margin needs positive sales, even for a zero-cost order.
  const targetNet = cost ? (cost * scale + denominator - 1n) / denominator : 1n;
  const targetPrice = minimumPrice(targetNet);
  paise(targetPrice * quantity);
  return {
    grossPaise: paise(gross),
    discountPaise: paise(discountAmount),
    netPaise: paise(net),
    costPaise: paise(cost),
    profitPaise: paise(profit),
    margin: marginLabel(profit, net),
    targetMet: net >= targetNet,
    breakEvenPaise: paise(minimumPrice(cost)),
    targetPricePaise: paise(targetPrice),
    differencePaise: paise(targetPrice - unitPrice),
  };
}
