"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { formatMoney } from "../../lib/contracts";
import { simulateMargin, type QuoteInput } from "../../lib/margin";
import type { OrderSeed } from "../../lib/v3/orders";
import { errorMessage, ErrorMessage } from "./ui";
import styles from "./margin.module.css";

const example: QuoteInput = {
  quantity: "200", unitPrice: "400", unitCost: "260", extraCosts: "2000", discount: "10", target: "30",
};
const fields = [
  ["quantity", "Quantity"], ["unitPrice", "Unit selling price (₹)"],
  ["unitCost", "Unit cost (₹)"], ["extraCosts", "Extra costs (₹)"],
  ["discount", "Discount (%)"], ["target", "Target margin (%)"],
] as const;

function calculate(input: QuoteInput) {
  try {
    return { quote: simulateMargin(input) };
  } catch (reason) {
    return { error: errorMessage(reason) };
  }
}

export function MarginSimulator({ onQuote }: { onQuote?: (seed:OrderSeed)=>void }) {
  const [input, setInput] = useState(example);
  const { quote, error } = calculate(input);
  function applyPrice(paise: number) {
    setInput({ ...input, unitPrice: (paise / 100).toFixed(2) });
  }

  return <section className={`panel ${styles.simulator}`} aria-label="Quote calculator">
    <div className={styles.inputs}>
      <div className={styles.heading}>
        <h2>Margin simulator</h2>
        <button className="text-button" onClick={() => setInput(example)}><RotateCcw size={14} /> Reset example</button>
      </div>
      <p>Try a quote for 200 gift hampers or enter your own order. Nothing is saved to the ledger.</p>
      <div className={`form-stack field-grid ${styles.fields}`}>
        {fields.map(([key, label]) => <label key={key}>{label}
          <input value={input[key]} autoComplete="off" inputMode={key === "quantity" ? "numeric" : "decimal"}
            placeholder={key === "discount" || key === "extraCosts" ? "0" : undefined}
            onChange={(event) => setInput({ ...input, [key]: event.target.value })} />
        </label>)}
      </div>
      <small>Extra costs apply once. The order discount rounds to the nearest paise, with half a paise rounded up. Leave either blank for zero.</small>
    </div>
    <div className={styles.results} aria-live="polite" aria-atomic="true">
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {quote && <>
        <div className={styles.heading}>
          <div className={styles.metric}>
            <small>Profit margin</small>
            <strong className={quote.profitPaise < 0 ? styles.loss : undefined}>{quote.margin ?? "Undefined"}</strong>
          </div>
          <span className={`pill ${quote.profitPaise < 0 ? "danger" : quote.targetMet ? "green" : "amber"}`}>
            {quote.profitPaise < 0 ? "Loss" : !quote.profitPaise ? "Break-even" : quote.targetMet ? "Target met" : "Below target"}
          </span>
        </div>
        {!quote.netPaise && <small>A percentage margin needs positive sales after discount.</small>}
        <dl className={styles.summary}>
          <div><dt>Order value</dt><dd>{formatMoney(quote.grossPaise)}</dd></div>
          <div><dt>Discount</dt><dd>{formatMoney(quote.discountPaise ? -quote.discountPaise : 0)}</dd></div>
          <div><dt>Net sales</dt><dd>{formatMoney(quote.netPaise)}</dd></div>
          <div><dt>Total costs</dt><dd>{formatMoney(quote.costPaise)}</dd></div>
          <div><dt>Estimated profit</dt><dd className={quote.profitPaise < 0 ? styles.loss : undefined}>{formatMoney(quote.profitPaise)}</dd></div>
        </dl>
        <div className={styles.target}>
          <small>Minimum unit price for {input.target.trim()}% margin</small>
          <strong>{formatMoney(quote.targetPricePaise)}</strong>
          <p>{quote.differencePaise > 0 ? `Raise the price by ${formatMoney(quote.differencePaise)} per unit.`
            : quote.differencePaise < 0 ? `Your price is ${formatMoney(-quote.differencePaise)} above the minimum.` : "Your price matches the minimum."}</p>
          <p>Break-even unit price <b>{formatMoney(quote.breakEvenPaise)}</b></p>
          <button className="button primary" disabled={!quote.differencePaise} onClick={() => applyPrice(quote.targetPricePaise)}>Use target price</button>
          {onQuote && <button className="button secondary" disabled={!quote.netPaise} onClick={() => onQuote({
            lines:[{quantity:Number(input.quantity),unitPaise:Math.round(Number(input.unitPrice)*100),unitCostPaise:Math.round(Number(input.unitCost)*100)}],
            extraPaise:Math.round(Number(input.extraCosts)*100),discountBps:Math.round(Number(input.discount)*100),
          })}>Create quote</button>}
        </div>
        <small>Prices are per unit before discount. Margin is profit divided by net sales. The target uses exact amounts before the displayed percentage is rounded.</small>
      </>}
    </div>
  </section>;
}
