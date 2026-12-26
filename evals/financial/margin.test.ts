import { expect, test } from "vitest";
import { simulateMargin, type QuoteInput } from "../../lib/margin";

const example: QuoteInput = {
  quantity: "200", unitPrice: "400", unitCost: "260", extraCosts: "2000", discount: "10", target: "30",
};
const calculate = (input: Partial<QuoteInput>) => simulateMargin({ ...example, ...input });

test("a discounted quote uses net sales and applies extra costs only once", () => {
  expect(calculate({})).toEqual({
    grossPaise: 8_000_000, discountPaise: 800_000, netPaise: 7_200_000, costPaise: 5_400_000,
    profitPaise: 1_800_000, margin: "25%", targetMet: false,
    breakEvenPaise: 30_000, targetPricePaise: 42_858, differencePaise: 2_858,
  });
  expect(calculate({ unitPrice: "428.57" })).toMatchObject({ margin: "30%", targetMet: false });
  expect(calculate({ unitPrice: "428.58" })).toMatchObject({ targetMet: true });
});

test("loss, break-even and a zero net order remain distinct", () => {
  expect(calculate({ unitPrice: "200" })).toMatchObject({ profitPaise: -1_800_000, margin: "−50%" });
  expect(calculate({ unitPrice: "300", target: "0" })).toMatchObject({ profitPaise: 0, margin: "0%", targetMet: true });
  expect(calculate({ unitPrice: "0" })).toMatchObject({ profitPaise: -5_400_000, margin: null, targetMet: false });
  expect(calculate({ unitPrice: "0", unitCost: "0", extraCosts: "", discount: "" }))
    .toMatchObject({ margin: null, breakEvenPaise: 0, targetPricePaise: 1, targetMet: false });
  expect(calculate({ unitPrice: "300", extraCosts: "2000.01", target: "0" }))
    .toMatchObject({ profitPaise: -1, margin: ">−0.01%", targetMet: false });
});

test("half a paise of discount rounds up once on the order", () => {
  const input = { unitPrice: "0.01", unitCost: "0.01", extraCosts: "", discount: "50", target: "0" };
  expect(calculate({ ...input, quantity: "1" })).toMatchObject({ discountPaise: 1, netPaise: 0, breakEvenPaise: 2 });
  expect(calculate({ ...input, quantity: "3" })).toMatchObject({ discountPaise: 2, netPaise: 1, breakEvenPaise: 2 });
});

test("the recommended price meets the target and one paise less misses it", () => {
  for (const quantity of ["1", "7", "250"]) {
    for (const discount of ["", "0.01", "11.37", "50", "99.99"]) {
      for (const target of ["0", "33.33", "90.01"]) {
        const input = { quantity, discount, target, unitCost: "0.17", extraCosts: "1.02" };
        const result = calculate(input);
        const at = (paise: number) => calculate({ ...input, unitPrice: (paise / 100).toFixed(2) });
        expect(at(result.targetPricePaise).targetMet).toBe(true);
        expect(at(result.targetPricePaise - 1).targetMet).toBe(false);
        expect(at(result.breakEvenPaise).profitPaise).toBeGreaterThanOrEqual(0);
        expect(at(result.breakEvenPaise - 1).profitPaise).toBeLessThan(0);
      }
    }
  }
});

test("invalid quantities, malformed prices, unsafe totals and infeasible percentages fail validation", () => {
  for (const input of [
    { quantity: "0" }, { quantity: "1.2" }, { quantity: "1000001" }, { unitPrice: "-1" }, { unitPrice: "1.999" },
    { unitCost: "1e9" }, { extraCosts: "NaN" }, { discount: "100" }, { target: "100" }, { target: "" },
    { quantity: "1000000", unitPrice: "999999999999" }, { discount: "99.99", target: "99.99" },
  ]) expect(() => calculate(input)).toThrow();
});
