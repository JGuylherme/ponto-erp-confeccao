CREATE TABLE IF NOT EXISTS sales_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  customer_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','confirmed','partially_delivered','delivered','cancelled')) DEFAULT 'draft',
  order_date TEXT NOT NULL,
  due_date TEXT,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id)
);

CREATE TABLE IF NOT EXISTS sales_order_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  sales_order_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  delivered_quantity INTEGER NOT NULL DEFAULT 0 CHECK (delivered_quantity >= 0 AND delivered_quantity <= quantity),
  unit_price REAL NOT NULL CHECK (unit_price >= 0),
  FOREIGN KEY (sales_order_id, company_id) REFERENCES sales_orders(id, company_id),
  FOREIGN KEY (variant_id, company_id) REFERENCES product_variants(id, company_id),
  UNIQUE (sales_order_id, variant_id)
);

CREATE TABLE IF NOT EXISTS sales_stock_movements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  sales_order_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (sales_order_id, company_id) REFERENCES sales_orders(id, company_id),
  FOREIGN KEY (variant_id, company_id) REFERENCES product_variants(id, company_id)
);

CREATE INDEX IF NOT EXISTS sales_company_status ON sales_orders(company_id, status, order_date DESC);
CREATE INDEX IF NOT EXISTS sales_lines_variant ON sales_order_lines(company_id, variant_id);
CREATE INDEX IF NOT EXISTS sales_movements_order ON sales_stock_movements(company_id, sales_order_id, created_at);

CREATE TRIGGER IF NOT EXISTS sales_customer_company_insert
BEFORE INSERT ON sales_orders
WHEN NOT EXISTS (SELECT 1 FROM customers WHERE id=NEW.customer_id AND company_id=NEW.company_id AND active=1)
BEGIN
  SELECT RAISE(ABORT, 'cliente inativo ou não pertence à empresa');
END;
