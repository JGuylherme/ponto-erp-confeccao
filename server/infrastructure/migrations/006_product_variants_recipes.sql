CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  product_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  color TEXT NOT NULL,
  size TEXT NOT NULL,
  stock_on_hand REAL NOT NULL DEFAULT 0 CHECK (stock_on_hand >= 0),
  reserved_quantity REAL NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0 AND reserved_quantity <= stock_on_hand),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (company_id, sku),
  UNIQUE (company_id, product_id, color COLLATE NOCASE, size COLLATE NOCASE),
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS product_recipes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  product_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'archived')),
  estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes > 0),
  instructions TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (company_id, product_id, version),
  UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS product_recipe_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  quantity_per_piece REAL NOT NULL CHECK (quantity_per_piece > 0),
  FOREIGN KEY (recipe_id, company_id) REFERENCES product_recipes(id, company_id),
  UNIQUE (recipe_id, material_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS product_recipes_one_active
  ON product_recipes(company_id, product_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS product_variants_lookup
  ON product_variants(company_id, product_id, active);
CREATE INDEX IF NOT EXISTS product_recipes_history
  ON product_recipes(company_id, product_id, version DESC);

CREATE TRIGGER IF NOT EXISTS product_variant_model_insert
BEFORE INSERT ON product_variants
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id = NEW.product_id AND company_id = NEW.company_id AND collection = 'products')
BEGIN
  SELECT RAISE(ABORT, 'produto não pertence à empresa');
END;

CREATE TRIGGER IF NOT EXISTS product_recipe_model_insert
BEFORE INSERT ON product_recipes
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id = NEW.product_id AND company_id = NEW.company_id AND collection = 'products')
BEGIN
  SELECT RAISE(ABORT, 'produto não pertence à empresa');
END;

CREATE TRIGGER IF NOT EXISTS product_recipe_material_insert
BEFORE INSERT ON product_recipe_lines
WHEN NOT EXISTS (SELECT 1 FROM records WHERE id = NEW.material_id AND company_id = NEW.company_id AND collection = 'materials')
BEGIN
  SELECT RAISE(ABORT, 'insumo não pertence à empresa');
END;
