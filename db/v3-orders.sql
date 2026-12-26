CREATE TABLE IF NOT EXISTS hisaab.orders (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  customer_id text NOT NULL,
  reference text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  status text NOT NULL CHECK (status IN ('draft','accepted','cancelled','dispatched')),
  valid_until date NOT NULL,
  sale_id text,
  snapshot jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id,id),
  UNIQUE (business_id,reference),
  UNIQUE (business_id,sale_id),
  FOREIGN KEY (business_id,customer_id) REFERENCES hisaab.customers,
  FOREIGN KEY (business_id,sale_id) REFERENCES hisaab.sales,
  CHECK ((status='dispatched') = (sale_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS orders_updated ON hisaab.orders (business_id,updated_at DESC,id);
CREATE TABLE IF NOT EXISTS hisaab.order_history (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  order_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  snapshot jsonb NOT NULL,
  PRIMARY KEY (business_id,order_id,revision),
  FOREIGN KEY (business_id,order_id) REFERENCES hisaab.orders ON DELETE CASCADE
);
