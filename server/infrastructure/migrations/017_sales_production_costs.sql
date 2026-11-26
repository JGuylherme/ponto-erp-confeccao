ALTER TABLE sales_orders ADD COLUMN is_quote INTEGER NOT NULL DEFAULT 0 CHECK (is_quote IN (0,1));
ALTER TABLE sales_orders ADD COLUMN quote_valid_until TEXT;
ALTER TABLE sales_orders ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);
ALTER TABLE sales_orders ADD COLUMN freight_amount REAL NOT NULL DEFAULT 0 CHECK (freight_amount >= 0);
ALTER TABLE sales_orders ADD COLUMN payment_method TEXT;
ALTER TABLE sales_orders ADD COLUMN installment_count INTEGER NOT NULL DEFAULT 1 CHECK (installment_count BETWEEN 1 AND 24);
ALTER TABLE sales_orders ADD COLUMN representative_id TEXT;
ALTER TABLE sales_orders ADD COLUMN shipping_carrier TEXT;
ALTER TABLE sales_orders ADD COLUMN tracking_code TEXT;
ALTER TABLE sales_orders ADD COLUMN delivery_proof TEXT;
ALTER TABLE sales_orders ADD COLUMN shipped_at TEXT;
ALTER TABLE sales_orders ADD COLUMN delivered_at TEXT;

CREATE TABLE IF NOT EXISTS sales_representatives (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  commission_rate REAL NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id, company_id)
);
CREATE INDEX IF NOT EXISTS sales_representatives_company ON sales_representatives(company_id,active,name);

CREATE TABLE IF NOT EXISTS sales_installments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  sales_order_id TEXT NOT NULL,
  installment_number INTEGER NOT NULL CHECK (installment_number > 0),
  amount REAL NOT NULL CHECK (amount >= 0),
  due_date TEXT,
  financial_entry_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (sales_order_id,company_id) REFERENCES sales_orders(id,company_id),
  FOREIGN KEY (financial_entry_id,company_id) REFERENCES financial_entries(id,company_id),
  UNIQUE (sales_order_id,installment_number),
  UNIQUE (financial_entry_id,company_id)
);

CREATE TABLE IF NOT EXISTS sales_commissions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  sales_order_id TEXT NOT NULL,
  representative_id TEXT NOT NULL,
  commission_rate REAL NOT NULL CHECK (commission_rate BETWEEN 0 AND 100),
  commission_base REAL NOT NULL CHECK (commission_base >= 0),
  amount REAL NOT NULL CHECK (amount >= 0),
  financial_entry_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (sales_order_id,company_id) REFERENCES sales_orders(id,company_id),
  FOREIGN KEY (representative_id,company_id) REFERENCES sales_representatives(id,company_id),
  FOREIGN KEY (financial_entry_id,company_id) REFERENCES financial_entries(id,company_id),
  UNIQUE (sales_order_id,representative_id)
);

CREATE TABLE IF NOT EXISTS sales_shipments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  sales_order_id TEXT NOT NULL,
  carrier TEXT,
  tracking_code TEXT,
  proof_reference TEXT,
  shipped_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  delivered_at TEXT,
  notes TEXT,
  created_by TEXT NOT NULL,
  FOREIGN KEY (sales_order_id,company_id) REFERENCES sales_orders(id,company_id)
);
CREATE INDEX IF NOT EXISTS sales_shipments_order ON sales_shipments(company_id,sales_order_id,shipped_at);

INSERT INTO sales_installments (id,company_id,sales_order_id,installment_number,amount,due_date,financial_entry_id)
SELECT lower(hex(randomblob(16))),f.company_id,f.related_id,1,f.amount,f.due_date,f.id
FROM financial_entries f
JOIN sales_orders o ON o.id=f.related_id AND o.company_id=f.company_id
WHERE f.related_type='sales_order' AND f.entry_type='receivable';

ALTER TABLE sales_order_lines ADD COLUMN other_unit_cost REAL NOT NULL DEFAULT 0 CHECK (other_unit_cost >= 0);
ALTER TABLE sales_order_lines ADD COLUMN facade_unit_cost REAL NOT NULL DEFAULT 0 CHECK (facade_unit_cost >= 0);
ALTER TABLE product_variants ADD COLUMN average_unit_cost REAL NOT NULL DEFAULT 0 CHECK (average_unit_cost >= 0);
ALTER TABLE product_variants ADD COLUMN average_material_cost REAL NOT NULL DEFAULT 0 CHECK (average_material_cost >= 0);
ALTER TABLE product_variants ADD COLUMN average_labor_cost REAL NOT NULL DEFAULT 0 CHECK (average_labor_cost >= 0);
ALTER TABLE product_variants ADD COLUMN average_facade_cost REAL NOT NULL DEFAULT 0 CHECK (average_facade_cost >= 0);
ALTER TABLE product_variants ADD COLUMN average_other_cost REAL NOT NULL DEFAULT 0 CHECK (average_other_cost >= 0);
ALTER TABLE production_orders ADD COLUMN current_stage_key TEXT NOT NULL DEFAULT 'planning';
ALTER TABLE production_orders ADD COLUMN assigned_employee_id TEXT;
ALTER TABLE production_orders ADD COLUMN actual_labor_cost REAL NOT NULL DEFAULT 0 CHECK (actual_labor_cost >= 0);
ALTER TABLE production_orders ADD COLUMN actual_other_cost REAL NOT NULL DEFAULT 0 CHECK (actual_other_cost >= 0);
ALTER TABLE production_orders ADD COLUMN facade_cost_allocated REAL NOT NULL DEFAULT 0 CHECK (facade_cost_allocated >= 0);
ALTER TABLE production_events ADD COLUMN labor_cost REAL NOT NULL DEFAULT 0 CHECK (labor_cost >= 0);
ALTER TABLE production_events ADD COLUMN other_cost REAL NOT NULL DEFAULT 0 CHECK (other_cost >= 0);
ALTER TABLE production_events ADD COLUMN started_at TEXT;
ALTER TABLE production_events ADD COLUMN completed_at TEXT;
ALTER TABLE production_events ADD COLUMN stage_key TEXT;
ALTER TABLE production_events ADD COLUMN employee_id TEXT;

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  role TEXT,
  email TEXT,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id,company_id)
);
CREATE INDEX IF NOT EXISTS employees_company ON employees(company_id,active,name);

