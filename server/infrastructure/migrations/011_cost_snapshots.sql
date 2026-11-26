ALTER TABLE sales_order_lines
  ADD COLUMN unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0);

ALTER TABLE production_orders
  ADD COLUMN actual_material_cost REAL NOT NULL DEFAULT 0 CHECK (actual_material_cost >= 0);
ALTER TABLE production_orders
  ADD COLUMN actual_facade_cost REAL NOT NULL DEFAULT 0 CHECK (actual_facade_cost >= 0);
