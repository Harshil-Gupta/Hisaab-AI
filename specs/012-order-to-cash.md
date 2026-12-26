# Order to cash · V3

Use a synthetic workspace. Add Sharma Enterprises and 220 gift hampers in Inventory. Create a quote for 200 hampers at ₹400 each with a ₹260 unit cost and ₹2,000 extra costs. Select the tracked product and verify the private ₹26,000 profit estimate. Preview the printable ₹80,000 customer quote. Accept to reserve 200 and dispatch to record one invoice. The dispatch summary and receipts are operational documents. Statutory tax invoicing is outside this release.

Record ₹30,000 in Vasooli. Import a CSV with the columns Date,Reference,Amount,Description using today's YYYY-MM-DD date, separate references and amounts of 30000 and 50000. Link the first credit to the existing receipt. Confirm the second against the invoice. The statement closes at zero. Reversing the second receipt restores ₹50,000 due and sends the credit back for review. Payment reversals leave stock unchanged. Sale reversals require all receipts reversed first and an explicit goods decision for tracked orders.

All amounts use integer paise. A confirmed command carries a request ID. Replays of identical validated data are harmless and stale revisions conflict. The assistant can link to review screens. It cannot post through these shortcuts. Tests use mock mode and synthetic files.

V3 supports one inventory location, whole-order dispatch and one credit per matched receipt. Orders, product summaries and bank rows travel with the workspace snapshot, so large catalogs and statement histories may slow it down. Statements and movement history use server pages. The browser session remains the workspace identity.

## Upgrade

Use the normal database loader or pnpm db:migrate. The base schema and all db/v3-*.sql fragments are applied in one transaction, with policies last. Back up persistent data before upgrades. Only one server should use each local PGlite directory. HISAAB_DISABLE_V3 accepts a comma-separated subset of orders, stock, reports, reconciliation and assistant, or all. Restart after changing it. Disabling a feature keeps stored data intact. Re-enable stock and orders before reversing tracked sales.
