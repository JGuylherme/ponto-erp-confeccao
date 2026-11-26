ALTER TABLE sales_order_lines
  ADD COLUMN reserved_quantity INTEGER NOT NULL DEFAULT 0
  CHECK (reserved_quantity >= 0 AND reserved_quantity <= quantity);

ALTER TABLE production_orders ADD COLUMN sales_order_id TEXT;

CREATE INDEX IF NOT EXISTS production_sales_order
  ON production_orders(company_id, sales_order_id);

CREATE TRIGGER IF NOT EXISTS production_sales_order_company_insert
BEFORE INSERT ON production_orders
WHEN NEW.sales_order_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM sales_orders WHERE id=NEW.sales_order_id AND company_id=NEW.company_id
)
BEGIN
  SELECT RAISE(ABORT, 'pedido de venda não pertence à empresa');
END;
