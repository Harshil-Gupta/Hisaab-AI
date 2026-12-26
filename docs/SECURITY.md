# Security and reliability

- Sarvam and database credentials stay on the server. The `.env` file and local database are ignored by Git.
- The random, HTTP-only workspace cookie is a bearer session. Database queries use the authorized business ID, with same-origin checks for mutations. A separate browser context receives a fresh synthetic business.
- Typed input and scoped lookups constrain model suggestions. Documents contribute extracted fields to a human review and cannot submit tools or payment instructions.
- Ledger writes run after explicit confirmation and execute transactionally. Replays use the existing plan outcome. Supplier requests remain drafts. Money movement and external messages are outside the demo.
- Upload body limits and file-type checks apply before provider submission. Provider errors are surfaced without showing keys or raw request bodies. Mock mode avoids all live API calls.
- Deploy any live instance behind access controls. Connect a dedicated database role, protect secrets and files, and use provider-level budgets as well as the application's estimates. Browser sessions are suitable for isolated demo workspaces. Account recovery and collaborative roles need an identity provider.
