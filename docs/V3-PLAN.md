# Hisaab AI · Version 3 implementation plan

**Status — proposed, ready to assign.** This is a planning document. No implementation, deployment, live provider use or customer outreach is authorized by it.

## The release decision

**Make one order traceable from the first quote to the last rupee collected.** A small-business owner should be able to answer three questions without retyping the order. Can I fulfil it? Did I price it well? Which payments have actually come in?

I recommend starting with the existing single-owner, INR, India-time workspace and synthetic data. Keep direct V2 sales available for simple transactions. Treat the first release as a local pilot. If multiple staff will handle real business records, move identity, recovery and role checks ahead of that pilot.

| Priority | Owner outcome | Scope |
| --- | --- | --- |
| V3.0 core | Quote an order, book it once, reconcile the advance and balance, export the statement | A, B, D, E, F, G |
| V3.0 parallel extension | Check stock and reserve goods before promising delivery | C. Can ship independently after the reservation tests pass |
| V3.1 | Resolve supplier exceptions, improve forecasts and run reminders with the browser closed | Follow-on packages below |
| Before a shared or hosted rollout | Recover a workspace, control staff access and verify background services | Separate readiness track |

**If you have only four agents**, start A, B, D and G. A can take the minimal statement view from E after contracts are frozen. Add the full reports, voice shortcuts and stock module as capacity opens up. The first useful demo is quote → confirmed sale → matched payment → statement.

## What the V2 review found

This review used the current source, specifications and recorded [V2 results](TESTING.md). The baseline is 253 deterministic cases and 12 browser workflows. Those results cover mock behavior. Live speech quality and production delivery remain unverified.

| Area reviewed | Current behavior | Opportunity |
| --- | --- | --- |
| [Overview](../app/components/dashboard.tsx) and [Tasks](../app/components/data-pages.tsx) | Totals, overdue invoices, recent sales, due tasks and approvals are available in separate views. | Add one prioritized daily review with record links and a reason for each suggestion. |
| [Ask Hisaab](../app/api/assistant/route.ts) and [voice](../app/components/assistant.tsx) | Editable transcripts and reviewed plans support sales, payments, expenses, reminders and supplier drafts. | Recognize quote intent separately from sale intent. Support follow-up edits to a named draft and read back the reviewed figures. |
| [Customers and suppliers](../app/components/data-pages.tsx) | Contacts have histories and balances. Customer aliases and preferred language already exist. | Reuse those records in quotes, statements and payment matching. Add a customer timeline and supplier exception history. |
| [Transactions](../lib/server/db/operations.ts) | Sales and purchases each describe one item. Receipts link to one sale. Reversal covers sales, customer payments and expenses. | Add multi-line quotes, a statement import review and explicit links from imported credits to ledger payments. Plan supplier corrections separately. |
| [Vasooli](../lib/collections.ts) | Prioritized balances, multilingual drafts, promises and confirmed receipts work together. | Explain how a payment was matched. Show a complete customer statement and put disputed invoices on hold. |
| [Autopilot](../lib/server/db/autopilot.ts) | Five rule types generate internal effects. Checks depend on app activity. | Reuse existing repeat protection for a scheduled runner and show run failures. Keep outgoing delivery separately controlled. |
| [Documents](../app/components/documents.tsx) and [reconciliation](../lib/server/reconciliation.ts) | Invoice review detects missing fields, duplicates and PO variance. Uploaded originals are session-limited. | Give each exception a resolution and link reviewed evidence to the correct purchase without double-booking it. |
| [Intelligence](../lib/intelligence.ts) and [margin simulator](../lib/margin.ts) | Cash scenarios use explicit cash and adjustable rates. Pricing calculations stay in the simulator. | Save pricing as a quote. Later compare forecasts with actual receipts and show which assumptions were off. |
| [Settings and sessions](../lib/server/http.ts), [storage](../lib/server/db/read-model.ts) and [evaluation](../app/evaluation/page.tsx) | Access is browser-bound. The workspace loads extensive histories. Several recent lists are capped at 100. | Add recovery and roles before shared use. Page new lists server-side and test records beyond the first 100. |

## One acceptance story for every agent

Use a dedicated synthetic business and freeze its India date. Do not rely on the rotating balances in the normal demo.

