# Technical specification

Next.js and React share Zod contracts with server handlers. PostgreSQL runs locally through PGlite or connects through `DATABASE_URL`. You can deploy with a dedicated Supabase Postgres database. The server validates input, loads the caller's scoped data, validates provider output, persists a proposal, and applies a confirmed plan in a transaction. Sarvam providers use bounded server-side HTTP requests. The client handles microphone state with MediaRecorder and browser audio APIs.

Amounts are integer paise. Rates and estimated spend are operational controls. Reporting reads actual ledger and payment records. Assistant output is kept as text and rendered without executing embedded HTML. The demo can use deterministic simulated transcription and invoice fields from named bundled fixtures.
