import { randomUUID } from "node:crypto";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOCUMENT = /^(\d{11}|\d{14})$/;

export class CustomerService {
  constructor(database) {
    this.database = database;
  }

  list(companyId, { query = "", active, page, pageSize, sort, direction } = {}) {
    const filters = ["company_id = @companyId"];
    const params = { companyId };
    const search = typeof query === "string" ? query.trim() : "";
    if (search) {
      filters.push(
        "(name LIKE @query OR document LIKE @query OR email LIKE @query OR phone LIKE @query)",
      );
      params.query = `%${search}%`;
    }
    if (active === "true" || active === "false") {
      filters.push("active = @active");
      params.active = active === "true" ? 1 : 0;
    }
    const paged=page!==undefined||pageSize!==undefined;
    const orderColumns={name:"name",document:"document",city:"city",createdAt:"created_at"};
    const orderBy=orderColumns[sort]??"name";
    const order=String(direction).toLowerCase()==="desc"?"DESC":"ASC";
    const total=paged?this.database.prepare(`SELECT COUNT(*) AS total FROM customers WHERE ${filters.join(" AND ")}`).get(params).total:null;
    const size=Math.max(1,Math.min(100,Math.floor(Number(pageSize)||50)));
    const current=Math.max(1,Math.floor(Number(page)||1));
    const rows=this.database
      .prepare(
        `
      SELECT id,name,document,phone,email,address,city,state,observations,active,
        created_at AS createdAt,updated_at AS updatedAt
      FROM customers WHERE ${filters.join(" AND ")} ORDER BY ${orderBy} COLLATE NOCASE ${order}${paged?" LIMIT @limit OFFSET @offset":""}
    `,
      )
      .all(paged?{...params,limit:size,offset:(current-1)*size}:params)
      .map((row) => ({ ...row, status: row.active ? "Ativo" : "Inativo" }));
    return paged?{items:rows,page:current,pageSize:size,total}:rows;
  }

  create(companyId, userId, input) {
    const customer = normalize(input);
    validate(customer);
    const id = randomUUID();
    try {
      this.database.transaction(() => {
        this.database
          .prepare(
            `
          INSERT INTO customers (id,company_id,name,document,phone,email,address,city,state,observations,created_by)
          VALUES (@id,@companyId,@name,@document,@phone,@email,@address,@city,@state,@observations,@userId)
        `,
          )
          .run({ id, companyId, userId, ...customer });
        audit(this.database, companyId, userId, "created", id);
      })();
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        throw conflict("Já existe um cliente com esse CPF ou CNPJ.");
      throw error;
    }
    return this.get(companyId, id);
  }

  update(companyId, userId, id, input) {
    const customer = normalize(input);
    validate(customer);
    try {
      const result = this.database.transaction(() => {
        const updated = this.database
          .prepare(
            `
          UPDATE customers SET name=@name,document=@document,phone=@phone,email=@email,
            address=@address,city=@city,state=@state,observations=@observations,
            active=@active,updated_at=CURRENT_TIMESTAMP WHERE id=@id AND company_id=@companyId
        `,
          )
          .run({ id, companyId, ...customer });
        if (updated.changes)
          audit(this.database, companyId, userId, "updated", id);
        return updated;
      })();
      if (!result.changes) return null;
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        throw conflict("Já existe um cliente com esse CPF ou CNPJ.");
      throw error;
    }
    return this.get(companyId, id);
  }

  deactivate(companyId, userId, id) {
    const result = this.database.transaction(() => {
      const updated = this.database
        .prepare(
          "UPDATE customers SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=? AND active=1",
        )
        .run(id, companyId);
      if (updated.changes)
        audit(this.database, companyId, userId, "deactivated", id);
      return updated;
    })();
    return result.changes > 0;
  }

  get(companyId, id) {
    const customer = this.database
      .prepare(
        `
      SELECT id,name,document,phone,email,address,city,state,observations,active,
        created_at AS createdAt,updated_at AS updatedAt
      FROM customers WHERE company_id=? AND id=?
    `,
      )
      .get(companyId, id);
    return customer
      ? { ...customer, status: customer.active ? "Ativo" : "Inativo" }
      : null;
  }

