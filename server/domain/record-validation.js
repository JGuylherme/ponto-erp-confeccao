const REQUIRED_FIELDS = {
  products: ["code", "name", "category", "sizes", "colors", "price"],
  materials: ["name", "supplier", "unit", "category", "minimum"],
  production: ["product", "quantity", "stage", "due", "assigned", "priority"],
  suppliers: ["name", "type", "contact", "city"],
  orders: ["client", "items", "total", "cost", "date", "status", "seller"],
};

const NON_NEGATIVE_FIELDS = [
  "price",
  "unitCost",
  "quantity",
  "minimum",
  "items",
  "total",
  "cost",
];
const POSITIVE_INTEGER_FIELDS = {
  production: ["quantity"],
  orders: ["items"],
};
const PRODUCTION_STAGES = [
  "Corte",
  "Costura",
  "Acabamento",
  "Revisão",
  "Pronto",
];
const ORDER_STATUSES = [
  "Aguardando produção",
  "Em produção",
  "Pronto para envio",
  "Entregue",
];

export function validateRecord(collection, record) {
  const missing = REQUIRED_FIELDS[collection].find((field) => {
    const value = record[field];
    return value === undefined || value === null || value === "";
  });
  if (missing) return `Preencha o campo ${missing}.`;

  for (const field of NON_NEGATIVE_FIELDS) {
    if (
      field in record &&
      (!Number.isFinite(record[field]) || record[field] < 0)
    ) {
      return `O campo ${field} precisa ser um número igual ou maior que zero.`;
    }
  }

  for (const field of POSITIVE_INTEGER_FIELDS[collection] ?? []) {
    if (
      field in record &&
      (!Number.isInteger(record[field]) || record[field] < 1)
    ) {
      return `O campo ${field} precisa ser um número inteiro maior que zero.`;
    }
  }

  if (
    collection === "production" &&
    !PRODUCTION_STAGES.includes(record.stage)
  ) {
    return "Selecione uma etapa de produção válida.";
  }
  if (collection === "orders" && !ORDER_STATUSES.includes(record.status)) {
    return "Selecione uma situação de pedido válida.";
  }

  for (const [field, value] of Object.entries(record)) {
    if (typeof value === "string" && value.trim().length > 180) {
      return `O campo ${field} excede o limite de 180 caracteres.`;
    }
    if (typeof value === "string") record[field] = value.trim();
  }

  return null;
}
