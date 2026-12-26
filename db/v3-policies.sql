ALTER TABLE hisaab.purchase_requests ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE hisaab.messages ADD COLUMN IF NOT EXISTS handoff jsonb;
DO $policies$
DECLARE
  table_name text;
  api_role text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['orders','order_history','products','stock_movements','bank_rows'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE hisaab.%I FROM PUBLIC', table_name);
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE hisaab.%I FROM %I', table_name, api_role);
      END IF;
    END LOOP;
    EXECUTE format('ALTER TABLE hisaab.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE hisaab.%I FORCE ROW LEVEL SECURITY', table_name);
    IF NOT EXISTS (
      SELECT FROM pg_policies WHERE schemaname = 'hisaab' AND tablename = table_name AND policyname = 'business_scope'
    ) THEN
      EXECUTE format(
        'CREATE POLICY business_scope ON hisaab.%I USING (business_id = current_setting(''hisaab.business_id'', true)) WITH CHECK (business_id = current_setting(''hisaab.business_id'', true))',
        table_name
      );
    END IF;
  END LOOP;
END
$policies$;
