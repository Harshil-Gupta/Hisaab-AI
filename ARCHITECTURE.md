# Architecture

[Version 3](specs/012-order-to-cash.md) runs typed commands under the existing business lock. Order dispatch and bank matching post through the existing ledger, with stock movements and reconciliation links in the same transaction. The migration loader applies the V2 base followed by stock, order, reconciliation and policy SQL in order.

The [Version 2 modules](specs/011-version-two.md) share the existing session and transaction boundary. Collection events, receipt drafts and rule effects are committed under the business lock. The assistant and the browser use the same forecast calculation. No background service or external delivery is required.

The Next.js App Router serves the workspace and JSON endpoints. The browser sends text or a bounded audio recording. Server-side Sarvam adapters transcribe, return validated plan suggestions, and optionally speak confirmed summaries. A deterministic mock mode lets judges run the synthetic scenario without credentials.

```mermaid
flowchart LR
  Browser -->|Text or audio| Routes[Next.js route handlers]
  Routes -->|Transcribe and plan| Sarvam[Saaras and 105B]
  Routes -->|Validate and store| Preview[Action preview]
  Preview -->|Explicit confirmation| Ledger[Deterministic ledger and tasks]
  Ledger --> Postgres[(PostgreSQL)]
  Ledger -->|Verified summary| Voice[Bulbul]
  Routes -->|Invoice files| Vision[Document AI Extract]
  Vision -->|Editable fields| Review[Reconciliation review]
```

`lib/contracts.ts` defines the shared schemas. `lib/server/ai` owns model interaction. `lib/server/store.ts` owns transactions, records and approval state. The local database uses embedded PostgreSQL through PGlite. A Postgres connection string supports a dedicated hosted database. An HTTP-only random session capability scopes each workspace. Hosted account identity and shared-team permissions require additional configuration and implementation.

A plan can contain dependent sales, payments and linked reminders. Only a stored, valid proposal is eligible for confirmation. External supplier communications stay as drafts. Document extraction is a separate review flow and has no access to execution tools.
