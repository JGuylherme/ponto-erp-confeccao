CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  material_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  quantity REAL NOT NULL CHECK (quantity > 0),
  reason TEXT NOT NULL,
  reference TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS inventory_movements_company_material
  ON inventory_movements(company_id, material_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS inventory_movement_material_insert
BEFORE INSERT ON inventory_movements
WHEN NOT EXISTS (
  SELECT 1 FROM records
  WHERE id = NEW.material_id
    AND company_id = NEW.company_id
    AND collection = 'materials'
)
BEGIN
  SELECT RAISE(ABORT, 'insumo não pertence à empresa');
END;
