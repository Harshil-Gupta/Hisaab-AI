# Document intelligence

- **Objective** — Review extracted supplier invoice evidence.
- **User story** — An owner can compare price, quantity, and total against a purchase order.
- **Functional requirements** — PDF and image intake, editable fields, original preview, duplicates, and discrepancy warnings.
- **Technical approach** — Use Document AI Extract in live mode and explicit synthetic fixtures in mock mode. Reconcile deterministically.
- **Dependencies** — Scoped purchase records, document route and provider adapter.
- **Acceptance criteria** — Identify ₹5,000 difference between the PackCraft invoice and PO-1001.
- **Test scenarios** — Inspect synthetic samples, edit a total, and confirm that evidence updates without ledger posting.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