CREATE TABLE IF NOT EXISTS production_stage_definitions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  stage_key TEXT NOT NULL,
  label TEXT NOT NULL,
  stage_type TEXT NOT NULL CHECK (stage_type IN ('planning','separation','cutting','sewing','finishing','quality','custom')),
  position INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (company_id,stage_key),
  UNIQUE (company_id,position)
);
CREATE INDEX IF NOT EXISTS production_stages_order ON production_stage_definitions(company_id,enabled,position);

INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position)
SELECT lower(hex(randomblob(16))),id,'planning','Planejamento','planning',1 FROM companies;
INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position)
SELECT lower(hex(randomblob(16))),id,'separation','Separação de materiais','separation',2 FROM companies;
INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position)
SELECT lower(hex(randomblob(16))),id,'cutting','Corte','cutting',3 FROM companies;
INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position)
SELECT lower(hex(randomblob(16))),id,'sewing','Costura','sewing',4 FROM companies;
INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position)
SELECT lower(hex(randomblob(16))),id,'finishing','Acabamento','finishing',5 FROM companies;
INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position)
SELECT lower(hex(randomblob(16))),id,'quality','Revisão de qualidade','quality',6 FROM companies;
UPDATE production_orders SET current_stage_key=status WHERE status NOT IN ('completed','cancelled');

CREATE TABLE IF NOT EXISTS production_material_consumptions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  production_order_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  planned_quantity REAL NOT NULL CHECK (planned_quantity >= 0),
  actual_quantity REAL NOT NULL CHECK (actual_quantity >= 0),
  wasted_quantity REAL NOT NULL DEFAULT 0 CHECK (wasted_quantity >= 0),
  unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (production_order_id,company_id) REFERENCES production_orders(id,company_id)
);
CREATE INDEX IF NOT EXISTS production_material_costs ON production_material_consumptions(company_id,material_id,production_order_id);

CREATE TABLE IF NOT EXISTS product_recipe_cost_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('packaging','energy','overhead','tax_fee','other')),
  description TEXT NOT NULL,
  cost_per_piece REAL NOT NULL CHECK (cost_per_piece >= 0),
  FOREIGN KEY (recipe_id,company_id) REFERENCES product_recipes(id,company_id),
  UNIQUE (recipe_id,category,description)
);

CREATE TABLE IF NOT EXISTS sales_order_cost_snapshots (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  sales_order_line_id TEXT NOT NULL REFERENCES sales_order_lines(id),
  recipe_id TEXT,
  component_type TEXT NOT NULL CHECK (component_type IN ('material','labor','packaging','energy','overhead','tax_fee','other')),
  material_id TEXT,
  description TEXT NOT NULL,
  quantity_per_piece REAL NOT NULL CHECK (quantity_per_piece >= 0),
  unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
  cost_per_piece REAL NOT NULL CHECK (cost_per_piece >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sales_cost_snapshot_line ON sales_order_cost_snapshots(company_id,sales_order_line_id);

CREATE TABLE IF NOT EXISTS supplier_evaluations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  on_time INTEGER NOT NULL CHECK (on_time IN (0,1)),
  quality INTEGER NOT NULL CHECK (quality BETWEEN 1 AND 5),
  notes TEXT,
  evaluated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by TEXT NOT NULL,
  FOREIGN KEY (supplier_id) REFERENCES records(id)
);
CREATE INDEX IF NOT EXISTS supplier_evaluations_history ON supplier_evaluations(company_id,supplier_id,evaluated_at DESC);

ALTER TABLE production_orders ADD COLUMN actual_output_cost REAL NOT NULL DEFAULT 0 CHECK (actual_output_cost >= 0);
ALTER TABLE production_orders ADD COLUMN material_cost_allocated REAL NOT NULL DEFAULT 0 CHECK (material_cost_allocated >= 0);
ALTER TABLE production_orders ADD COLUMN labor_cost_allocated REAL NOT NULL DEFAULT 0 CHECK (labor_cost_allocated >= 0);
ALTER TABLE production_orders ADD COLUMN other_cost_allocated REAL NOT NULL DEFAULT 0 CHECK (other_cost_allocated >= 0);
