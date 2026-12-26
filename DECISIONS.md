# Decisions

- Use one Next.js application with server-side REST adapters for Sarvam. This keeps model capabilities independent of business logic and avoids another orchestration service.
- Use the same PostgreSQL model for a local no-account demo and a hosted PostgreSQL connection. The local default keeps initial setup independent of cloud credentials.
- Keep ledger and task tools deterministic and persist action plans before they can be confirmed. A document extraction result is an editable draft.
- Default development to explicit mock mode. Live mode uses a server-only key and reports provider failures directly.
