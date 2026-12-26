# API contracts

Version 2 uses the same workspace POST. Collection commands are `collection`, `collection_batch` and `customer_payment`. They carry a UUID request ID and the expected outstanding paise per invoice. Payments require explicit confirmation. Rules use `enable_rule`, `toggle_rule` and `run_rules`. Enabling or changing state requires confirmation. `save_forecast` accepts dated inputs and a cash revision from the snapshot. See [the workflow specification](../specs/011-version-two.md).

Handlers return JSON and errors with an `error` string. `/api/workspace` creates an HTTP-only workspace session on the initial GET. All subsequent endpoints scope requests to that session. Browser writes require a same-origin request. The shared schema is in [lib/contracts.ts](../lib/contracts.ts).

| Method and path | Request | Result |
| --- | --- | --- |
| `GET /api/workspace` | Session cookie when present | Workspace snapshot |
| `POST /api/workspace` | Typed workspace operation | Updated snapshot |
| `POST /api/assistant` | `text`, `language` | Reply and optional proposed plan |
| `POST /api/assistant/confirm` | `planId`, `decision`, `language` | Recorded outcome and snapshot |
| `POST /api/voice` | Multipart `file`, `language`, JSON `text`, `language`, or JSON `{ "sample": true }` | Transcript or base64 audio with source |
| `GET /api/documents` | `id` query parameter | Review document and findings |
| `POST /api/documents` | Multipart `file`, or JSON `{ "sample": true }` | Extracted or sample fields and findings |
| `PATCH /api/documents` | `id`, `invoice` | Reviewed fields and recomputed findings |
| `POST /api/translate` | `text`, `language` | Translated draft and source |

Workspace operations include profile onboarding and editing, demo reset, customer and supplier management, and task updates. Audio and invoice routes accept files up to 3 MiB. Microphone sessions stop before the 30-second Saaras REST limit. [Saaras docs](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras).
