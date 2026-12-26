# Database schema

Version 2 adds business-scoped `collection_events`, `rules` and `rule_runs`. A rule is unique by business and specification. A run is unique by business, rule and event key. Tasks can link to a settling payment for reversal. Dated forecast assumptions live in `businesses.forecast_inputs` and customer language overrides in `customers.preferred_language`.

The [SQL migration](../db/001-hisaab.sql) is authoritative. Tables live in the private `hisaab` schema. The business record scopes party directories, sales, payments, purchases, expenses, tasks, purchase drafts, documents, messages, action plans and audits. Composite keys and scoped foreign keys prevent a sale or payment from linking to another business. Read models derive current balances from their source records.

The database layer uses a local PGlite database by default. `DATABASE_URL` connects the same schema to PostgreSQL. For hosted use, the application owns authorization and uses a dedicated database connection. Keep the `hisaab` schema out of the Supabase Data API's exposed schema list.
