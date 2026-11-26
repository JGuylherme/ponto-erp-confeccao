import { randomUUID } from "node:crypto";

export class FinanceService {
  constructor(database) {
    this.database = database;
  }

  list(companyId, type, options = {}) {
    if (!["payable", "receivable"].includes(type)) return [];
    const paged=options.page!==undefined||options.pageSize!==undefined;
    const page=Math.max(1,Math.floor(Number(options.page)||1));
    const pageSize=Math.max(1,Math.min(100,Math.floor(Number(options.pageSize)||50)));
    const orderBy={description:"description",dueDate:"due_date",createdAt:"created_at",amount:"amount",balance:"(amount-paid_amount)",id:"id"}[options.sort]??"due_date";
    const direction=String(options.direction).toLowerCase()==="desc"?"DESC":"ASC";
    const hasExtraColumns = Boolean(
      this.database
        .prepare("PRAGMA table_info('financial_entries')")
        .all()
        .some((col) => col.name === "category"),
    );
    const rows = this.database
      .prepare(
        `
      SELECT id, entry_type AS type, description, related_type AS relatedType,
        ${hasExtraColumns ? "category, notes," : "NULL AS category, NULL AS notes,"}
        amount, paid_amount AS paidAmount,
        amount - paid_amount AS balance, due_date AS dueDate, created_at AS createdAt
      FROM financial_entries WHERE company_id = ? AND entry_type = ? ORDER BY ${orderBy} ${direction},created_at DESC ${paged?"LIMIT ? OFFSET ?":""}
    `,
      )
      .all(...(paged?[companyId,type,pageSize,(page-1)*pageSize]:[companyId,type]));
    const today = new Date().toISOString().slice(0, 10);
    const items=rows.map((row) => ({
      ...row,
      status:
        row.balance <= 0
          ? "Pago"
          : row.dueDate && row.dueDate < today
            ? "Atrasado"
            : row.paidAmount > 0
              ? "Parcial"
              : "Em aberto",
    }));
    if(!paged)return items;
    const summary=this.database.prepare("SELECT COUNT(*) AS total,COUNT(*) FILTER (WHERE amount>paid_amount) AS openCount,COALESCE(SUM(amount-paid_amount),0) AS outstanding,COALESCE(SUM(CASE WHEN due_date<date('now') AND amount>paid_amount THEN amount-paid_amount ELSE 0 END),0) AS overdue,COALESCE(SUM(paid_amount),0) AS paid FROM financial_entries WHERE company_id=? AND entry_type=?").get(companyId,type);
    return{items,page,pageSize,total:summary.total,summary:{openCount:summary.openCount,outstanding:roundCurrency(summary.outstanding),overdue:roundCurrency(summary.overdue),paid:roundCurrency(summary.paid)}};
  }

  payments(companyId, entryId) {
    return this.database
      .prepare(
        `
      SELECT p.id, p.amount, p.paid_at AS paidAt, p.method, u.name AS userName
      FROM financial_payments p
      LEFT JOIN users u ON u.id = p.created_by AND u.company_id = p.company_id
      WHERE p.company_id = ? AND p.entry_id = ? ORDER BY p.paid_at DESC, p.created_at DESC
    `,
      )
      .all(companyId, entryId);
  }

  pay(companyId, userId, entryId, { amount, paidAt, method }) {
    if (!Number.isFinite(amount) || amount <= 0 || !hasTwoDecimals(amount))
      throw validationError("Informe um valor maior que zero.");
    if (
      typeof method !== "string" ||
      !method.trim() ||
      method.trim().length > 60
    )
      throw validationError("Informe a forma de pagamento.");
    if (typeof paidAt !== "string" || !isValidDate(paidAt))
      throw validationError("Informe uma data válida.");

    return this.database.transaction(() => {
      const entry = this.database
        .prepare(
          "SELECT amount,paid_amount FROM financial_entries WHERE id = ? AND company_id = ?",
        )
        .get(entryId, companyId);
      if (!entry) {
        const error = new Error("Lançamento financeiro não encontrado.");
        error.status = 404;
        throw error;
      }
      const balance = roundCurrency(
        Number(entry.amount) - Number(entry.paid_amount),
      );
      if (amount > balance)
        throw validationError("O pagamento excede o saldo pendente.");
      const paymentId = randomUUID();
      this.database
        .prepare(
          "INSERT INTO financial_payments (id,company_id,entry_id,amount,paid_at,method,created_by) VALUES (?,?,?,?,?,?,?)",
        )
        .run(
          paymentId,
          companyId,
          entryId,
          roundCurrency(amount),
          paidAt,
          method.trim(),
          userId,
        );
      this.database
        .prepare(
          "UPDATE financial_entries SET paid_amount = paid_amount + ? WHERE id = ? AND company_id = ?",
        )
        .run(roundCurrency(amount), entryId, companyId);
      this.database
        .prepare(
          "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
        )
        .run(
          randomUUID(),
          companyId,
          userId,
          "payment.recorded",
          "financial_entry",
          entryId,
        );
      return {
        id: paymentId,
        amount: roundCurrency(amount),
        paidAt,
        method: method.trim(),
        balance: roundCurrency(balance - amount),
      };
    })();
  }

