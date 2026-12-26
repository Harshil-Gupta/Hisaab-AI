# Evaluation

- **Objective** — Measure plan and ledger correctness and verify visible flows.
- **User story** — A judge can reproduce mock checks without an API key.
- **Functional requirements** — Deterministic tests, browser golden paths, and separate opt-in Sarvam verification.
- **Technical approach** — Run Vitest plus Playwright. Use synthetic results as fixtures and keep live metrics separate.
- **Dependencies** — Working local app, installed browser, pnpm.
- **Acceptance criteria** — The evaluation suite covers at least fifty cases and reports actual results.
- **Test scenarios** — Run the full suite, review statuses and capture results in the test report.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
