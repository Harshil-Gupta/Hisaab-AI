CREATE TABLE IF NOT EXISTS hisaab.products (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  on_hand integer NOT NULL CHECK (on_hand >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND on_hand),
  threshold integer NOT NULL CHECK (threshold >= 0),
  reorder_quantity integer NOT NULL CHECK (reorder_quantity > 0),
  supplier_id text,
  reorder_id text,
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, supplier_id) REFERENCES hisaab.suppliers,
  FOREIGN KEY (business_id, reorder_id) REFERENCES hisaab.purchase_requests
);
CREATE UNIQUE INDEX IF NOT EXISTS products_unique_name ON hisaab.products (business_id, lower(name));

CREATE TABLE IF NOT EXISTS hisaab.stock_movements (
  business_id text NOT NULL REFERENCES hisaab.businesses ON DELETE CASCADE,
  id text NOT NULL,
  product_id text NOT NULL,
  order_id text,
  line_id text,
  action text NOT NULL CHECK (action IN ('opening','adjust','reserve','release','dispatch','return','no_return')),
  quantity integer NOT NULL CHECK (quantity >= 0),
  delta integer NOT NULL,
  reserved_delta integer NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id, id),
  UNIQUE (business_id, order_id, line_id, action),
  FOREIGN KEY (business_id, product_id) REFERENCES hisaab.products,
  CHECK ((order_id IS NULL AND line_id IS NULL AND action IN ('opening','adjust')) OR
         (order_id IS NOT NULL AND line_id IS NOT NULL AND action NOT IN ('opening','adjust')))
);
CREATE INDEX IF NOT EXISTS movements_by_product ON hisaab.stock_movements (business_id, product_id, created_at DESC, id);
