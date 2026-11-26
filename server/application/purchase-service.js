import { randomUUID } from "node:crypto";

export class PurchaseService {
  constructor(database, inventory) {
    this.database = database;
    this.inventory = inventory;
  }

  list(companyId, options = {}) {
    const paged=options.page!==undefined||options.pageSize!==undefined;
    const page=Math.max(1,Math.floor(Number(options.page)||1));
    const pageSize=Math.max(1,Math.min(100,Math.floor(Number(options.pageSize)||50)));
    const orderBy={createdAt:"p.created_at",supplier:"json_extract(s.payload,'$.name')",status:"p.status",expectedDate:"p.expected_date",dueDate:"p.due_date",id:"p.id"}[options.sort]??"p.created_at";
    const direction=String(options.direction).toLowerCase()==="asc"?"ASC":"DESC";
    const rows = this.database
      .prepare(
        `
      SELECT p.id, p.supplier_id AS supplierId, json_extract(s.payload, '$.name') AS supplier,
        p.status, p.expected_date AS expectedDate, p.due_date AS dueDate, p.reference,
        p.created_at AS createdAt,p.received_at AS receivedAt,
        COALESCE(SUM(l.quantity * l.unit_cost), 0) AS total,
        COALESCE(SUM(l.quantity), 0) AS pieces
      FROM purchases p
      JOIN records s ON s.id = p.supplier_id AND s.company_id = p.company_id AND s.collection = 'suppliers'
      LEFT JOIN purchase_lines l ON l.purchase_id = p.id AND l.company_id = p.company_id
      WHERE p.company_id = ?
      GROUP BY p.id
      ORDER BY ${orderBy} ${direction},p.created_at DESC
      ${paged?"LIMIT ? OFFSET ?":""}
    `,
      )
      .all(...(paged?[companyId,pageSize,(page-1)*pageSize]:[companyId]));
    const items=rows.map((row) => ({ ...row, total: roundCurrency(row.total) }));
    if(!paged)return items;
    const summary=this.database.prepare(`SELECT COUNT(*) AS total,COUNT(*) FILTER (WHERE p.status='received') AS receivedCount,COALESCE(SUM(CASE WHEN p.status IN ('draft','approved','partially_received') THEN (SELECT COALESCE(SUM(l.quantity*l.unit_cost),0) FROM purchase_lines l WHERE l.purchase_id=p.id AND l.company_id=p.company_id) ELSE 0 END),0) AS pendingValue FROM purchases p WHERE p.company_id=?`).get(companyId);
    return{items,page,pageSize,total:summary.total,summary:{receivedCount:summary.receivedCount,pendingValue:roundCurrency(summary.pendingValue)}};
  }

  get(companyId, purchaseId) {
    const purchase = this.database
      .prepare(
        `
      SELECT p.id, p.supplier_id AS supplierId, json_extract(s.payload, '$.name') AS supplier,
        p.status, p.expected_date AS expectedDate, p.due_date AS dueDate, p.reference, p.created_at AS createdAt,p.received_at AS receivedAt,
        COALESCE(SUM(l.quantity * l.unit_cost), 0) AS total
      FROM purchases p
      JOIN records s ON s.id = p.supplier_id AND s.company_id = p.company_id AND s.collection = 'suppliers'
      LEFT JOIN purchase_lines l ON l.purchase_id = p.id AND l.company_id = p.company_id
      WHERE p.company_id = ? AND p.id = ? GROUP BY p.id
    `,
      )
      .get(companyId, purchaseId);
    if (!purchase) return null;
    purchase.lines = this.database
      .prepare(
        `
      SELECT l.id, l.material_id AS materialId, json_extract(m.payload, '$.name') AS material,
        json_extract(m.payload, '$.unit') AS unit, l.quantity, l.received_quantity AS receivedQuantity,
        l.unit_cost AS unitCost, l.quantity * l.unit_cost AS total
      FROM purchase_lines l
      JOIN records m ON m.id = l.material_id AND m.company_id = l.company_id AND m.collection = 'materials'
      WHERE l.company_id = ? AND l.purchase_id = ? ORDER BY l.rowid
    `,
      )
      .all(companyId, purchaseId);
    purchase.total = roundCurrency(purchase.total);
    purchase.lines = purchase.lines.map((line) => ({
      ...line,
      unitCost: roundCurrency(line.unitCost),
      total: roundCurrency(line.total),
    }));
    return purchase;
  }

