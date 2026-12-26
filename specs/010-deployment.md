# Deployment

- **Objective** — Run a predictable demo from a clean checkout.
- **User story** — The owner can start locally and configure a dedicated hosted database when authorized.
- **Functional requirements** — Environment example, migration command, build verification, and setup guide.
- **Technical approach** — Use Next.js with a dedicated Supabase/PostgreSQL connection for durable hosting.
- **Dependencies** — A PostgreSQL URL for hosted use and explicit live-provider configuration if desired.
- **Acceptance criteria** — Local production build succeeds and setup steps identify hosted prerequisites.
- **Test scenarios** — Install from lockfile, run build and start, and verify database setup and health.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
