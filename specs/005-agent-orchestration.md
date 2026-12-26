# Assistant orchestration

- **Objective** — Understand one instruction with several dependent actions.
- **User story** — An owner can correct an amount or clarify a customer before committing.
- **Functional requirements** — Typed actions, validated plans, targeted questions, contextual follow-ups, and scoped read-only metrics.
- **Technical approach** — Sarvam 105B or mock planner proposes typed actions. Confirm applies the persisted plan with deterministic tools.
- **Dependencies** — Provider adapters, shared schemas and scoped ledger.
- **Acceptance criteria** — The Sharma input yields one sale, one payment, one reminder and a supplier draft.
- **Test scenarios** — Exercise English, Hindi, Kannada and Hinglish as well as ambiguous and corrected instructions.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
