ALTER TABLE financial_entries ADD COLUMN category TEXT;
ALTER TABLE financial_entries ADD COLUMN notes TEXT;

ALTER TABLE sales_order_lines ADD COLUMN returned_quantity INTEGER NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0);

CREATE TABLE IF NOT EXISTS finished_goods_adjustments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  variant_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  reason TEXT NOT NULL,
  reference TEXT,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (variant_id, company_id) REFERENCES product_variants(id, company_id)
);

CREATE INDEX IF NOT EXISTS finished_goods_adj_variant
  ON finished_goods_adjustments(company_id, variant_id, created_at DESC);
