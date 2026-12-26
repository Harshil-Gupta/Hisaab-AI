# Version 2 workflows

## Vasooli

Open Vasooli or ask “Aaj kis kis se payment lena hai?” to inspect open balances. Missed promises come first. The queue then considers due status, age, late-payment history and amount. Promises move collection eligibility to the promised day. Call notes, follow-up tasks and dated promises are separate from invoice balances. Save or copy a WhatsApp draft in English, Hindi, Hinglish or Kannada. Bulk review handles up to 100 invoices at a time.

Only confirmed payments affect the ledger. The store checks the expected balance under a business lock and deduplicates requests. A partial receipt invalidates drafts based on the old balance. Settlement closes open collection tasks for the invoice. Reversing the settling receipt reopens tasks closed by that receipt.

## Business Autopilot

Start with a template, or describe one supported rule in English or Hinglish. Inspect the condition, edit its parameters and review current matches before enabling. A chat request alone never enables a rule. Rules can be paused or resumed.

| Trigger | Effect | Repeat boundary per rule |
| --- | --- | --- |
| Unpaid invoice at least N days overdue | In-app follow-up and optional draft, deferred for future promises | Invoice |
| Missed promise | Follow-up and optional draft | Invoice and promise date |
| Selected weekday | Collections snapshot and priorities in run history | Most recent scheduled day since activation |
| Invoice exceeds the matched PO by more than N percent | Review alert in Tasks | Document, PO and amount |
| New customer payment | Copyable receipt draft, revoked on reversal | Payment |

The browser checks enabled rules at startup and on a change of India date while visible. Workspace mutations, reviewed plans and document saves also trigger checks under the business lock. Weekly catch-up uses the current ledger and labels the snapshot date. The latest 100 runs appear in the UI. No offline scheduler, messaging provider or automatic financial action is involved.

## Business Intelligence

Open Intelligence and enter available cash. A 7, 14 or 30 day horizon includes today. Eligible invoice balances use promise dates first, then due dates. Overdue inflows are modeled on the last day and undated inflows are excluded. Overdue and undated supplier bills count today. Future payments outside the period are listed separately. Daily figures use end-of-day balances. The cash low includes the starting balance.

The initial expense estimate scales the last 30 days to the selected period. The specified total is distributed across days with rounding reconciled to the paise. The extra spend counts today. Default collection percentages are editable assumptions of 40%, 70% and 100%. Rates apply per invoice. Entering zero is different from leaving opening cash blank. After a cash entry, reversal or day change, check the opening balance again. A stale revision prevents saving against changed cash activity.

Save assumptions to ask “Can I spend ₹50,000 in the next 7 days?” in Ask Hisaab. One-time overrides leave saved settings unchanged. The margin simulator models quantity, unit price, unit cost, extra costs, discount and target margin with no ledger writes. Historical charts remain on the Insights tab.

## Acceptance checks

[Browser workflows](../e2e/version-two.spec.ts) cover approval, reload, a complete payment, repeat-safe rule evaluation, bulk review, a partial payment triggering a receipt, forecast invalidation, margin pricing and phone layouts. [Testing evidence](../docs/TESTING.md) covers the deterministic cases. All verification uses mock mode.