1. Ask “Sharma ji ke liye 200 gift hampers ka quotation banao, ₹400 per piece.” Select Sharma Enterprises. Enter a unit cost of ₹260 and ₹2,000 in extra costs, with zero discount. Expect **₹80,000 quoted, ₹26,000 estimated profit and 32.5% estimated margin**. The customer copy hides cost and margin. No ledger entries exist yet.
2. Accept the quote and confirm an order. With stock enabled, 220 on hand becomes 200 reserved and 20 available. Only explicit dispatch and sale confirmation books ₹80,000. Stock then shows 20 on hand, zero reserved. A retry creates no extra invoice or stock movement.
3. Confirm a ₹30,000 receipt through Vasooli. Import a synthetic CSV containing that same credit and a new ₹50,000 credit. Link the first to the existing receipt. The second remains a suggestion until approval. The outstanding amount stays ₹50,000 until then.
4. Approve the remaining credit. The invoice closes, collection tasks close and a receipt draft appears once if its rule is active. Reimport the CSV and retry the approval. Total receipts must still equal ₹80,000. The statement shows one invoice, two receipts and zero due. Intelligence asks for fresh opening cash.
5. Reverse the second payment with a reason. The invoice and applicable tasks reopen, the receipt draft is revoked, the imported row returns to review and the statement shows ₹50,000 due. Inventory is unchanged by a payment reversal.

Keep an additional user journey for a service business with no stock, and an ambiguous case where two customers each owe ₹50,000. An amount alone never selects a customer.

## Parallel execution map

### Brief to paste into each agent session

> You own assignment [LETTER] in docs/V3-PLAN.md. Read AGENTS.md, TODO.md, ARCHITECTURE.md, the shared data decisions and the acceptance story first. Work only in your assigned files. Start with the independent work from your card. Coordinate shared changes with A and use G's fixtures. Stay in mock mode with synthetic data. Do not call live providers, send messages, deploy, or touch the working database. Run your own tests and return the universal handoff below. Flag interface conflicts before changing another agent's files.

Use feature folder names `orders` for B, `stock` for C, `reconciliation` for D, `reports` for E and `assistant` for F. G owns `e2e/v3/` and `evals/fixtures/v3/`. A owns shared V3 interfaces and registration. If C is deferred, test the whole order as an untracked product and keep the stock switch off.

### First checkpoint · A publishes the shared interfaces

A owns the integration surface. Other agents can start immediately on fixtures, screens and pure calculations. Wait for the shared interface checkpoint before wiring persistence or importing another agent's code.

- Agree on the DTOs in the table below, stable IDs, error responses, example payloads and feature switches. G publishes a reusable fixture for the acceptance story and an empty business.
- A alone edits shared files including `lib/contracts.ts`, `lib/server/store.ts`, `lib/server/db/{database,operations,read-model}.ts`, `db/001-hisaab.sql`, `app/api/workspace/route.ts`, `app/components/{workspace,dashboard,data-pages}.tsx`, global styles, dependencies and build configuration.
- Each feature owner works in a separate folder under `lib/v3/<feature>/`, `lib/server/v3/<feature>/` and `app/components/v3/<feature>/`. Own leaf routes under `app/api/v3/<feature>/`, colocated styles, a uniquely named SQL fragment and a dedicated test file. A integrates SQL into the migration path used by both database adapters and registers the UI once. Avoid two agents writing the same migration or navigation file.
- B alone may add the handoff button in `app/components/margin.tsx`. F alone owns assistant route and chat component edits. G owns shared test fixtures, the end-to-end journey and the final evaluation report. A coordinates any exception before edits.
- Use isolated working copies or branches where available. Give each test run its own port, build output and in-memory database. Never point concurrent agents at the same local PGlite directory or the owner's working data.

### Shared data and decisions

These are proposed interfaces to freeze before integration. Reuse the existing sale, payment, task and collection IDs wherever possible.

| Interface | Owner | Required fields and behavior |
| --- | --- | --- |
| Confirmed command | A | Request ID, expected record revision, confirmation, validated payload. Server derives business and actor from the session. Same key and payload returns the original result. A changed payload or stale revision returns a conflict. |
| Quote and order | B | Quote ID, revision, customer ID, validity date, lines, discount, private estimated cost, public total, status. Each line has stable ID, description, optional product ID, integer quantity and unit price in paise. Order stores the accepted snapshot and resulting sale ID. |
| Stock movement | C | Product ID, movement ID, order and line IDs when applicable, quantity, reason, timestamp and unique source event. Available equals on hand less reserved. |
| Settlement match | D | Import ID, source account label, row ID, date, reference, amount in paise, candidate reasons, chosen existing payment ID or proposed sale ID, status and revision. Only one active link per credit and payment. |
| Statement and daily review | E | Scoped party, date interval, opening balance, signed entries with source links, closing balance and unresolved items. Return paginated detail and full-period totals. |
| Assistant handoff | F | Intent, resolved entities, missing fields, draft ID and revision, and target view. Always open the applicable review screen for changes. |

