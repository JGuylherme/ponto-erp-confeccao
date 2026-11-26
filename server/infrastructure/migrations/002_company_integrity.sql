CREATE TRIGGER IF NOT EXISTS users_company_insert
BEFORE INSERT ON users
WHEN NOT EXISTS (SELECT 1 FROM companies WHERE id = NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'company_id inválido');
END;

CREATE TRIGGER IF NOT EXISTS users_company_update
BEFORE UPDATE OF company_id ON users
WHEN NOT EXISTS (SELECT 1 FROM companies WHERE id = NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'company_id inválido');
END;

CREATE TRIGGER IF NOT EXISTS records_company_insert
BEFORE INSERT ON records
WHEN NOT EXISTS (SELECT 1 FROM companies WHERE id = NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'company_id inválido');
END;

CREATE TRIGGER IF NOT EXISTS records_company_update
BEFORE UPDATE OF company_id ON records
WHEN NOT EXISTS (SELECT 1 FROM companies WHERE id = NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'company_id inválido');
END;
