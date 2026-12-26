# Assistant and execution

There is a single planner with scoped business context. Sarvam 105B returns structured intent and typed action suggestions. The output can request a clarification, ask for a deterministic metric, or propose one or more actions. A stored proposal is the only input to confirmation. Retries of a confirmed plan return its stored outcome. A corrected proposal replaces its predecessor atomically.

Sales, payments, linked reminders, and supplier drafts use typed actions with explicit dependencies. Read-only metrics use deterministic queries or scoped records and can run immediately. An unclear customer causes a clarification. Supplier purchase drafts may be left unassigned for review. Document inputs are isolated from the planning flow and have no path to approve or execute an action.
