# Foundation

- **Objective** — Start a local workspace with one command.
- **User story** — A judge can open an isolated demo without signing in.
- **Functional requirements** — Workspace initialization, strict TypeScript, ignored secrets, and current provider configuration.
- **Technical approach** — Next.js route handlers initialize a PostgreSQL workspace and set an HTTP-only session cookie.
- **Dependencies** — Node 22+, pnpm, PostgreSQL or PGlite.
- **Acceptance criteria** — Two browser sessions receive different workspace IDs and equivalent synthetic data.
- **Test scenarios** — Start the app and open two independent browser contexts.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
