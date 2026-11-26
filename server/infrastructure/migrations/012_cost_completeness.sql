ALTER TABLE sales_order_lines
  ADD COLUMN cost_complete INTEGER NOT NULL DEFAULT 0 CHECK (cost_complete IN (0, 1));