**Financial rules.** Quotes and accepted orders have no ledger effect. A confirmed dispatch creates one sale for the order total, with immutable line detail linked to that sale. Keep the existing one-item sale flow and existing invoice references valid. A owns the single posting path for both new and existing workflows. Use integer paise and the existing margin rounding conventions. Settle through the existing payment operation so tasks, receipts, reversals and cash invalidation stay consistent. Validate and commit linked database effects in one business-scoped transaction. A failure must roll back all effects.

**Scope limits.** Start with whole-order dispatch, one currency, one stock location, and one imported credit linked to one existing payment or one invoice. Unmatched, split, excess, debit and refund rows stay visible for manual review. No automatic allocations, money transfers, external sends or tax filing. Opening cash always comes from a person. A quoted margin is an estimate.

## Agent assignments

Give each agent the shared sections above and its own card. Each card defines a deliverable, an integration point and a test that can fail.

### A · Integration and ledger compatibility

- **Build** the shared types, scoped transaction adapters, feature switches and migration wiring. Add a Sales workspace for quotes and orders. Extend Transactions with import review, and integrate statement and daily review actions into existing pages. Keep the mobile navigation usable.
- **Deliver first** mock adapters and example payloads for B–F. Provide a transaction-aware sale/receipt posting function and hooks for order dispatch, reversal and import relinking. Avoid calling a second transaction inside a locked write.
- **Pass when** an existing V2 database opens without reseeding, legacy flows run with V3 switches off, duplicate confirmations are harmless, and an injected failure between stock and ledger updates rolls back both. Two businesses cannot read or mutate each other's records.

### B · Quotes, orders and printable documents

- **Build** editable multi-line quotes, save from Margin Simulator, expiry, revisions, customer preview, print/save-to-PDF, acceptance, cancellation and dispatch. Keep internal pricing fields out of customer-facing data and print markup. Label quotes and receipts clearly. Leave statutory invoice generation for a separately specified release.
- **Integrate** with A for posting and C for stock checks. Use the existing customer directory. Add a timeline from quote to order, invoice and receipts. Preserve the accepted revision even after a customer contact changes.
- **Pass when** the acceptance story totals agree, a two-line discounted quote reconciles to the paise, expired or superseded quotes cannot convert, and repeat dispatch produces one sale. Test that private costs never appear in the customer copy.

### C · Stock and replenishment

- **Build** a product catalog, opening quantities, reasoned adjustments, low-stock thresholds, reservations, release on cancellation, dispatch and a reorder draft tied to a supplier. Existing free-text items require explicit mapping. Service lines bypass stock.
- **Integrate** through A's transaction hooks and B's line IDs. Keep a stock movement history. A sale reversal requires an explicit goods-return decision for tracked items. A payment reversal never restocks goods.
- **Pass when** two simultaneous orders cannot reserve the same last units, cancellation releases stock once, a partial shortage blocks the full dispatch, and repeated low-stock checks produce one open reorder draft. No supplier order is sent.

### D · Bank and UPI statement reconciliation

- **Build** local CSV import with column mapping, a preview of parsed dates and INR amounts, validation, duplicate review and a queue of matched, suggested, ambiguous and excluded rows. Support a stable transaction reference where available. Repeated reference-free rows must be reviewed, since two legitimate payments can share amount and date.
- **Integrate** with A's receipt path. Distinguish linking an existing receipt from recording a new one. Show the evidence for each suggestion. Recheck balance and row status on confirmation. Keep only required structured fields and use synthetic files in tests.
- **Pass when** the ₹30,000 credit links without reposting, the ₹50,000 credit posts once, two equal candidates require selection, and malformed rows, stale balances, concurrent confirmations and reversals are handled explicitly. No live bank connection.

### E · Daily review, statements and exports

- **Build** a Today section on Overview and a customer statement view with arbitrary date ranges, running balances, CSV export and a print layout. Rank missed promises, unmatched credits, orders due and supplier exceptions. Explain each priority and open the exact source record. Deduplicate by source ID.
- **Integrate** via read-only queries from A, B and D. Derive past balances from dated ledger entries and their compensating reversals. The current active-record snapshot alone cannot reconstruct historical balances. Include reversals on their actual dates. Protect CSV cells containing untrusted text from interpretation as formulas.
- **Pass when** balances reconcile across a month boundary, reversing a receipt next month leaves last month's closing balance unchanged, a 150-entry statement exports all rows, and reports have no ledger side effects.

