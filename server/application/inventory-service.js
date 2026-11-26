import { randomUUID } from "node:crypto";

export class InventoryService {
  constructor(database) {
    this.database = database;
  }

  listMovements(companyId, materialId) {
    return this.database
      .prepare(
        "SELECT inventory_movements.id,inventory_movements.material_id AS materialId,inventory_movements.direction,inventory_movements.quantity,inventory_movements.reason,inventory_movements.reference,inventory_movements.created_at AS createdAt,users.name AS userName FROM inventory_movements LEFT JOIN users ON users.id = inventory_movements.user_id AND users.company_id = inventory_movements.company_id WHERE inventory_movements.company_id = ? AND inventory_movements.material_id = ? ORDER BY inventory_movements.created_at DESC LIMIT 100",
      )
      .all(companyId, materialId);
  }

  reservedMap(companyId) {
    const hasTable = this.database
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_material_reservations'")
      .get();
    if (!hasTable) return {};
    const rows = this.database
      .prepare(
        `
        SELECT r.material_id AS materialId, COALESCE(SUM(r.required_quantity - r.consumed_quantity), 0) AS quantity
        FROM production_material_reservations r
        JOIN production_orders p ON p.id = r.production_order_id AND p.company_id = r.company_id
        WHERE r.company_id = ? AND p.status NOT IN ('completed', 'cancelled')
        GROUP BY r.material_id
      `,
      )
      .all(companyId);
    return Object.fromEntries(rows.map((row) => [row.materialId, Number(row.quantity || 0)]));
  }

  move(
    companyId,
    userId,
    materialId,
    { direction, quantity, reason, reference = "" },
  ) {
    if (!["in", "out"].includes(direction))
      throw validationError("Selecione entrada ou saída.");
    if (!Number.isFinite(quantity) || quantity <= 0)
      throw validationError("Informe uma quantidade maior que zero.");
    if (
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.trim().length > 120
    )
      throw validationError("Informe o motivo da movimentação.");
    if (typeof reference !== "string" || reference.length > 120)
      throw validationError("A referência deve ter até 120 caracteres.");

    return this.database.transaction(() => {
      const row = this.database
        .prepare(
          "SELECT payload FROM records WHERE id = ? AND company_id = ? AND collection = 'materials'",
        )
        .get(materialId, companyId);
      if (!row) {
        const error = new Error("Insumo não encontrado.");
        error.status = 404;
        throw error;
      }
      const material = JSON.parse(row.payload);
      const current = Number(material.quantity || 0);
      if (direction === "out") {
        const reserved = this.database
          .prepare(
            `
          SELECT COALESCE(SUM(r.required_quantity-r.consumed_quantity),0) AS quantity
          FROM production_material_reservations r
          JOIN production_orders p ON p.id=r.production_order_id AND p.company_id=r.company_id
          WHERE r.company_id=? AND r.material_id=? AND p.status NOT IN ('completed','cancelled')
        `,
          )
          .get(companyId, materialId).quantity;
        if (quantity > current - Number(reserved))
          throw validationError(
            "A saída excede o saldo disponível sem reserva.",
          );
      }
      const balance =
        direction === "in" ? current + quantity : current - quantity;
      material.quantity = balance;
      this.database
        .prepare(
          "UPDATE records SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND company_id = ? AND collection = 'materials'",
        )
        .run(JSON.stringify(material), materialId, companyId);

      const movement = {
        id: randomUUID(),
        company_id: companyId,
        material_id: materialId,
        user_id: userId,
        direction,
        quantity,
        reason: reason.trim(),
        reference: reference.trim() || null,
      };
      this.database
        .prepare(
          "INSERT INTO inventory_movements (id,company_id,material_id,user_id,direction,quantity,reason,reference) VALUES (@id,@company_id,@material_id,@user_id,@direction,@quantity,@reason,@reference)",
        )
        .run(movement);
      this.database
        .prepare(
          "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
        )
        .run(
          randomUUID(),
          companyId,
          userId,
          `stock.${direction}`,
          "materials",
          materialId,
        );
      return { ...movement, balance };
    })();
  }

  consumeReservation(
    companyId,
    userId,
    productionOrderId,
    materialId,
    quantity,
  ) {
    if (!Number.isFinite(quantity) || quantity <= 0)
      throw validationError(
        "O consumo de material precisa ser maior que zero.",
      );
    return this.database.transaction(() => {
      const reservation = this.database
        .prepare(
          `
        SELECT id,required_quantity,consumed_quantity FROM production_material_reservations
        WHERE company_id=? AND production_order_id=? AND material_id=?
      `,
        )
        .get(companyId, productionOrderId, materialId);
      if (!reservation)
        throw validationError(
          "Não existe reserva deste material para a ordem.",
        );
      const reservedRemainder=Math.max(0,reservation.required_quantity-reservation.consumed_quantity);
      const reservedPortion=Math.min(quantity,reservedRemainder);
      this.database
        .prepare(
          "UPDATE production_material_reservations SET consumed_quantity=consumed_quantity+? WHERE id=? AND company_id=?",
        )
        .run(reservedPortion, reservation.id, companyId);
      return this.move(companyId, userId, materialId, {
        direction: "out",
        quantity,
        reason: `Consumo na ordem ${productionOrderId}`,
        reference: productionOrderId,
      });
    })();
  }
}

function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}
