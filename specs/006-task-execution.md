# Task execution

- **Objective** — Keep payment reminders and supplier work visible after a conversation.
- **User story** — An owner can record a follow-up, resolve its date, then snooze or complete it.
- **Functional requirements** — Today and upcoming views, durable reminders, recurring options, status, and supplier draft review.
- **Technical approach** — Store tasks with optional sale and customer references, and use dates in Asia/Kolkata.
- **Dependencies** — Action plans and deterministic persistence.
- **Acceptance criteria** — A confirmed reminder appears in Tasks and survives a reload.
- **Test scenarios** — Verify relative date resolution, repeat and snooze changes, completion, and persistence.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
