ALTER TABLE sales_order_lines
  ADD COLUMN material_unit_cost REAL NOT NULL DEFAULT 0 CHECK (material_unit_cost >= 0);

ALTER TABLE sales_order_lines
  ADD COLUMN labor_unit_cost REAL NOT NULL DEFAULT 0 CHECK (labor_unit_cost >= 0);

UPDATE sales_order_lines SET material_unit_cost = unit_cost;