### F · Voice and multilingual follow-ups

- **Build** typed and mock-transcript paths for “Prepare a quote”, “Change the quantity to 250”, “What is available to ship?”, “Show unmatched payments” and “Sharma ji ka statement dikhao”. Use English and Hinglish first, with Hindi and Kannada fixture coverage for the main intents. Add a spoken recap through the existing playback interface.
- **Integrate** with B–E through typed review links. Resolve corrections against an explicit draft revision. Ask for clarification when several customers, open quotes or products fit. If a feature is disabled, describe the available action without inventing results.
- **Pass when** a quote never becomes a sale through chat alone, the corrected quote retains its customer and pricing, a stale draft cannot overwrite newer edits, and the original Sharma multi-action example still works. Mock transcripts test intent routing separately from live speech recognition.

### G · Independent verification and migration rehearsal

- **Build first** isolated fixtures, a V2-to-V3 upgrade test, and browser test outlines for the shared story. Include cross-business attempts, reload, retries, date changes, ambiguous names, repeated imports and mobile width of 375 px. Use mock mode and synthetic records exclusively.
- **Integrate** the release suite once feature modules land. Verify disabled modules leave existing pages usable. Serialize shared report generation and use an isolated database copy for migration and rollback rehearsal.
- **Pass when** all V2 assertions still hold, new acceptance stories pass on desktop and mobile, scoped exports contain only the correct business, and lint, type checks, tests and production build pass. Publish exact results and unresolved issues in the handoff.

## Merge order and release checks

| Checkpoint | Ready when | What can run in parallel |
| --- | --- | --- |
| 0 · Interfaces | A publishes contracts and G publishes fixtures. | B–F prototype against the fixture, with no shared file edits. |
| 1 · Independent features | Each owner demonstrates its happy path, failure case and duplicate request behavior where applicable. | B and C exercise reservation hooks. D and E reconcile imports with statements. F checks ambiguity and review links. |
| 2 · Integration | A merges B and D, enables C only after stock checks pass, then connects E and F. | G runs the upgrade test and acceptance story on each integrated build. |
| 3 · Release candidate | G records the final matrix and A verifies rollback. | Review the mobile demo, customer copy, exported balances and mock-provider status together. |

**Release checks** — run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm eval:report`, `pnpm test:e2e` and `pnpm build` on the integrated code. Retain the existing 253 deterministic checks and 12 browser flows as regression coverage. Record any intentional change to an old expectation. A successful mock run cannot establish live provider accuracy.

**Go/no-go measures** — zero duplicate financial entries under retries, zero unexplained paise differences between invoice, receipt and statement, zero cross-business records in exports, and zero financial writes from previews. The owner should be able to complete the shared story without typing the same customer, item, quantity or price a second time.

**Universal agent handoff** — report owned files, interfaces consumed and supplied, migrations and rollback notes, commands run with results, a short demo path, and outstanding blockers. If a change requires a shared file, send A the proposed interface and integration instructions.

## Next features after the core workflow

| Package | First useful increment | Release condition |
| --- | --- | --- |
| Supplier desk | Durable private originals, invoice-to-PO exception queue, dispute notes, due calendar and a link from a reviewed document to an existing purchase. | Resolve the sample ₹5,000 discrepancy without creating a duplicate payable. Support audited corrections before allowing new payable creation. |
| Forecast feedback | Save dated forecast snapshots. Compare expected collections with actual receipts and explain variance by invoice. Offer a customer-specific rate only when the evidence is shown. | A late or reversed payment can be traced to the correct forecast period. Keep manual rates and opening cash available. |
| Background Autopilot | A scheduled runner, retry history, missed-run recovery, rule versioning and a dry-run preview. Reuse existing event keys. | Simulated downtime and competing workers produce one effect. Use a single database owner locally or a shared database for separate workers. |
| Shared workspace | Recoverable login, owner/operator/accountant permissions, task assignment and an actor-level audit trail. | Server-enforced roles, revocation and tested recovery before real shared use. Include private storage, backups and restore rehearsal for hosted use. |
| Communications | Consent and preference controls, an approval queue, simulated delivery status and reply logging for collection drafts. | Verify end to end with a fake transport. Real WhatsApp, email or calendar activity requires separate authorization and provider setup. |

Defer automated money movement, broad tax compliance, multi-warehouse logistics and live integrations until their individual requirements and verification plans are approved.
