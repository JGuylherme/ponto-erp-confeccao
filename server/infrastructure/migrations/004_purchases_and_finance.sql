CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  supplier_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'partially_received', 'received')) DEFAULT 'draft',
  expected_date TEXT,
  due_date TEXT,
  reference TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  received_quantity REAL NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
  FOREIGN KEY (purchase_id, company_id) REFERENCES purchases(id, company_id),
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS financial_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('payable', 'receivable')),
  description TEXT NOT NULL,
  related_type TEXT NOT NULL,
  related_id TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount >= 0),
  paid_amount REAL NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= amount),
  due_date TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (company_id, entry_type, related_type, related_id),
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS financial_payments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  entry_id TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  paid_at TEXT NOT NULL,
  method TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (entry_id, company_id) REFERENCES financial_entries(id, company_id)
);

CREATE INDEX IF NOT EXISTS purchases_company_status ON purchases(company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS finance_company_due ON financial_entries(company_id, entry_type, due_date);
CREATE INDEX IF NOT EXISTS finance_payments_entry ON financial_payments(company_id, entry_id, paid_at);

CREATE TRIGGER IF NOT EXISTS purchase_supplier_company_insert
BEFORE INSERT ON purchases
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id = NEW.supplier_id AND company_id = NEW.company_id AND collection = 'suppliers')
BEGIN
  SELECT RAISE(ABORT, 'fornecedor não pertence à empresa');
END;

CREATE TRIGGER IF NOT EXISTS purchase_line_material_company_insert
BEFORE INSERT ON purchase_lines
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id = NEW.material_id AND company_id = NEW.company_id AND collection = 'materials')
BEGIN
  SELECT RAISE(ABORT, 'insumo não pertence à empresa');
END;
