-- This is a server-only schema. Keep it out of the Supabase Data API and grant no access to anon or authenticated.
-- The trusted backend sets hisaab.business_id locally in every transaction from the authenticated workspace session.
-- RLS protects ordinary scoped queries. A role allowed to submit arbitrary SQL can choose its own scope, and
-- superusers or BYPASSRLS roles can bypass policies. Database credentials belong only to the backend.
CREATE SCHEMA IF NOT EXISTS hisaab;
REVOKE ALL ON SCHEMA hisaab FROM PUBLIC;

CREATE TABLE IF NOT EXISTS hisaab.businesses (
  id text PRIMARY KEY,
  profile jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hisaab.businesses ADD COLUMN IF NOT EXISTS forecast_inputs jsonb;

CREATE TABLE IF NOT EXISTS hisaab.customers (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  aliases jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (business_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_name ON hisaab.customers (business_id, lower(name));

CREATE TABLE IF NOT EXISTS hisaab.suppliers (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  PRIMARY KEY (business_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_name ON hisaab.suppliers (business_id, lower(name));

CREATE TABLE IF NOT EXISTS hisaab.sales (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  customer_id text NOT NULL,
  reference text NOT NULL,
  item text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  booked_on date NOT NULL,
  due_on date,
  reversed_at timestamptz,
  PRIMARY KEY (business_id, id),
  UNIQUE (business_id, reference),
  FOREIGN KEY (business_id, customer_id) REFERENCES hisaab.customers
);
CREATE INDEX IF NOT EXISTS sales_customer ON hisaab.sales (business_id, customer_id);
CREATE INDEX IF NOT EXISTS sales_booked_date ON hisaab.sales (business_id, booked_on);

CREATE TABLE IF NOT EXISTS hisaab.payments (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  sale_id text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  received_on date NOT NULL,
  reversed_at timestamptz,
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, sale_id) REFERENCES hisaab.sales
);
CREATE INDEX IF NOT EXISTS payments_sale ON hisaab.payments (business_id, sale_id);

CREATE TABLE IF NOT EXISTS hisaab.expenses (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  incurred_on date NOT NULL,
  reversed_at timestamptz,
  PRIMARY KEY (business_id, id)
);

CREATE TABLE IF NOT EXISTS hisaab.purchases (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  supplier_id text NOT NULL,
  reference text NOT NULL,
  item text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  total_paise bigint NOT NULL CHECK (total_paise > 0),
  placed_on date NOT NULL,
  due_on date,
  PRIMARY KEY (business_id, id),
  UNIQUE (business_id, reference),
  FOREIGN KEY (business_id, supplier_id) REFERENCES hisaab.suppliers
);

CREATE TABLE IF NOT EXISTS hisaab.supplier_payments (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  purchase_id text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  paid_on date NOT NULL,
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, purchase_id) REFERENCES hisaab.purchases
);
CREATE INDEX IF NOT EXISTS supplier_payments_purchase ON hisaab.supplier_payments (business_id, purchase_id);

CREATE TABLE IF NOT EXISTS hisaab.purchase_requests (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  supplier_id text,
  item text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  created_on date NOT NULL,
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, supplier_id) REFERENCES hisaab.suppliers
);

CREATE TABLE IF NOT EXISTS hisaab.tasks (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  title text NOT NULL,
  due_on date NOT NULL,
  due_time time,
  state text NOT NULL CHECK (state IN ('open', 'completed', 'cancelled')),
  priority text NOT NULL CHECK (priority IN ('normal', 'high')),
  repeat text NOT NULL CHECK (repeat IN ('none', 'weekly')),
  customer_id text,
  sale_id text,
  next_from text,
  PRIMARY KEY (business_id, id),
  UNIQUE (business_id, next_from),
  FOREIGN KEY (business_id, customer_id) REFERENCES hisaab.customers,
  FOREIGN KEY (business_id, sale_id) REFERENCES hisaab.sales
);
CREATE INDEX IF NOT EXISTS tasks_due ON hisaab.tasks (business_id, state, due_on);
ALTER TABLE hisaab.tasks ADD COLUMN IF NOT EXISTS collection_task boolean NOT NULL DEFAULT false;
ALTER TABLE hisaab.tasks ADD COLUMN IF NOT EXISTS settled_by text;
ALTER TABLE hisaab.customers ADD COLUMN IF NOT EXISTS preferred_language text;

CREATE TABLE IF NOT EXISTS hisaab.collection_events (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  sale_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('draft','promise','note','followup')),
  body text NOT NULL,
  scheduled_on date,
  language text,
  balance_paise bigint NOT NULL CHECK (balance_paise > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, sale_id) REFERENCES hisaab.sales
);
CREATE INDEX IF NOT EXISTS collection_history ON hisaab.collection_events (business_id, sale_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hisaab.documents (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (business_id, id)
);

CREATE TABLE IF NOT EXISTS hisaab.plans (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  state text NOT NULL CHECK (state IN ('proposed', 'completed', 'failed', 'cancelled')),
  draft jsonb NOT NULL,
  request_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  results jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (business_id, id)
);
ALTER TABLE hisaab.plans ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
CREATE INDEX IF NOT EXISTS plans_created ON hisaab.plans (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS plans_resolved ON hisaab.plans (business_id, resolved_at DESC) WHERE state = 'completed';

CREATE TABLE IF NOT EXISTS hisaab.messages (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  plan_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, plan_id) REFERENCES hisaab.plans
);
CREATE INDEX IF NOT EXISTS messages_created ON hisaab.messages (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hisaab.ledger_entries (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  type text NOT NULL CHECK (type IN ('sale', 'payment', 'expense', 'purchase', 'supplier_payment')),
  record_id text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise <> 0),
  booked_on date NOT NULL,
  reason text,
  reverses_entry_id text,
  PRIMARY KEY (business_id, id),
  UNIQUE (business_id, reverses_entry_id),
  FOREIGN KEY (business_id, reverses_entry_id) REFERENCES hisaab.ledger_entries
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_origin ON hisaab.ledger_entries (business_id, type, record_id) WHERE reverses_entry_id IS NULL;

CREATE TABLE IF NOT EXISTS hisaab.audit_logs (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  event text NOT NULL,
  reference text,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, id)
);

CREATE TABLE IF NOT EXISTS hisaab.rules (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  spec jsonb NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  enabled_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id,id),
  UNIQUE (business_id,spec)
);
CREATE TABLE IF NOT EXISTS hisaab.rule_runs (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  rule_id text NOT NULL,
  event_key text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  sale_id text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id,id),
  FOREIGN KEY (business_id,rule_id) REFERENCES hisaab.rules ON DELETE CASCADE,
  UNIQUE (business_id,rule_id,event_key)
);
REVOKE ALL ON ALL TABLES IN SCHEMA hisaab FROM PUBLIC;