  create(companyId, userId, input) {
    const type = input?.type;
    const description = typeof input?.description === "string" ? input.description.trim() : "";
    const category = typeof input?.category === "string" ? input.category.trim().slice(0, 60) || null : null;
    const notes = typeof input?.notes === "string" ? input.notes.trim().slice(0, 1000) || null : null;
    const amount = Number(input?.amount);
    const dueDate = input?.dueDate;
    if (!["payable", "receivable"].includes(type))
      throw validationError("Selecione contas a pagar ou a receber.");
    if (!description || description.length > 160)
      throw validationError("Informe uma descrição com até 160 caracteres.");
    if (!Number.isFinite(amount) || amount <= 0 || !hasTwoDecimals(amount))
      throw validationError("Informe um valor maior que zero com até duas casas decimais.");
    if (typeof dueDate !== "string" || !isValidDate(dueDate))
      throw validationError("Informe uma data de vencimento válida.");
    const id = randomUUID();
    const hasExtraColumns = Boolean(
      this.database
        .prepare("PRAGMA table_info('financial_entries')")
        .all()
        .some((col) => col.name === "category"),
    );
    this.database.transaction(() => {
      if (hasExtraColumns) {
        this.database
          .prepare(
            "INSERT INTO financial_entries (id,company_id,entry_type,description,related_type,related_id,amount,due_date,created_by,category,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
          )
          .run(id, companyId, type, description, "manual", id, roundCurrency(amount), dueDate, userId, category, notes);
      } else {
        this.database
          .prepare(
            "INSERT INTO financial_entries (id,company_id,entry_type,description,related_type,related_id,amount,due_date,created_by) VALUES (?,?,?,?,?,?,?,?,?)",
          )
          .run(id, companyId, type, description, "manual", id, roundCurrency(amount), dueDate, userId);
      }
      this.database
        .prepare(
          "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
        )
        .run(randomUUID(), companyId, userId, "entry.created", "financial_entry", id);
    })();
    return { id, type, description, category, notes, amount: roundCurrency(amount), paidAmount: 0, balance: roundCurrency(amount), dueDate, relatedType: "manual" };
  }

  update(companyId, userId, entryId, input) {
    const description = typeof input?.description === "string" ? input.description.trim() : "";
    const category = typeof input?.category === "string" ? input.category.trim().slice(0, 60) || null : null;
    const notes = typeof input?.notes === "string" ? input.notes.trim().slice(0, 1000) || null : null;
    const dueDate = input?.dueDate;
    if (!description || description.length > 160)
      throw validationError("Informe uma descrição com até 160 caracteres.");
    if (typeof dueDate !== "string" || !isValidDate(dueDate))
      throw validationError("Informe uma data de vencimento válida.");
    return this.database.transaction(() => {
      const current = this.database
        .prepare("SELECT id, related_type AS relatedType, amount, paid_amount AS paidAmount FROM financial_entries WHERE id = ? AND company_id = ?")
        .get(entryId, companyId);
      if (!current) {
        const error = new Error("Lançamento financeiro não encontrado.");
        error.status = 404;
        throw error;
      }
      let nextAmount = current.amount;
      if (input?.amount !== undefined && current.relatedType === "manual") {
        const parsed = Number(input.amount);
        if (!Number.isFinite(parsed) || parsed <= 0 || !hasTwoDecimals(parsed))
          throw validationError("Informe um valor válido.");
        if (parsed < current.paidAmount)
          throw validationError("O valor não pode ser menor que o total já pago.");
        nextAmount = roundCurrency(parsed);
      }
      const hasExtraColumns = Boolean(
        this.database
          .prepare("PRAGMA table_info('financial_entries')")
          .all()
          .some((col) => col.name === "category"),
      );
      if (hasExtraColumns) {
        this.database
          .prepare("UPDATE financial_entries SET description=?, due_date=?, amount=?, category=?, notes=? WHERE id=? AND company_id=?")
          .run(description, dueDate, nextAmount, category, notes, entryId, companyId);
      } else {
        this.database
          .prepare("UPDATE financial_entries SET description=?, due_date=?, amount=? WHERE id=? AND company_id=?")
          .run(description, dueDate, nextAmount, entryId, companyId);
      }
      this.database
        .prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)")
        .run(randomUUID(), companyId, userId, "entry.updated", "financial_entry", entryId);
      return { id: entryId, description, dueDate, amount: nextAmount, category, notes };
    })();
  }

  remove(companyId, userId, entryId) {
    return this.database.transaction(() => {
      const current = this.database
        .prepare("SELECT id, related_type AS relatedType, paid_amount AS paidAmount FROM financial_entries WHERE id = ? AND company_id = ?")
        .get(entryId, companyId);
      if (!current) return false;
      if (current.relatedType !== "manual") {
        const error = new Error("Somente lançamentos manuais podem ser excluídos diretamente.");
        error.status = 409;
        throw error;
      }
      if (current.paidAmount > 0) {
        const error = new Error("Não é possível excluir um lançamento que já possui pagamentos.");
        error.status = 409;
        throw error;
      }
      this.database.prepare("DELETE FROM financial_entries WHERE id = ? AND company_id = ?").run(entryId, companyId);
      this.database
        .prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)")
        .run(randomUUID(), companyId, userId, "entry.deleted", "financial_entry", entryId);
      return true;
    })();
  }

  projectedCashflow(companyId) {
    const rows = this.database
      .prepare(
        `
        SELECT strftime('%Y-%m', COALESCE(due_date, date('now'))) AS period,
          COALESCE(SUM(CASE WHEN entry_type = 'receivable' THEN amount - paid_amount ELSE 0 END), 0) AS receivable,
          COALESCE(SUM(CASE WHEN entry_type = 'payable' THEN amount - paid_amount ELSE 0 END), 0) AS payable
        FROM financial_entries
        WHERE company_id = ? AND amount > paid_amount
        GROUP BY period
        ORDER BY period ASC
      `,
      )
      .all(companyId);
    let cumulative = 0;
    return rows.map((row) => {
      const receivable = roundCurrency(row.receivable);
      const payable = roundCurrency(row.payable);
      const net = roundCurrency(receivable - payable);
      cumulative = roundCurrency(cumulative + net);
      return { period: row.period, receivable, payable, net, cumulative };
    });
  }
}

const isValidDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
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
