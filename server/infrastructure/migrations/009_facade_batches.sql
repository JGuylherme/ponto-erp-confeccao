CREATE TABLE IF NOT EXISTS facade_batches (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  production_order_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('sewing','finishing')),
  due_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('sent','partially_returned','returned')) DEFAULT 'sent',
  notes TEXT,
  created_by TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id, company_id),
  FOREIGN KEY (production_order_id, company_id) REFERENCES production_orders(id, company_id)
);

CREATE TABLE IF NOT EXISTS facade_batch_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  sent_quantity INTEGER NOT NULL CHECK (sent_quantity > 0),
  FOREIGN KEY (batch_id, company_id) REFERENCES facade_batches(id, company_id),
  FOREIGN KEY (variant_id, company_id) REFERENCES product_variants(id, company_id),
  UNIQUE (batch_id, variant_id),
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS facade_returns (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  return_date TEXT NOT NULL,
  service_unit_cost REAL NOT NULL CHECK (service_unit_cost >= 0),
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (batch_id, company_id) REFERENCES facade_batches(id, company_id),
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS facade_return_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  return_id TEXT NOT NULL,
  batch_line_id TEXT NOT NULL,
  approved_quantity INTEGER NOT NULL CHECK (approved_quantity >= 0),
  rejected_quantity INTEGER NOT NULL CHECK (rejected_quantity >= 0),
  FOREIGN KEY (return_id, company_id) REFERENCES facade_returns(id, company_id),
  FOREIGN KEY (batch_line_id, company_id) REFERENCES facade_batch_lines(id, company_id),
  UNIQUE (return_id, batch_line_id),
  CHECK (approved_quantity + rejected_quantity > 0)
);

CREATE INDEX IF NOT EXISTS facade_batches_open ON facade_batches(company_id, status, due_date);
CREATE INDEX IF NOT EXISTS facade_batch_order ON facade_batches(company_id, production_order_id, stage);
CREATE INDEX IF NOT EXISTS facade_returns_batch ON facade_returns(company_id, batch_id, return_date);

CREATE TRIGGER IF NOT EXISTS facade_supplier_company_insert
BEFORE INSERT ON facade_batches
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id=NEW.supplier_id AND company_id=NEW.company_id AND collection='suppliers')
BEGIN
  SELECT RAISE(ABORT, 'facção não pertence à empresa');
END;
