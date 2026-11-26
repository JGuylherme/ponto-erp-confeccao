ALTER TABLE companies ADD COLUMN plan_code TEXT NOT NULL DEFAULT 'professional';
ALTER TABLE companies ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE companies ADD COLUMN billing_provider TEXT;
ALTER TABLE companies ADD COLUMN billing_customer_id TEXT;
ALTER TABLE companies ADD COLUMN billing_subscription_id TEXT;
ALTER TABLE companies ADD COLUMN subscription_started_at TEXT;
ALTER TABLE companies ADD COLUMN subscription_period_end TEXT;
ALTER TABLE companies ADD COLUMN implementation_paid_at TEXT;
ALTER TABLE companies ADD COLUMN canceled_at TEXT;

ALTER TABLE production_orders ADD COLUMN planned_material_cost REAL NOT NULL DEFAULT 0;
ALTER TABLE production_orders ADD COLUMN planned_labor_cost REAL NOT NULL DEFAULT 0;
ALTER TABLE production_orders ADD COLUMN planned_other_cost REAL NOT NULL DEFAULT 0;
ALTER TABLE production_orders ADD COLUMN planned_cost_snapshot_at TEXT;

UPDATE production_orders
SET planned_material_cost = planned_quantity * COALESCE((
  SELECT SUM(rl.quantity_per_piece * CAST(json_extract(m.payload,'$.unitCost') AS REAL))
  FROM product_recipe_lines rl
  JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id
  WHERE rl.company_id=production_orders.company_id AND rl.recipe_id=production_orders.recipe_id
),0),
planned_labor_cost = planned_quantity * COALESCE((
  SELECT labor_cost_per_piece FROM product_recipes r
  WHERE r.id=production_orders.recipe_id AND r.company_id=production_orders.company_id
),0),
planned_other_cost = planned_quantity * COALESCE((
  SELECT SUM(cost_per_piece) FROM product_recipe_cost_lines c
  WHERE c.recipe_id=production_orders.recipe_id AND c.company_id=production_orders.company_id
),0),
planned_cost_snapshot_at = COALESCE(created_at,CURRENT_TIMESTAMP)
WHERE planned_cost_snapshot_at IS NULL;

CREATE TABLE IF NOT EXISTS policy_acceptances (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL,
  privacy_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,user_id,terms_version,privacy_version)
);
CREATE INDEX IF NOT EXISTS policy_acceptances_company ON policy_acceptances(company_id,accepted_at DESC);

CREATE TABLE IF NOT EXISTS saas_checkout_sessions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL,
  referral_code TEXT,
  setup_amount REAL NOT NULL,
  monthly_amount REAL NOT NULL,
  setup_checkout_id TEXT UNIQUE,
  setup_checkout_url TEXT,
  subscription_checkout_id TEXT UNIQUE,
  subscription_checkout_url TEXT,
  setup_paid INTEGER NOT NULL DEFAULT 0,
  subscription_checkout_paid INTEGER NOT NULL DEFAULT 0,
  setup_payment_id TEXT,
  first_subscription_payment_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS saas_checkout_setup_id ON saas_checkout_sessions(setup_checkout_id);
CREATE INDEX IF NOT EXISTS saas_checkout_subscription_id ON saas_checkout_sessions(subscription_checkout_id);

CREATE TABLE IF NOT EXISTS saas_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS saas_referral_representatives (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  email TEXT,
  monthly_commission_rate REAL NOT NULL DEFAULT 0 CHECK(monthly_commission_rate BETWEEN 0 AND 100),
  setup_commission_rate REAL NOT NULL DEFAULT 0 CHECK(setup_commission_rate BETWEEN 0 AND 100),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS saas_referral_commissions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  representative_id TEXT NOT NULL REFERENCES saas_referral_representatives(id),
  commission_type TEXT NOT NULL CHECK(commission_type IN ('setup','first_month')),
  base_amount REAL NOT NULL,
  commission_rate REAL NOT NULL,
  amount REAL NOT NULL,
  payment_reference TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,commission_type)
);
CREATE INDEX IF NOT EXISTS saas_referral_commissions_rep ON saas_referral_commissions(representative_id,created_at DESC);

CREATE TABLE IF NOT EXISTS stored_files (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 5242880),
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS stored_files_entity ON stored_files(company_id,entity_type,entity_id);
