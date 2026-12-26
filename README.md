# Hisaab AI

**Run your business by speaking to it.**

Hisaab AI is a voice-first business workspace for Indian MSMEs. A shop owner can describe a sale, an advance, and a follow-up in one instruction. Hisaab turns it into a reviewable plan and, after confirmation, updates the ledger and task list. KaamDone handles reminders and prepare-only supplier requests inside the same workspace.

## Version 3

Try “Sharma ji ke liye 200 gift hampers ka quotation banao, ₹400 per piece.” Then ask “Change the quantity to 250” and open **Review quote**. Check your costs before saving. The customer print view omits private costs and margin.

- **Inventory** lets you add tracked products. Map the appropriate quote lines to a product before acceptance. Acceptance reserves units, cancellation releases them and dispatch books one sale. Use untracked lines for services.
- **Reconciliation** imports a CSV statement with dates, amounts, descriptions and references. Link an advance to an existing receipt or approve a new payment for a specific invoice. Check ambiguous rows manually. No bank connection or money movement is involved.
- **Statements** provides date filters, running balances, printable statements and CSV exports. **Overview** links directly to orders, missed promises, supplier exceptions and unmatched credits.

See [Version 3 workflows](specs/012-order-to-cash.md) for the mock demonstration, feature switches and upgrade notes.

## Version 2

1. **Vasooli** sorts open balances, saves multilingual WhatsApp drafts, tracks calls and promises, and takes confirmed partial or full receipts. Try asking “Aaj kis kis se payment lena hai?”
2. **Autopilot** previews an English or Hinglish rule before you enable it. Try “When an invoice is 7 days overdue, remind me and draft a WhatsApp message”. The app checks active rules on opening, after workspace changes and daily while visible. Messages stay in the workspace for manual review.
3. **Intelligence** projects 7, 14 or 30 days of cash, compares collection assumptions, and models order margins. Save today's available cash before asking “Can I spend ₹50,000 in the next 7 days?” Historical charts are under Insights.

See the [Version 2 specification](specs/011-version-two.md) for the timing rules, limits and acceptance tests.

## Run locally

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). The app starts in mock mode with a private, synthetic **Utsav Corporate Gifts** workspace. Embedded PostgreSQL stores data locally in `.hisaab-data`. Business data belongs to the current browser session. A second browser session starts with its own copy.

1. Open **Ask Hisaab** and select **Try the Sharma order**.
2. Review the ₹80,000 sale, ₹30,000 advance, internal payment reminder and supplier request draft.
3. Confirm to record the sale and payment. The remaining balance is ₹50,000.
4. Open **Documents** and try the PackCraft invoice for evidence of a ₹5,000 purchase-order discrepancy.

The bundled [synthetic voice recording](public/samples/sharma-order.wav) and three [sample invoices](public/samples) use fictional details. The sample audio is narrated in English. The typed demo is Hinglish.

## Connect Sarvam

Create or update `.env` using [.env.example](.env.example). Set `AI_MODE=live` and supply `SARVAM_API_KEY` on the server. The official REST APIs are called by Next.js for Saaras v4 transcription, 105B planning, Bulbul v4 Flash speech, Document AI Extract and translation. The existing `chat.py` is a separate one-call SDK example.

Live requests draw from the configured Sarvam organisation's credit balance. Standard development and CI run mock mode. See [Sarvam API docs](https://docs.sarvam.ai/api/getting-started/welcome) and [pricing](https://docs.sarvam.ai/api/getting-started/pricing).

## Verify and deploy

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm eval
pnpm eval:report
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
```

For an existing installed browser, set `PLAYWRIGHT_CHANNEL=msedge` or `chrome` before `pnpm test:e2e`. `pnpm eval:report` updates the [evaluation dashboard](http://localhost:3000/evaluation) from a fresh mock run. `pnpm eval:live` is an explicit live check that consumes credits. `pnpm db:migrate` prepares the selected database, and `pnpm db:seed` creates a separate synthetic workspace for database inspection. The browser automatically seeds a private demo session.

See [architecture](ARCHITECTURE.md), [deployment](docs/DEPLOYMENT.md), [verification results](docs/TESTING.md), and [hackathon materials](docs/HACKATHON.md). The hackathon build uses a browser-bound workspace session and in-app reminders. It is suitable for a sandbox or single-owner demo. Shared account access, offsite notifications, and hosted deployment verification are tracked in [TODO.md](TODO.md).
