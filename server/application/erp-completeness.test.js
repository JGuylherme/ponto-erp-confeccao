import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { AuthService } from "./auth-service.js";
import { FinanceService } from "./finance-service.js";
import { InventoryService } from "./inventory-service.js";
import { PurchaseService } from "./purchase-service.js";
import { ProductSpecificationService } from "./product-specification-service.js";
import { ProductionOrderService } from "./production-order-service.js";
import { SalesOrderService } from "./sales-order-service.js";
import { CustomerService } from "./customer-service.js";
import { FacadeService } from "./facade-service.js";
import { RecordService } from "./record-service.js";
import { SqliteRepository } from "../infrastructure/sqlite-repository.js";
import { hasAccess } from "../domain/access.js";

function setupDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL, company_id TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE records (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, collection TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), user_id TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  for (const file of [
    "003_inventory_movements.sql",
    "004_purchases_and_finance.sql",
    "005_customers.sql",
    "006_product_variants_recipes.sql",
    "007_production_orders.sql",
    "008_sales_orders.sql",
    "009_facade_batches.sql",
    "010_facade_tenant_key.sql",
    "011_cost_snapshots.sql",
    "012_cost_completeness.sql",
    "013_purchase_receipt_dates.sql",
    "014_sales_production_link.sql",
    "015_recipe_labor_cost.sql",
    "016_sales_cost_breakdown.sql",
    "017_sales_production_costs.sql",
    "018_saas_operations.sql",
    "019_subscription_payment_recovery.sql",
    "020_support_retention.sql",
    "021_erp_completeness.sql",
    "022_security_and_completeness.sql",
  ]) {
    db.exec(readFileSync(new URL(`../infrastructure/migrations/${file}`, import.meta.url), "utf8"));
  }
  db.prepare("INSERT INTO companies (id, name) VALUES ('c1', 'Confecção Teste')").run();
  db.prepare("INSERT INTO users (id, name, email, password_hash, role, company_id) VALUES ('u1', 'Ana', 'ana@teste.com', 'salt:hash', 'owner', 'c1')").run();
  return db;
}

test("weighted average cost on OP completion does not double count approvedQuantity", (t) => {
  const db = setupDb();
  t.after(() => db.close());
  const inventory = new InventoryService(db);
  const specs = new ProductSpecificationService(db);
  const poService = new ProductionOrderService(db, inventory);
  const records = new RecordService(new SqliteRepository(db));

  const mat = records.create("c1", "materials", { name: "Malha", supplier: "F1", unit: "m", category: "Tecido", minimum: 1, unitCost: 10 }, "u1");
  inventory.move("c1", "u1", mat.id, { direction: "in", quantity: 100, reason: "Inicial" });
  const prod = records.create("c1", "products", { code: "P1", name: "Camiseta", category: "Top", sizes: "P,M", colors: "Branca", price: 50 }, "u1");
  const variant = specs.addVariant("c1", "u1", prod.id, { sku: "P1-B-M", color: "Branca", size: "M" });
  specs.saveRecipe("c1", "u1", prod.id, { laborCostPerPiece: 5, lines: [{ materialId: mat.id, quantityPerPiece: 2 }] });

  // First OP: 10 pieces, material cost 2*10=20/pc, labor=10 total (1/pc) => unit cost = 21
  const op1 = poService.create("c1", "u1", { productId: prod.id, assigned: "Equipe", lines: [{ variantId: variant.id, quantity: 10 }] });
  for (const stage of ["separation", "cutting", "sewing", "finishing", "quality"]) poService.advance("c1", "u1", op1.id, stage);
  poService.complete("c1", "u1", op1.id, { lines: [{ variantId: variant.id, approvedQuantity: 10, rejectedQuantity: 0 }], laborCost: 10, otherCost: 0 });

  const v1 = db.prepare("SELECT stock_on_hand, average_unit_cost FROM product_variants WHERE id=?").get(variant.id);
  assert.equal(v1.stock_on_hand, 10);
  assert.equal(v1.average_unit_cost, 21);

  // Second OP: 10 pieces, laborCost 30 (3/pc) => unit cost = 23. Weighted avg of 10@21 + 10@23 = 22
  const op2 = poService.create("c1", "u1", { productId: prod.id, assigned: "Equipe", lines: [{ variantId: variant.id, quantity: 10 }] });
  for (const stage of ["separation", "cutting", "sewing", "finishing", "quality"]) poService.advance("c1", "u1", op2.id, stage);
  poService.complete("c1", "u1", op2.id, { lines: [{ variantId: variant.id, approvedQuantity: 10, rejectedQuantity: 0 }], laborCost: 30, otherCost: 0 });

  const v2 = db.prepare("SELECT stock_on_hand, average_unit_cost FROM product_variants WHERE id=?").get(variant.id);
  assert.equal(v2.stock_on_hand, 20);
  assert.equal(v2.average_unit_cost, 22);
});