  create(companyId, userId, input) {
    const {
      supplierId,
      lines,
      expectedDate = null,
      dueDate = null,
      reference = "",
    } = input ?? {};
    if (
      typeof supplierId !== "string" ||
      !Array.isArray(lines) ||
      lines.length === 0 ||
      lines.length > 100
    )
      throw validationError(
        "Selecione um fornecedor e informe ao menos um insumo.",
      );
    if (typeof reference !== "string" || reference.length > 120)
      throw validationError("A referência deve ter até 120 caracteres.");
    if (!optionalDate(expectedDate) || !optionalDate(dueDate))
      throw validationError("Informe datas válidas.");

    const id = `COMP-${randomUUID().slice(0, 8).toUpperCase()}`;
    this.database.transaction(() => {
      const supplier = this.database
        .prepare(
          "SELECT 1 FROM records WHERE id = ? AND company_id = ? AND collection = 'suppliers'",
        )
        .get(supplierId, companyId);
      if (!supplier)
        throw validationError("Fornecedor não encontrado nesta empresa.");
      this.database
        .prepare(
          "INSERT INTO purchases (id,company_id,supplier_id,expected_date,due_date,reference,created_by) VALUES (?,?,?,?,?,?,?)",
        )
        .run(
          id,
          companyId,
          supplierId,
          expectedDate,
          dueDate,
          reference.trim() || null,
          userId,
        );

      for (const line of lines) {
        if (
          !line ||
          typeof line.materialId !== "string" ||
          !positive(line.quantity) ||
          !nonNegative(line.unitCost) ||
          !hasTwoDecimals(line.unitCost)
        )
          throw validationError(
            "Confira as quantidades e os custos dos insumos.",
          );
        const material = this.database
          .prepare(
            "SELECT 1 FROM records WHERE id = ? AND company_id = ? AND collection = 'materials'",
          )
          .get(line.materialId, companyId);
        if (!material)
          throw validationError("Um dos insumos não pertence a esta empresa.");
        this.database
          .prepare(
            "INSERT INTO purchase_lines (id,company_id,purchase_id,material_id,quantity,unit_cost) VALUES (?,?,?,?,?,?)",
          )
          .run(
            randomUUID(),
            companyId,
            id,
            line.materialId,
            line.quantity,
            line.unitCost,
          );
      }
      this.#audit(companyId, userId, "created", id);
    })();
    return this.get(companyId, id);
  }

  approve(companyId, userId, purchaseId) {
    return this.database.transaction(() => {
      const purchase = this.get(companyId, purchaseId);
      if (!purchase) throw notFound();
      if (purchase.status !== "draft")
        throw conflict("A compra já foi aprovada ou recebida.");
      if (!purchase.lines.length)
        throw validationError("Adicione insumos antes de aprovar a compra.");
      this.database
        .prepare(
          "UPDATE purchases SET status = 'approved' WHERE id = ? AND company_id = ?",
        )
        .run(purchaseId, companyId);
      this.database
        .prepare(
          `
        INSERT INTO financial_entries (id,company_id,entry_type,description,related_type,related_id,amount,due_date,created_by)
        VALUES (?,?,?,?,?,?,?,?,?)
      `,
        )
        .run(
          randomUUID(),
          companyId,
          "payable",
          `Compra ${purchaseId} · ${purchase.supplier}`,
          "purchase",
          purchaseId,
          purchase.total,
          purchase.dueDate,
          userId,
        );
      this.#audit(companyId, userId, "approved", purchaseId);
      return this.get(companyId, purchaseId);
    })();
  }

  receive(companyId, userId, purchaseId, receivedLines) {
    if (!Array.isArray(receivedLines) || receivedLines.length === 0)
      throw validationError("Informe os insumos recebidos.");
    return this.database.transaction(() => {
      const purchase = this.get(companyId, purchaseId);
      if (!purchase) throw notFound();
      if (!["approved", "partially_received"].includes(purchase.status))
        throw conflict(
          "A compra precisa estar aprovada e ainda ter saldo para receber.",
        );
      for (const received of receivedLines) {
        const line = purchase.lines.find(
          (item) => item.id === received?.lineId,
        );
        if (!line || !positive(received.quantity))
          throw validationError("Confira as quantidades recebidas.");
        const remaining = line.quantity - line.receivedQuantity;
        if (received.quantity > remaining)
          throw validationError(
            `O recebimento de ${line.material} excede o saldo pendente.`,
          );
        this.database
          .prepare(
            "UPDATE purchase_lines SET received_quantity = received_quantity + ? WHERE id = ? AND company_id = ?",
          )
          .run(received.quantity, line.id, companyId);
        this.inventory.move(companyId, userId, line.materialId, {
          direction: "in",
          quantity: received.quantity,
          reason: `Recebimento da compra ${purchaseId}`,
          reference: purchase.reference ?? purchaseId,
        });
        const materialRow=this.database.prepare("SELECT payload FROM records WHERE id=? AND company_id=? AND collection='materials'").get(line.materialId,companyId);
        const material=JSON.parse(materialRow.payload);
        const previousQuantity=Number(material.quantity||0)-received.quantity;
        const priorCost=Number(material.unitCost||0);
        const receivedQuantity=Number(received.quantity);
        const newQuantity=Number(material.quantity||0);
        const weightedCost=newQuantity>0?((Math.max(previousQuantity,0)*priorCost)+(receivedQuantity*line.unitCost))/newQuantity:line.unitCost;
        material.unitCost=roundCurrency(weightedCost);
        this.database.prepare("UPDATE records SET payload=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=? AND collection='materials'").run(JSON.stringify(material),line.materialId,companyId);
      }
      const pending = this.database
        .prepare(
          "SELECT COUNT(*) AS count FROM purchase_lines WHERE company_id = ? AND purchase_id = ? AND received_quantity < quantity",
        )
        .get(companyId, purchaseId).count;
      const status = pending ? "partially_received" : "received";
      this.database
        .prepare(
          "UPDATE purchases SET status = ?,received_at=CASE WHEN ?='received' THEN CURRENT_TIMESTAMP ELSE received_at END WHERE id = ? AND company_id = ?",
        )
        .run(status, status, purchaseId, companyId);
      this.#audit(companyId, userId, "received", purchaseId);
      return this.get(companyId, purchaseId);
    })();
  }

