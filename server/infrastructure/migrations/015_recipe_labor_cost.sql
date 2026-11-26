ALTER TABLE product_recipes
  ADD COLUMN labor_cost_per_piece REAL NOT NULL DEFAULT 0 CHECK (labor_cost_per_piece >= 0);
