import { randomUUID } from "node:crypto";
import { validateRecord } from "../domain/record-validation.js";

export const COLLECTIONS = new Set([
  "products",
  "materials",
  "suppliers",
]);

export class RecordService {
  constructor(repository) {
    this.repository = repository;
  }

  list(companyId, collection, options) {
    this.#assertCollection(collection);
    return this.repository.list(companyId, collection, options);
  }

  create(companyId, collection, input, actorId) {
    this.#assertCollection(collection);
    const payload = cleanRecord(input);
    if (!payload) throw new Error("Envie um registro válido.");
    if (collection === "materials") payload.quantity = 0;
    const validationError = validateRecord(collection, payload);
    if (validationError) throw new Error(validationError);
    if (collection === "production" && !payload.id)
      payload.id = `OP-${randomUUID().slice(0, 8).toUpperCase()}`;
    return this.repository.create(companyId, collection, payload, actorId);
  }

  update(companyId, collection, id, input, actorId) {
    this.#assertCollection(collection);
    const payload = cleanRecord(input);
    if (!payload) throw new Error("Envie um registro válido.");
    if (collection === "materials" && Object.hasOwn(payload, "quantity"))
      throw new Error(
        "O saldo do insumo deve ser alterado por uma movimentação de estoque.",
      );
    const validationError = validateRecord(collection, payload);
    if (validationError) throw new Error(validationError);
    return this.repository.update(companyId, collection, id, payload, actorId);
  }

  remove(companyId, collection, id, actorId) {
    this.#assertCollection(collection);
    if (
      collection === "materials" &&
      this.repository.hasMovements(companyId, id)
    ) {
      const error = new Error(
        "Este insumo tem movimentações registradas e não pode ser excluído.",
      );
      error.status = 409;
      throw error;
    }
    if (
      collection === "products" &&
      this.repository.hasProductDetails(companyId, id)
    ) {
      const error = new Error(
        "Este produto tem variações ou fichas técnicas vinculadas e não pode ser excluído.",
      );
      error.status = 409;
      throw error;
    }
    if (
      collection === "suppliers" &&
      this.repository.hasSupplierReferences(companyId, id)
    ) {
      const error = new Error(
        "Este fornecedor possui compras, facções ou avaliações vinculadas e não pode ser excluído.",
      );
      error.status = 409;
      throw error;
    }
    return this.repository.remove(companyId, collection, id, actorId);
  }

  #assertCollection(collection) {
    if (!COLLECTIONS.has(collection)) {
      const error = new Error("Área não encontrada.");
      error.status = 404;
      throw error;
    }
  }
}

function cleanRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (
      !/^[a-zA-Z][a-zA-Z0-9_]{0,48}$/.test(key) ||
      ["id", "password", "password_hash", "company_id"].includes(key)
    )
      return null;
    if (["string", "number", "boolean"].includes(typeof item) || item === null)
      result[key] = item;
    else return null;
  }
  return Object.keys(result).length ? result : null;
}
