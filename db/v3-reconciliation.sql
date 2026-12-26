CREATE TABLE IF NOT EXISTS hisaab.bank_rows (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  import_id text NOT NULL,
  account text NOT NULL,
  account_key text NOT NULL,
  booked_on date NOT NULL,
  reference text NOT NULL,
  ref_key text NOT NULL,
  direction text NOT NULL CHECK(direction IN ('credit','debit','refund')),
  description text NOT NULL,
  amount_paise bigint NOT NULL CHECK(amount_paise > 0),
  state text NOT NULL CHECK(state IN ('unmatched','review','linked','excluded')),
  issue text NOT NULL DEFAULT '',
  payment_id text,
  revision int NOT NULL DEFAULT 1 CHECK(revision > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id,id),
  UNIQUE (business_id,payment_id),
  CHECK((payment_id IS NOT NULL) = (state = 'linked')),
  CHECK(payment_id IS NULL OR direction = 'credit'),
  FOREIGN KEY (business_id,payment_id) REFERENCES hisaab.payments
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_row_reference ON hisaab.bank_rows (business_id,account_key,ref_key) WHERE ref_key <> '';
CREATE INDEX IF NOT EXISTS bank_row_date ON hisaab.bank_rows (business_id,booked_on DESC,created_at DESC);