  history(companyId,id){
    const customer=this.get(companyId,id);if(!customer)return null;
    const summary=this.database.prepare(`
      SELECT COUNT(DISTINCT o.id) AS orderCount,COALESCE(SUM(o.amount),0) AS orderedValue,
        COALESCE(SUM(o.paid_amount),0) AS paidValue,
        COALESCE(SUM(o.amount-o.paid_amount),0) AS pendingValue
      FROM (
        SELECT so.id,f.amount,f.paid_amount FROM sales_orders so
        LEFT JOIN financial_entries f ON f.company_id=so.company_id AND f.entry_type='receivable'
          AND f.related_type='sales_order' AND f.related_id=so.id
        WHERE so.company_id=? AND so.customer_id=? AND so.status NOT IN ('cancelled','draft')
      ) o
    `).get(companyId,id);
    const orders=this.database.prepare(`
      SELECT so.id,so.status,so.order_date AS orderDate,so.due_date AS dueDate,
        COALESCE(SUM(l.quantity),0) AS quantity,COALESCE(SUM(l.quantity*l.unit_price),0) AS total,
        COALESCE(f.amount-f.paid_amount,0) AS pending
      FROM sales_orders so LEFT JOIN sales_order_lines l ON l.sales_order_id=so.id AND l.company_id=so.company_id
      LEFT JOIN financial_entries f ON f.company_id=so.company_id AND f.entry_type='receivable'
        AND f.related_type='sales_order' AND f.related_id=so.id
      WHERE so.company_id=? AND so.customer_id=? AND so.status NOT IN ('cancelled','draft')
      GROUP BY so.id ORDER BY so.order_date DESC,so.created_at DESC
    `).all(companyId,id);
    const products=this.database.prepare(`
      SELECT json_extract(p.payload,'$.name') AS product,SUM(l.quantity) AS quantity,
        SUM(l.quantity*l.unit_price) AS total
      FROM sales_order_lines l JOIN sales_orders so ON so.id=l.sales_order_id AND so.company_id=l.company_id
      JOIN product_variants v ON v.id=l.variant_id AND v.company_id=l.company_id
      JOIN records p ON p.id=v.product_id AND p.company_id=v.company_id
      WHERE l.company_id=? AND so.customer_id=? AND so.status NOT IN ('cancelled','draft')
      GROUP BY v.product_id ORDER BY total DESC
    `).all(companyId,id).map(item=>({...item,total:roundMoney(item.total)}));
    return {customer,summary:{...summary,orderedValue:roundMoney(summary.orderedValue),paidValue:roundMoney(summary.paidValue),pendingValue:roundMoney(summary.pendingValue)},orders,products};
  }
}

function normalize(input) {
  const value =
    input && typeof input === "object" && !Array.isArray(input) ? input : {};
  return {
    name: text(value.name),
    document: digits(value.document) || null,
    phone: text(value.phone) || null,
    email: text(value.email).toLowerCase() || null,
    address: text(value.address) || null,
    city: text(value.city) || null,
    state: text(value.state).toUpperCase() || null,
    observations: text(value.observations) || null,
    active: value.active === false || value.status === "Inativo" ? 0 : 1,
  };
}

function validate(customer) {
  if (!customer.name || customer.name.length > 120)
    throw validationError("Informe o nome do cliente (até 120 caracteres).");
  if (customer.document && !isValidDocument(customer.document))
    throw validationError("Informe um CPF ou CNPJ válido.");
  if (
    customer.email &&
    (customer.email.length > 254 || !EMAIL.test(customer.email))
  )
    throw validationError("Informe um e-mail válido.");
  if (customer.phone && customer.phone.length > 30)
    throw validationError("O telefone deve ter até 30 caracteres.");
  if (customer.state && !/^[A-Z]{2}$/.test(customer.state))
    throw validationError("Informe a sigla do estado com duas letras.");
  for (const [field, value] of Object.entries(customer)) {
    if (
      typeof value === "string" &&
      value.length > (field === "observations" ? 2000 : 180)
    )
      throw validationError(`O campo ${field} excede o limite permitido.`);
  }
}

const text = (value) => (typeof value === "string" ? value.trim() : "");
const digits = (value) => text(value).replace(/\D/g, "");
export function isValidDocument(document) {
  if (!DOCUMENT.test(document) || /^([0-9])\1+$/.test(document)) return false;
  if (document.length === 11) {
    const digits = [...document].map(Number);
    const first = cpfDigit(digits.slice(0, 9), 10);
    const second = cpfDigit([...digits.slice(0, 9), first], 11);
    return digits[9] === first && digits[10] === second;
  }
  const digits = [...document].map(Number);
  const first = cnpjDigit(
    digits.slice(0, 12),
    [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  );
  const second = cnpjDigit(
    [...digits.slice(0, 12), first],
    [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  );
  return digits[12] === first && digits[13] === second;
}

function cpfDigit(digits, weight) {
  const sum = digits.reduce((total, digit) => total + digit * weight--, 0);
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}

function cnpjDigit(digits, weights) {
  const remainder =
    digits.reduce((sum, digit, index) => sum + digit * weights[index], 0) % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}
function audit(database, companyId, userId, action, id) {
  database
    .prepare(
      "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
    )
    .run(randomUUID(), companyId, userId, action, "customer", id);
}
const roundMoney=(value)=>Math.round((Number(value)+Number.EPSILON)*100)/100;
function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}
function conflict(message) {
  const error = new Error(message);
  error.status = 409;
  return error;
}
