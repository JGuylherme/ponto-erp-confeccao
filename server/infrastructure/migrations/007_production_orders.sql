CREATE TABLE IF NOT EXISTS production_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  product_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('planning','separation','cutting','sewing','finishing','quality','completed','cancelled')) DEFAULT 'planning',
  planned_quantity INTEGER NOT NULL CHECK (planned_quantity > 0),
  produced_quantity INTEGER NOT NULL DEFAULT 0 CHECK (produced_quantity >= 0),
  rejected_quantity INTEGER NOT NULL DEFAULT 0 CHECK (rejected_quantity >= 0),
  priority TEXT NOT NULL CHECK (priority IN ('Normal','Alta')) DEFAULT 'Normal',
  due_date TEXT,
  assigned TEXT NOT NULL,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id, company_id),
  FOREIGN KEY (recipe_id, company_id) REFERENCES product_recipes(id, company_id)
);

CREATE TABLE IF NOT EXISTS production_order_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  production_order_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  planned_quantity INTEGER NOT NULL CHECK (planned_quantity > 0),
  produced_quantity INTEGER NOT NULL DEFAULT 0 CHECK (produced_quantity >= 0),
  rejected_quantity INTEGER NOT NULL DEFAULT 0 CHECK (rejected_quantity >= 0),
  FOREIGN KEY (production_order_id, company_id) REFERENCES production_orders(id, company_id),
  FOREIGN KEY (variant_id, company_id) REFERENCES product_variants(id, company_id),
  UNIQUE (production_order_id, variant_id)
);

CREATE TABLE IF NOT EXISTS production_material_reservations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  production_order_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  required_quantity REAL NOT NULL CHECK (required_quantity > 0),
  consumed_quantity REAL NOT NULL DEFAULT 0 CHECK (consumed_quantity >= 0 AND consumed_quantity <= required_quantity),
  FOREIGN KEY (production_order_id, company_id) REFERENCES production_orders(id, company_id),
  UNIQUE (production_order_id, material_id)
);

CREATE TABLE IF NOT EXISTS production_events (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  production_order_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  processed_quantity INTEGER NOT NULL DEFAULT 0,
  approved_quantity INTEGER NOT NULL DEFAULT 0,
  rejected_quantity INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (production_order_id, company_id) REFERENCES production_orders(id, company_id)
);

CREATE TABLE IF NOT EXISTS finished_goods_movements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  production_order_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (production_order_id, company_id) REFERENCES production_orders(id, company_id),
  FOREIGN KEY (variant_id, company_id) REFERENCES product_variants(id, company_id)
);

CREATE INDEX IF NOT EXISTS production_company_status ON production_orders(company_id, status, due_date);
CREATE INDEX IF NOT EXISTS production_events_order ON production_events(company_id, production_order_id, created_at);
CREATE INDEX IF NOT EXISTS material_reservations_open ON production_material_reservations(company_id, material_id);

CREATE TRIGGER IF NOT EXISTS production_order_product_insert
BEFORE INSERT ON production_orders
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id=NEW.product_id AND company_id=NEW.company_id AND collection='products')
BEGIN
  SELECT RAISE(ABORT, 'produto não pertence à empresa');
END;
