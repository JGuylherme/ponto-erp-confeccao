import { randomUUID } from "node:crypto";

export class SqliteRepository {
  constructor(database) {
    this.database = database;
  }

  list(companyId, collection, options = {}) {
    const search = typeof options.query === "string" ? options.query.trim().slice(0, 120) : "";
    const filters = ["company_id = ?", "collection = ?"];
    const values = [companyId, collection];
    if (search) { filters.push("payload LIKE ?"); values.push(`%${search}%`); }
    const where = filters.join(" AND ");
    if (options.page === undefined && options.pageSize === undefined && !search) {
      return this.database.prepare(`SELECT payload FROM records WHERE ${where} ORDER BY created_at DESC`).all(...values).map((item) => JSON.parse(item.payload));
    }
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    const pageSize = Math.max(1, Math.min(100, Math.floor(Number(options.pageSize) || 50)));
    const direction = String(options.direction).toLowerCase() === "asc" ? "ASC" : "DESC";
    const sort = typeof options.sort === "string" && /^[a-zA-Z][a-zA-Z0-9_]{0,48}$/.test(options.sort) ? options.sort : null;
    const orderBy = sort ? `json_extract(payload, '$.${sort}')` : "created_at";
    const items = this.database.prepare(`SELECT payload FROM records WHERE ${where} ORDER BY ${orderBy} ${direction},created_at DESC LIMIT ? OFFSET ?`).all(...values, pageSize, (page - 1) * pageSize).map((item) => JSON.parse(item.payload));
    const total = this.database.prepare(`SELECT COUNT(*) AS total FROM records WHERE ${where}`).get(...values).total;
    return { items, page, pageSize, total };
  }

  create(companyId, collection, payload, actorId) {
    const item = { id: randomUUID(), ...payload };
    this.database.transaction(() => {
      this.database
        .prepare(
          "INSERT INTO records (id, company_id, collection, payload) VALUES (?, ?, ?, ?)",
        )
        .run(item.id, companyId, collection, JSON.stringify(item));
      this.#audit(companyId, actorId, "created", collection, item.id);
    })();
    return item;
  }

  update(companyId, collection, id, changes, actorId) {
    return this.database.transaction(() => {
      const current = this.database
        .prepare(
          "SELECT payload FROM records WHERE id = ? AND company_id = ? AND collection = ?",
        )
        .get(id, companyId, collection);
      if (!current) return null;
      const item = { ...JSON.parse(current.payload), ...changes, id };
      this.database
        .prepare(
          "UPDATE records SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND company_id = ?",
        )
        .run(JSON.stringify(item), id, companyId);
      this.#audit(companyId, actorId, "updated", collection, id);
      return item;
    })();
  }

  remove(companyId, collection, id, actorId) {
    return this.database.transaction(() => {
      const exists = this.database
        .prepare(
          "SELECT 1 FROM records WHERE id = ? AND company_id = ? AND collection = ?",
        )
        .get(id, companyId, collection);
      if (!exists) return false;
      const removed =
        this.database
          .prepare(
            "DELETE FROM records WHERE id = ? AND company_id = ? AND collection = ?",
          )
          .run(id, companyId, collection).changes > 0;
      if (removed) this.#audit(companyId, actorId, "deleted", collection, id);
      return removed;
    })();
  }

  hasMovements(companyId, materialId) {
    return Boolean(
      this.database
        .prepare(
          "SELECT 1 FROM inventory_movements WHERE company_id = ? AND material_id = ? LIMIT 1",
        )
        .get(companyId, materialId),
    );
  }

  hasProductDetails(companyId, productId) {
    return Boolean(
      this.database
        .prepare(
          `
        SELECT 1 FROM product_variants WHERE company_id=? AND product_id=?
        UNION ALL
        SELECT 1 FROM product_recipes WHERE company_id=? AND product_id=? LIMIT 1
      `,
        )
        .get(companyId, productId, companyId, productId),
    );
  }

  hasSupplierReferences(companyId, supplierId) {
    const hasPurchases = this.database
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='purchases'")
      .get();
    if (
      hasPurchases &&
      this.database
        .prepare("SELECT 1 FROM purchases WHERE company_id=? AND supplier_id=? LIMIT 1")
        .get(companyId, supplierId)
    )
      return true;
    const hasFacades = this.database
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='facade_batches'")
      .get();
    if (
      hasFacades &&
      this.database
        .prepare("SELECT 1 FROM facade_batches WHERE company_id=? AND supplier_id=? LIMIT 1")
        .get(companyId, supplierId)
    )
      return true;
    const hasEvaluations = this.database
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='supplier_evaluations'")
      .get();
    if (
      hasEvaluations &&
      this.database
        .prepare("SELECT 1 FROM supplier_evaluations WHERE company_id=? AND supplier_id=? LIMIT 1")
        .get(companyId, supplierId)
    )
      return true;
    return false;
  }

  #audit(companyId, actorId, action, entity, entityId) {
    if (!actorId) return;
    this.database
      .prepare(
        "INSERT INTO audit_logs (id, company_id, user_id, action, entity, entity_id) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(randomUUID(), companyId, actorId, action, entity, entityId);
  }
}