  update(companyId, userId, purchaseId, input) {
    const {
      supplierId,
      lines,
      expectedDate = null,
      dueDate = null,
      reference = "",
    } = input ?? {};
    if (
      typeof supplierId !== "string" ||
      !Array.isArray(lines) ||
      lines.length === 0 ||
      lines.length > 100
    )
      throw validationError("Selecione um fornecedor e informe ao menos um insumo.");
    if (typeof reference !== "string" || reference.length > 120)
      throw validationError("A referência deve ter até 120 caracteres.");
    if (!optionalDate(expectedDate) || !optionalDate(dueDate))
      throw validationError("Informe datas válidas.");

    this.database.transaction(() => {
      const current = this.get(companyId, purchaseId);
      if (!current) throw notFound();
      if (current.status !== "draft")
        throw conflict("Somente compras em rascunho podem ser editadas.");
      const supplier = this.database
        .prepare("SELECT 1 FROM records WHERE id = ? AND company_id = ? AND collection = 'suppliers'")
        .get(supplierId, companyId);
      if (!supplier)
        throw validationError("Fornecedor não encontrado nesta empresa.");
      this.database
        .prepare("UPDATE purchases SET supplier_id=?, expected_date=?, due_date=?, reference=? WHERE id=? AND company_id=?")
        .run(supplierId, expectedDate, dueDate, reference.trim() || null, purchaseId, companyId);
      this.database
        .prepare("DELETE FROM purchase_lines WHERE purchase_id=? AND company_id=?")
        .run(purchaseId, companyId);
      for (const line of lines) {
        if (!line || typeof line.materialId !== "string" || !positive(line.quantity) || !nonNegative(line.unitCost) || !hasTwoDecimals(line.unitCost))
          throw validationError("Confira as quantidades e os custos dos insumos.");
        const material = this.database
          .prepare("SELECT 1 FROM records WHERE id = ? AND company_id = ? AND collection = 'materials'")
          .get(line.materialId, companyId);
        if (!material)
          throw validationError("Um dos insumos não pertence a esta empresa.");
        this.database
          .prepare("INSERT INTO purchase_lines (id,company_id,purchase_id,material_id,quantity,unit_cost) VALUES (?,?,?,?,?,?)")
          .run(randomUUID(), companyId, purchaseId, line.materialId, line.quantity, line.unitCost);
      }
      this.#audit(companyId, userId, "updated", purchaseId);
    })();
    return this.get(companyId, purchaseId);
  }

  cancel(companyId, userId, purchaseId) {
    return this.database.transaction(() => {
      const current = this.get(companyId, purchaseId);
      if (!current) throw notFound();
      if (["partially_received", "received"].includes(current.status) || current.lines.some((l) => l.receivedQuantity > 0))
        throw conflict("Não é possível cancelar uma compra que já possui recebimentos.");
      const payable = this.database
        .prepare("SELECT id, paid_amount AS paidAmount FROM financial_entries WHERE company_id=? AND entry_type='payable' AND related_type='purchase' AND related_id=?")
        .get(companyId, purchaseId);
      if (payable && payable.paidAmount > 0)
        throw conflict("Esta compra já possui pagamento registrado no financeiro.");
      if (payable) {
        this.database
          .prepare("DELETE FROM financial_entries WHERE id=? AND company_id=?")
          .run(payable.id, companyId);
      }
      this.database.prepare("DELETE FROM purchase_lines WHERE purchase_id=? AND company_id=?").run(purchaseId, companyId);
      this.database.prepare("DELETE FROM purchases WHERE id=? AND company_id=?").run(purchaseId, companyId);
      this.#audit(companyId, userId, "cancelled", purchaseId);
      return true;
    })();
  }

  #audit(companyId, userId, action, purchaseId) {
    this.database
      .prepare(
        "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
      )
      .run(randomUUID(), companyId, userId, action, "purchase", purchaseId);
  }
}

const positive = (value) => Number.isFinite(value) && value > 0;
const nonNegative = (value) => Number.isFinite(value) && value >= 0;
const optionalDate = (value) =>
  value === null ||
  value === "" ||
  (typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    isValidDate(value));
const isValidDate = (value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};
const hasTwoDecimals = (value) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
const roundCurrency = (value) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100;
function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}
function notFound() {
  const error = new Error("Compra não encontrada.");
  error.status = 404;
  return error;
}
function conflict(message) {
  const error = new Error(message);
  error.status = 409;
  return error;
}
