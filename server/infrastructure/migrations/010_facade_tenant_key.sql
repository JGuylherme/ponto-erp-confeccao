CREATE UNIQUE INDEX IF NOT EXISTS facade_batch_lines_tenant_id
  ON facade_batch_lines(id, company_id);