test("sales order custom price, edit, return, and auto-OP planned cost snapshot", (t) => {
  const db = setupDb();
  t.after(() => db.close());
  const inventory = new InventoryService(db);
  const specs = new ProductSpecificationService(db);
  const customers = new CustomerService(db);
  const sales = new SalesOrderService(db);
  const records = new RecordService(new SqliteRepository(db));

  const mat = records.create("c1", "materials", { name: "Algodão", supplier: "F1", unit: "m", category: "Tecido", minimum: 1, unitCost: 15 }, "u1");
  const prod = records.create("c1", "products", { code: "C1", name: "Calça", category: "Bottom", sizes: "M", colors: "Preta", price: 100 }, "u1");
  const variant = specs.addVariant("c1", "u1", prod.id, { sku: "C1-P-M", color: "Preta", size: "M" });
  specs.saveRecipe("c1", "u1", prod.id, { laborCostPerPiece: 12, lines: [{ materialId: mat.id, quantityPerPiece: 2 }] });
  specs.adjustStock("c1", "u1", prod.id, variant.id, { direction: "in", quantity: 3, reason: "Saldo inicial" });

  const customer = customers.create("c1", "u1", { name: "Loja Centro" });
  const draft = sales.create("c1", "u1", { customerId: customer.id, orderDate: "2026-11-26", dueDate: "2026-12-26", lines: [{ variantId: variant.id, quantity: 4 }] });
  assert.equal(draft.total, 400);

  const edited = sales.update("c1", "u1", draft.id, { customerId: customer.id, orderDate: "2026-11-26", dueDate: "2026-12-26", discountAmount: 50, lines: [{ variantId: variant.id, quantity: 5 }] });
  assert.equal(edited.total, 450);

  sales.confirm("c1", "u1", draft.id);
  const op = db.prepare("SELECT planned_material_cost, planned_labor_cost, planned_cost_snapshot_at FROM production_orders WHERE sales_order_id=?").get(draft.id);
  assert.equal(op.planned_material_cost, 60); // 2 units shortage * 2m * 15
  assert.equal(op.planned_labor_cost, 24); // 2 units shortage * 12
  assert.ok(op.planned_cost_snapshot_at);

  const orderAfterConfirm = sales.get("c1", draft.id);
  sales.deliver("c1", "u1", draft.id, { lines: [{ lineId: orderAfterConfirm.lines[0].id, quantity: 3 }] });
  assert.equal(specs.variants("c1", prod.id)[0].stockOnHand, 0);

  sales.returnItems("c1", "u1", draft.id, { lines: [{ lineId: orderAfterConfirm.lines[0].id, quantity: 1 }], reason: "Tamanho errado" });
  assert.equal(specs.variants("c1", prod.id)[0].stockOnHand, 1);
  assert.ok(specs.variantMovements("c1", prod.id, variant.id).length >= 3);
});

test("manual finance entries, projected cashflow, purchase edit/cancel, supplier delete guard, password change, and plan access", (t) => {
  const db = setupDb();
  t.after(() => db.close());
  const auth = new AuthService(db);
  const finance = new FinanceService(db);
  const inventory = new InventoryService(db);
  const purchases = new PurchaseService(db, inventory);
  const records = new RecordService(new SqliteRepository(db));

  // Password change
  auth.registerCompany({ companyName: "Nova", name: "Maria", email: "maria@nova.com", password: "senha-inicial-123" });
  const login1 = auth.login("maria@nova.com", "senha-inicial-123");
  assert.ok(login1);
  auth.changePassword(login1.user.id, login1.user.companyId, "senha-inicial-123", "nova-senha-segura-456");
  assert.equal(auth.login("maria@nova.com", "senha-inicial-123"), null);
  assert.ok(auth.login("maria@nova.com", "nova-senha-segura-456"));

  // Plan access
  assert.equal(hasAccess("owner", "finance", "essential"), false);
  assert.equal(hasAccess("owner", "finance", "professional"), true);
  assert.equal(hasAccess("owner", "users", "professional"), false);
  assert.equal(hasAccess("owner", "users", "enterprise"), true);

  // Manual finance & projected cashflow
  const rent = finance.create("c1", "u1", { type: "payable", description: "Aluguel galpão", category: "Aluguel", amount: 2500, dueDate: "2026-12-10" });
  finance.create("c1", "u1", { type: "receivable", description: "Venda balcão", category: "Vendas", amount: 4000, dueDate: "2026-12-15" });
  const cashflow = finance.projectedCashflow("c1");
  assert.equal(cashflow.length, 1);
  assert.equal(cashflow[0].net, 1500);
  finance.update("c1", "u1", rent.id, { description: "Aluguel galpão ajustado", dueDate: "2026-12-12", amount: 2600 });
  assert.equal(finance.remove("c1", "u1", rent.id), true);

  // Purchase edit/cancel and supplier delete guard
  const sup = records.create("c1", "suppliers", { name: "Tecidos Sul", type: "Fornecedor", contact: "119999999", city: "SP" }, "u1");
  const mat = records.create("c1", "materials", { name: "Zíper", supplier: "Tecidos Sul", unit: "un", category: "Aviamento", minimum: 10 }, "u1");
  const p = purchases.create("c1", "u1", { supplierId: sup.id, lines: [{ materialId: mat.id, quantity: 50, unitCost: 2 }] });
  const pUpdated = purchases.update("c1", "u1", p.id, { supplierId: sup.id, lines: [{ materialId: mat.id, quantity: 100, unitCost: 2.5 }] });
  assert.equal(pUpdated.total, 250);
  purchases.approve("c1", "u1", p.id);
  assert.throws(() => records.remove("c1", "suppliers", sup.id, "u1"), /não pode ser excluído/);
  assert.equal(purchases.cancel("c1", "u1", p.id), true);
  assert.equal(records.remove("c1", "suppliers", sup.id, "u1"), true);
});

