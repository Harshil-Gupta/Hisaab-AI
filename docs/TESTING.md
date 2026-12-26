# Testing and evaluation

## Version 3

- The [recorded evaluation](../evals/results.json) passed 298 of 298 mock cases. The suite includes dispatch rollback, cross-business access, an interrupted V2 upgrade, repeated migrations, concurrent stock reservations, customer statement pagination, export safety and duplicate receipt handling.
- All 16 Edge browser cases passed, including [desktop and phone order-to-cash scenarios](../e2e/v3/order-to-cash.spec.ts) and [quote pricing, print privacy and conversation corrections](../e2e/quote-handoff.spec.ts).
- The V3 checks used synthetic data, local CSV files and simulated provider responses. They do not measure live transcription or extraction quality. TypeScript and lint passed.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, and `pnpm build`. The deterministic evaluation suite runs with `pnpm eval`. It covers plan schemas, multilingual actions, integer-paise correctness, approvals, duplicates, reconciliation and cross-business isolation. The browser tests use mock mode and a separate local test database.

The user requested mock-only verification for this build. The existing one-call Python smoke test verified chat before product development. Product-specific speech, synthesis, translation and Document AI results require an explicitly authorized live run using `pnpm eval:live`.

## Version 2 verified on December 26, 2026

- **253 of 253 deterministic cases passed** in mock mode. [Recorded results](../evals/results.json) cover 179 intent, 25 financial, 17 multi-action, 11 document, 10 transport, 6 insight and 5 request-boundary checks.
- **12 of 12 Edge workflows passed** against an isolated in-memory database, including the seven original checks and [five Version 2 flows](../e2e/version-two.spec.ts). The integrated scenario saved cash assumptions, enabled receipt drafts, reviewed bulk collection messages, recorded a call and follow-up, and confirmed a partial payment. It verified one receipt, the updated balance and the invalidated opening cash.
- Lint, TypeScript, the full test suite, evaluation export and production build passed. The local production server opened the existing PGlite database in mock mode. A fresh demo session returned the Version 2 snapshot and requested opening cash for a forecast. The evaluation page returned HTTP 200.
- Browser checks use `PLAYWRIGHT_CHANNEL=msedge` and `HISAAB_TEST_PORT=3112`. The production smoke check uses loopback port 3000. External delivery and live Sarvam quality remain untested.

## Version 1 verified on December 25, 2026

- **124 of 124 deterministic cases passed.** These comprise 66 planning and intent cases, 13 ledger cases, 13 multi-action cases, 11 document cases, 10 transport cases, 6 insight cases and 5 request-boundary cases. Each is a mock or deterministic correctness check, so this count measures fixture pass rate.
- **7 of 7 Edge browser tests passed.** They checked the ₹50,000 remaining balance after a ₹30,000 advance, idempotent confirmation, ₹5,000 invoice discrepancy and editable review, bundled voice transcript and cancellation, mobile layout, cross-business and cross-origin boundaries, onboarding, and the evaluation dashboard.
- Lint, strict TypeScript, schema migration, dataset seeding and the Next.js production build passed. Local PostgreSQL 17 independently exercised the optional network adapter, and PGlite tests verified durable state and row-level security with a restricted database role.
- The built app responded on loopback in mock mode. The deployment traces included the migration and sample recording and excluded local credentials and business data.

The evaluation dashboard reports local suite durations. Live intent accuracy, extraction accuracy, provider latency and incurred credit usage are unmeasured. Provider transport tests exercise mocked failures and retry behavior. The opt-in live CLI reports individual duration and estimated provider usage when run with an authorized key.

Independent workers built and checked the ledger, Sarvam adapters and interface. The integration pass covered API routes, invoice reconciliation, deployment tracing, and the full browser suite.
