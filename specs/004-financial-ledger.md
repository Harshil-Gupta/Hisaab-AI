# Financial ledger

- **Objective** — Keep operational balances correct and traceable.
- **User story** — An owner can record a sale, receive an advance, and see the remaining balance.
- **Functional requirements** — Integer paise, party directories, cash summaries, sale-linked payments, and traceable corrections.
- **Technical approach** — Validate domain invariants inside scoped PostgreSQL transactions. Compute outstanding as sale minus allocated payments.
- **Dependencies** — Ledger schema and workspace authorization.
- **Acceptance criteria** — ₹80,000 minus ₹30,000 yields ₹50,000. A replay adds no extra payment.
- **Test scenarios** — Confirm in parallel, test overpayment and rollback, and inspect records after a reversal.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