DO $policies$
DECLARE
  table_name text;
  scope_column text;
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA hisaab FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA hisaab FROM %I', api_role);
    END IF;
  END LOOP;
  FOREACH table_name IN ARRAY ARRAY[
    'businesses', 'customers', 'suppliers', 'sales', 'payments', 'expenses', 'purchases',
    'supplier_payments', 'purchase_requests', 'tasks', 'documents', 'plans', 'messages',
    'ledger_entries', 'audit_logs', 'collection_events', 'rules', 'rule_runs'
  ] LOOP
    scope_column := CASE WHEN table_name = 'businesses' THEN 'id' ELSE 'business_id' END;
    EXECUTE format('ALTER TABLE hisaab.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE hisaab.%I FORCE ROW LEVEL SECURITY', table_name);
    IF NOT EXISTS (
      SELECT FROM pg_policies WHERE schemaname = 'hisaab' AND tablename = table_name AND policyname = 'business_scope'
    ) THEN
      EXECUTE format(
        'CREATE POLICY business_scope ON hisaab.%I USING (%I = current_setting(''hisaab.business_id'', true)) WITH CHECK (%I = current_setting(''hisaab.business_id'', true))',
        table_name, scope_column, scope_column
      );
    END IF;
  END LOOP;
END
$policies$;