test("password reset, session revocation, OP edit, facade edit/cancel, stockSummary, and aligned access", (t) => {
  const db = setupDb();
  t.after(() => db.close());
  const auth = new AuthService(db);
  const inventory = new InventoryService(db);
  const specs = new ProductSpecificationService(db);
  const production = new ProductionOrderService(db, inventory);
  const facades = new FacadeService(db);
  const records = new RecordService(new SqliteRepository(db));

  // Password reset & session revocation
  auth.registerCompany({ companyName: "Segurança Confecção", name: "Clara", email: "clara@seg.com", password: "senha-segura-123" });
  const oldSession = auth.login("clara@seg.com", "senha-segura-123");
  assert.ok(auth.session(oldSession.token));
  const resetReq = auth.requestPasswordReset("clara@seg.com");
  assert.ok(resetReq?.token);
  auth.resetPassword(resetReq.token, "nova-senha-segura-789");
  assert.equal(auth.session(oldSession.token), null);
  assert.throws(() => auth.resetPassword(resetReq.token, "outra-senha-123456"), /inválido ou expirado/);
  const s2 = auth.login("clara@seg.com", "nova-senha-segura-789");
  assert.ok(s2);
  const s3 = auth.changePassword(s2.user.id, s2.user.companyId, "nova-senha-segura-789", "terceira-senha-999");
  assert.equal(auth.session(s2.token), null);
  assert.ok(auth.session(s3.token));

  // Access alignment
  assert.equal(hasAccess("manager", "audit", "professional"), true);
  assert.equal(hasAccess("manager", "audit", "essential"), false);
  assert.equal(hasAccess("production", "support", "essential"), true);
  assert.equal(hasAccess("sales", "audit", "enterprise"), false);

  // OP edit, Facade edit/cancel, and stockSummary
  const mat = records.create("c1", "materials", { name: "Malha", supplier: "Têxtil", unit: "m", category: "Tecido", minimum: 5, unitCost: 10 }, "u1");
  inventory.move("c1", "u1", mat.id, { direction: "in", quantity: 100, reason: "Inicial" });
  const prod = records.create("c1", "products", { code: "CAM-01", name: "Camiseta", category: "Básicos", sizes: "P, M", colors: "Preto", price: 50 }, "u1");
  const variant = specs.addVariant("c1", "u1", prod.id, { sku: "CAM-P", color: "Preto", size: "P" });
  specs.saveRecipe("c1", "u1", prod.id, { lines: [{ materialId: mat.id, quantityPerPiece: 1 }] });
  const summary = specs.stockSummary("c1");
  assert.equal(summary[prod.id].variantCount, 1);
  assert.equal(summary[prod.id].stockOnHand, 0);

  const op = production.create("c1", "u1", { productId: prod.id, assigned: "Equipe A", priority: "Normal", lines: [{ variantId: variant.id, quantity: 10 }] });
  const opEdited = production.update("c1", "u1", op.id, { priority: "Alta", assigned: "Equipe B", dueDate: "2026-12-20", notes: "Urgente" });
  assert.equal(opEdited.priority, "Alta");
  assert.equal(opEdited.assigned, "Equipe B");
  assert.equal(opEdited.dueDate, "2026-12-20");

  production.advance("c1", "u1", op.id, "separation");
  production.advance("c1", "u1", op.id, "cutting");
  production.advance("c1", "u1", op.id, "sewing");

  const fac = records.create("c1", "suppliers", { name: "Facção Beta", type: "Facção · Costura", contact: "118888", city: "SP" }, "u1");
  const batch = facades.create("c1", "u1", { productionOrderId: op.id, supplierId: fac.id, stage: "sewing", dueDate: "2026-12-18", lines: [{ variantId: variant.id, quantity: 5 }] });
  const batchEdited = facades.update("c1", "u1", batch.id, { dueDate: "2026-12-22", notes: "Prazo estendido" });
  assert.equal(batchEdited.dueDate, "2026-12-22");
  const cancelled = facades.cancel("c1", "u1", batch.id);
  assert.equal(cancelled.cancelled, true);
  assert.equal(facades.get("c1", batch.id), null);
});
