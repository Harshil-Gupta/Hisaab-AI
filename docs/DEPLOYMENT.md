# Deployment

## Local demo

Run `pnpm install --frozen-lockfile`, `pnpm dev`, and open localhost on port 3000. Mock mode and embedded PostgreSQL work without credentials. For a local production check run `pnpm build` and `pnpm start`. Use HTTPS or localhost for microphone access.

## Vercel with hosted PostgreSQL

Use a dedicated PostgreSQL database or Supabase project. Set `DATABASE_URL` to a connection string suitable for serverless connections, with the correct provider TLS settings. The application uses parameterized queries and can use a transaction pooler. Keep the `hisaab` schema out of the public Data API. Run `pnpm db:migrate` locally with an owner connection in `DATABASE_MIGRATION_URL`. For a least-privilege runtime, set `HISAAB_MIGRATE_ON_STARTUP=false` and use a `NOBYPASSRLS` non-owner connection in `DATABASE_URL`, with `USAGE` on the private schema and required DML privileges on its tables. The trusted backend sets the business scope for each transaction. Keep both connection strings off clients and exclude the migration credential from the hosting environment.

Import the project into Vercel, keep the framework preset Next.js, select Node 22 or newer, and use `pnpm install --frozen-lockfile` and `pnpm build`. Set `AI_MODE=mock` for the public judge demo. For a restricted live deployment, set `AI_MODE=live`, `SARVAM_API_KEY` and the explicit provider controls from `.env.example`. Durable hosting requires a database connection because an ephemeral serverless filesystem cannot retain local data across instances. Use the internal task dashboard for reminders.

Hosted deployment and public submission remain separate operations. [Supabase connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres) and [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables).
