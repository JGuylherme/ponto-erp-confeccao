import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { AuthService } from "../application/auth-service.js";
import {
  CustomerService,
  isValidDocument,
} from "../application/customer-service.js";
import { FinanceService } from "../application/finance-service.js";
import { InventoryService } from "../application/inventory-service.js";
import { PurchaseService } from "../application/purchase-service.js";
import { ProductSpecificationService } from "../application/product-specification-service.js";
import { ProductionOrderService } from "../application/production-order-service.js";
import { SalesOrderService } from "../application/sales-order-service.js";
import { FacadeService } from "../application/facade-service.js";
import { SupplierService } from "../application/supplier-service.js";
import { SalesRepresentativeService } from "../application/sales-representative-service.js";
import { EmployeeService } from "../application/employee-service.js";
import { ProductionWorkflowService } from "../application/production-workflow-service.js";
import { AnalyticsService } from "../application/analytics-service.js";
import { ProductProfitabilityService } from "../application/product-profitability-service.js";
import { SqliteRepository } from "./sqlite-repository.js";

function createDatabase() {
  const database = new Database(":memory:");
  database.exec(`
    CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL, company_id TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE records (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, collection TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), user_id TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  return database;
}

test("company registration creates a separate tenant and owner session", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  const auth = new AuthService(database);

  auth.registerCompany({
    companyName: "Confecção Horizonte",
    name: "Ana Silva",
    email: "ana@horizonte.test",
    password: "senha-segura-123",
  });
  auth.registerCompany({
    companyName: "Ateliê Linha",
    name: "Bia Souza",
    email: "bia@linha.test",
    password: "outra-senha-segura",
  });

  const first = auth.login("ana@horizonte.test", "senha-segura-123");
  const second = auth.login("bia@linha.test", "outra-senha-segura");
  assert.ok(first);
  assert.ok(second);
  assert.notEqual(first.user.companyId, second.user.companyId);
  assert.equal(first.user.companyName, "Confecção Horizonte");
  assert.equal(second.user.companyName, "Ateliê Linha");
});

test("record lists and audit history stay scoped to their company", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("a", "Empresa A");
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("b", "Empresa B");
  const repository = new SqliteRepository(database);

  const recordA = repository.create(
    "a",
    "materials",
    { name: "Renda" },
    "user-a",
  );
  repository.create("b", "materials", { name: "Tecido" }, "user-b");
  repository.update(
    "a",
    "materials",
    recordA.id,
    { name: "Renda fina" },
    "user-a",
  );
  repository.remove("a", "materials", recordA.id, "user-a");

  assert.deepEqual(repository.list("a", "materials"), []);
  assert.deepEqual(
    repository.list("b", "materials").map(({ name }) => name),
    ["Tecido"],
  );
  assert.deepEqual(
    database
      .prepare(
        "SELECT action FROM audit_logs WHERE company_id = 'a' ORDER BY rowid",
      )
      .all()
      .map(({ action }) => action),
    ["created", "updated", "deleted"],
  );
  assert.equal(
    database
      .prepare(
        "SELECT COUNT(*) AS count FROM audit_logs WHERE company_id = 'b'",
      )
      .get().count,
    1,
  );
});

test("inventory movements update the balance atomically and reject invalid stock changes", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE inventory_movements (
      id TEXT PRIMARY KEY, company_id TEXT NOT NULL, material_id TEXT NOT NULL,
      user_id TEXT NOT NULL, direction TEXT NOT NULL, quantity REAL NOT NULL,
      reason TEXT NOT NULL, reference TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  database.exec(
    readFileSync(
      new URL("./migrations/006_product_variants_recipes.sql", import.meta.url),
      "utf8",
    ),
  );
  database.exec(
    readFileSync(
      new URL("./migrations/007_production_orders.sql", import.meta.url),
      "utf8",
    ),
  );
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("a", "Empresa A");
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("b", "Empresa B");
  database
    .prepare(
      "INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES ('u','A','a@test','x','owner','a')",
    )
    .run();
  database
    .prepare(
      "INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)",
    )
    .run(
      "material-a",
      "a",
      "materials",
      JSON.stringify({ id: "material-a", name: "Renda", quantity: 5 }),
    );
  const inventory = new InventoryService(database);

  assert.equal(
    inventory.move("a", "u", "material-a", {
      direction: "in",
      quantity: 2,
      reason: "Recebimento",
    }).balance,
    7,
  );
  assert.equal(
    inventory.move("a", "u", "material-a", {
      direction: "out",
      quantity: 3,
      reason: "Produção",
    }).balance,
    4,
  );
  assert.throws(
    () =>
      inventory.move("a", "u", "material-a", {
        direction: "out",
        quantity: 5,
        reason: "Produção",
      }),
    /excede o saldo disponível/,
  );
  assert.throws(
    () =>
      inventory.move("b", "u", "material-a", {
        direction: "in",
        quantity: 1,
        reason: "Recebimento",
      }),
    /Insumo não encontrado/,
  );
  assert.equal(inventory.listMovements("a", "material-a").length, 2);
  assert.equal(inventory.listMovements("b", "material-a").length, 0);
});

test("purchase approval creates one payable and partial receipts update stock", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  database.exec(
    readFileSync(
      new URL("./migrations/003_inventory_movements.sql", import.meta.url),
      "utf8",
    ),
  );
  database.exec(
    readFileSync(
      new URL("./migrations/004_purchases_and_finance.sql", import.meta.url),
      "utf8",
    ),
  );
  database.exec(readFileSync(new URL("./migrations/013_purchase_receipt_dates.sql",import.meta.url),"utf8"));
  database.exec(
    readFileSync(
      new URL("./migrations/006_product_variants_recipes.sql", import.meta.url),
      "utf8",
    ),
  );
  database.exec(
    readFileSync(
      new URL("./migrations/007_production_orders.sql", import.meta.url),
      "utf8",
    ),
  );
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("a", "Empresa A");
  database
    .prepare(
      "INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES ('u','A','a@test','x','owner','a')",
    )
    .run();
  const seedRecord = database.prepare(
    "INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)",
  );
  seedRecord.run(
    "supplier",
    "a",
    "suppliers",
    JSON.stringify({ id: "supplier", name: "Têxtil Serrana" }),
  );
  seedRecord.run(
    "material",
    "a",
    "materials",
    JSON.stringify({ id: "material", name: "Malha", unit: "m", quantity: 0 }),
  );
  const inventory = new InventoryService(database);
  const purchases = new PurchaseService(database, inventory);
  const finance = new FinanceService(database);

  const purchase = purchases.create("a", "u", {
    supplierId: "supplier",
    dueDate: "2026-12-10",
    lines: [{ materialId: "material", quantity: 10, unitCost: 4.5 }],
  });
  assert.equal(purchase.total, 45);
  assert.deepEqual(purchases.list("a",{page:1,pageSize:1}).summary,{receivedCount:0,pendingValue:45});
  assert.equal(purchases.approve("a", "u", purchase.id).status, "approved");
  assert.equal(finance.list("a", "payable").length, 1);
  assert.equal(finance.list("b", "payable").length, 0);
  assert.equal(finance.list("a","payable",{page:1,pageSize:1}).summary.outstanding,45);

  const firstReceipt = purchases.receive("a", "u", purchase.id, [
    { lineId: purchase.lines[0].id, quantity: 4 },
  ]);
  assert.equal(firstReceipt.status, "partially_received");
  assert.equal(
    JSON.parse(
      database
        .prepare("SELECT payload FROM records WHERE id = 'material'")
        .get().payload,
    ).quantity,
    4,
  );
  const payable = finance.list("a", "payable")[0];
  assert.equal(
    finance.pay("a", "u", payable.id, {
      amount: 20,
      paidAt: "2026-11-17",
      method: "PIX",
    }).balance,
    25,
  );
  assert.equal(finance.payments("a", payable.id).length, 1);
  assert.equal(JSON.parse(database.prepare("SELECT payload FROM records WHERE id='material'").get().payload).unitCost,4.5);

  const completed = purchases.receive("a", "u", purchase.id, [
    { lineId: purchase.lines[0].id, quantity: 6 },
  ]);
  assert.equal(completed.status, "received");
  assert.ok(completed.receivedAt);
  const supplierHistory=new SupplierService(database).history("a","supplier");
  assert.equal(supplierHistory.summary.purchaseCount,1);
  assert.equal(supplierHistory.summary.totalSpent,45);
  assert.equal(supplierHistory.prices[0].averagePrice,4.5);
  assert.equal(new SupplierService(database).history("b","supplier"),null);
  assert.equal(
    JSON.parse(
      database
        .prepare("SELECT payload FROM records WHERE id = 'material'")
        .get().payload,
    ).quantity,
    10,
  );
  assert.throws(
    () => purchases.approve("a", "u", purchase.id),
    /já foi aprovada/,
  );
});

test("customer records are validated, tenant-scoped, and deactivated without deletion", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  database.exec(
    readFileSync(
      new URL("./migrations/005_customers.sql", import.meta.url),
      "utf8",
    ),
  );
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("a", "Empresa A");
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("b", "Empresa B");
  const customers = new CustomerService(database);
  const document = checksumDocument("123456789");

  assert.equal(isValidDocument(document), true);
  assert.equal(isValidDocument("11111111111"), false);
  const customer = customers.create("a", "user-a", {
    name: "Loja Central",
    document,
    city: "Niterói",
    state: "rj",
  });
  assert.equal(customer.state, "RJ");
  assert.equal(customers.list("b").length, 0);
  assert.throws(
    () => customers.create("a", "user-a", { name: "Outro nome", document }),
    /Já existe um cliente/,
  );
  assert.equal(customers.deactivate("a", "user-a", customer.id), true);
  assert.equal(customers.get("a", customer.id).status, "Inativo");
  assert.equal(customers.list("a", { active: "true" }).length, 0);
  assert.equal(customers.list("a", { active: "false" }).length, 1);
  assert.equal(customers.list("a",{page:1,pageSize:1,query:"Loja"}).total,1);
});

test("product variants and recipe revisions are tenant-scoped and preserve history", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  database.exec(
    readFileSync(
      new URL("./migrations/006_product_variants_recipes.sql", import.meta.url),
      "utf8",
    ),
  );
  database.exec(readFileSync(new URL("./migrations/015_recipe_labor_cost.sql", import.meta.url), "utf8"));
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("a", "Empresa A");
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("b", "Empresa B");
  const seedRecord = database.prepare(
    "INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)",
  );
  seedRecord.run(
    "product",
    "a",
    "products",
    JSON.stringify({ id: "product", name: "Camiseta" }),
  );
  seedRecord.run(
    "material",
    "a",
    "materials",
    JSON.stringify({ id: "material", name: "Malha", unit: "m" }),
  );
  const specs = new ProductSpecificationService(database);

  const variant = specs.addVariant("a", "user-a", "product", {
    sku: "CAM-BR-P",
    color: "Branca",
    size: "P",
  });
  assert.equal(variant.stockOnHand, 0);
  assert.throws(
    () =>
      specs.addVariant("b", "user-b", "product", {
        sku: "CAM-BR-P",
        color: "Branca",
        size: "P",
      }),
    /Produto não encontrado/,
  );
  const first = specs.saveRecipe("a", "user-a", "product", {
    estimatedMinutes: 20,
    lines: [{ materialId: "material", quantityPerPiece: 0.4 }],
  });
  const second = specs.saveRecipe("a", "user-a", "product", {
    estimatedMinutes: 18,
    lines: [{ materialId: "material", quantityPerPiece: 0.35 }],
  });
  assert.equal(first.version, 1);
  assert.equal(second.version, 2);
  assert.equal(specs.recipes("a", "product")[0].status, "active");
  assert.equal(specs.recipes("a", "product")[1].status, "archived");
  assert.equal(specs.variants("b", "product").length, 0);
});

test("production reserves materials and completion posts consumed inputs and finished variants atomically", (t) => {
  const database = createDatabase();
  t.after(() => database.close());
  for (const migration of [
    "003_inventory_movements.sql",
    "004_purchases_and_finance.sql",
    "006_product_variants_recipes.sql",
    "007_production_orders.sql",
    "008_sales_orders.sql",
    "009_facade_batches.sql",
    "010_facade_tenant_key.sql",
    "011_cost_snapshots.sql",
    "012_cost_completeness.sql",
    "014_sales_production_link.sql",
    "015_recipe_labor_cost.sql",
    "016_sales_cost_breakdown.sql",
    "017_sales_production_costs.sql",
    "018_saas_operations.sql",
    "019_subscription_payment_recovery.sql",
    "020_support_retention.sql",
  ])
    database.exec(
      readFileSync(
        new URL(`./migrations/${migration}`, import.meta.url),
        "utf8",
      ),
    );
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("a", "Empresa A");
  database
    .prepare("INSERT INTO companies (id,name) VALUES (?,?)")
    .run("b", "Empresa B");
  database
    .prepare(
      "INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES ('u','A','a@test','x','owner','a')",
    )
    .run();
  const insert = database.prepare(
    "INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)",
  );
  insert.run(
    "product",
    "a",
    "products",
    JSON.stringify({ id: "product", name: "Camiseta" }),
  );
  insert.run(
    "material",
    "a",
    "materials",
    JSON.stringify({ id: "material", name: "Malha", unit: "m", quantity: 100, unitCost: 2.5 }),
  );
  const specs = new ProductSpecificationService(database);
  const small = specs.addVariant("a", "u", "product", {
    sku: "CAM-P",
    color: "Preta",
    size: "P",
  });
  const medium = specs.addVariant("a", "u", "product", {
    sku: "CAM-M",
    color: "Preta",
    size: "M",
  });
  specs.saveRecipe("a", "u", "product", {
    lines: [{ materialId: "material", quantityPerPiece: 0.5 }],
  });
  const inventory = new InventoryService(database);
  const production = new ProductionOrderService(database, inventory);
  const order = production.create("a", "u", {
    productId: "product",
    dueDate: "2026-12-10",
    assigned: "Equipe interna",
    lines: [
      { variantId: small.id, quantity: 10 },
      { variantId: medium.id, quantity: 5 },
    ],
  });
  assert.equal(order.plannedQuantity, 15);
  assert.equal(production.get("b", order.id), null);
  assert.equal(
    production.advance("a", "u", order.id, "separation").status,
    "separation",
  );
  assert.throws(
    () =>
      inventory.move("a", "u", "material", {
        direction: "out",
        quantity: 93,
        reason: "Uso geral",
      }),
    /reserva/,
  );
  for (const stage of ["cutting", "sewing", "finishing", "quality"])
    production.advance("a", "u", order.id, stage);
  const partial = production.complete("a", "u", order.id, {
    lines: [
      { variantId: small.id, approvedQuantity: 8, rejectedQuantity: 1 },
      { variantId: medium.id, approvedQuantity: 4, rejectedQuantity: 1 },
    ],
  });
  assert.equal(partial.status, "quality");
  assert.equal(partial.producedQuantity, 12);
  assert.equal(partial.actualMaterialCost,17.5);
  assert.equal(partial.rejectedQuantity, 2);
  const completed=production.complete("a","u",order.id,{lines:[{variantId:small.id,approvedQuantity:0,rejectedQuantity:1}]});
  assert.equal(completed.status,"completed");assert.equal(completed.rejectedQuantity,3);assert.equal(completed.actualMaterialCost,18.75);
  assert.equal(
    JSON.parse(
      database.prepare("SELECT payload FROM records WHERE id='material'").get()
        .payload,
    ).quantity,
    92.5,
  );
  assert.deepEqual(
    database
      .prepare(
        "SELECT sku,stock_on_hand AS stock FROM product_variants ORDER BY sku",
      )
      .all(),
    [
      { sku: "CAM-M", stock: 4 },
      { sku: "CAM-P", stock: 8 },
    ],
  );
  assert.equal(production.events("a", order.id).length, 8);
  const employee=new EmployeeService(database).create("a","u",{name:"Celia Costa",role:"Costura"});
  const assignedOrder=production.create("a","u",{productId:"product",assignedEmployeeId:employee.id,lines:[{variantId:small.id,quantity:1}]});
  const workflow=new ProductionWorkflowService(database);const base=workflow.list("a");const configured=[...base.slice(0,2),{stageKey:"inspection",label:"Inspeção intermediária",stageType:"custom"},...base.slice(2)];assert.equal(workflow.save("a","u",configured).length,7);
  assert.throws(()=>workflow.save("a","u",configured.filter(stage=>stage.stageKey!=="planning")),/planejamento/i);
  production.recordProgress("a","u",assignedOrder.id,{processedQuantity:1,approvedQuantity:1,rejectedQuantity:0,employeeId:employee.id,laborCost:2.5,otherCost:0,notes:"Lote iniciado"});
  assert.equal(production.events("a",assignedOrder.id)[1].employee,"Celia Costa");assert.equal(production.get("a",assignedOrder.id).actualLaborCost,2.5);
  assert.ok(new AnalyticsService(database).report("a","productionEmployees").items.some(row=>row.employee==="Celia Costa"));
});

test("sales orders reserve finished stock, create a receivable and post partial deliveries", (t) => {
  const database=createDatabase();
  t.after(()=>database.close());
  for(const migration of ["004_purchases_and_finance.sql","005_customers.sql","006_product_variants_recipes.sql","007_production_orders.sql","008_sales_orders.sql","013_purchase_receipt_dates.sql","011_cost_snapshots.sql","012_cost_completeness.sql","014_sales_production_link.sql","015_recipe_labor_cost.sql","016_sales_cost_breakdown.sql","017_sales_production_costs.sql","018_saas_operations.sql","019_subscription_payment_recovery.sql","020_support_retention.sql"])
    database.exec(readFileSync(new URL(`./migrations/${migration}`,import.meta.url),"utf8"));
  database.prepare("INSERT INTO companies (id,name) VALUES (?,?)").run("a","Empresa A");
  database.prepare("INSERT INTO companies (id,name) VALUES (?,?)").run("b","Empresa B");
  database.prepare("INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES ('u','A','a@test','x','owner','a')").run();
  database.prepare("INSERT INTO records (id,company_id,collection,payload) VALUES ('product','a','products',?)").run(JSON.stringify({id:"product",name:"Sutiã Aurora",price:69.9}));
  database.prepare("INSERT INTO records (id,company_id,collection,payload) VALUES ('material','a','materials',?)").run(JSON.stringify({id:"material",name:"Renda",unit:"m",quantity:10,unitCost:10}));
  const customerDb=database.prepare("INSERT INTO customers (id,company_id,name,created_by) VALUES (?,?,?,?)");
  customerDb.run("customer-a","a","Loja A","u");
  customerDb.run("customer-b","b","Loja B","user-b");
  const productSpecs=new ProductSpecificationService(database);
  const variant=productSpecs.addVariant("a","u","product",{sku:"AUR-P",color:"Preto",size:"P"});
  productSpecs.saveRecipe("a","u","product",{lines:[{materialId:"material",quantityPerPiece:0.2}],costLines:[{category:"packaging",description:"Saquinho",costPerPiece:1}]});
  database.prepare("UPDATE product_variants SET stock_on_hand=10 WHERE id=?").run(variant.id);
  const sales=new SalesOrderService(database);
  const order=sales.create("a","u",{customerId:"customer-a",orderDate:"2026-11-17",dueDate:"2026-12-01",lines:[{variantId:variant.id,quantity:6,unitPrice:0.01}]});
  assert.equal(order.total,419.4,"server takes the price from the product catalog");
  assert.equal(order.totalCost,18);assert.equal(order.estimatedProfit,401.4);
  assert.equal(order.costComplete,true);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM sales_order_cost_snapshots WHERE company_id='a'").get().n,2);
  assert.equal(sales.get("b",order.id),null);
  assert.throws(()=>sales.create("b","user-b",{customerId:"customer-b",orderDate:"2026-11-17",lines:[{variantId:variant.id,quantity:1,unitPrice:69.9}]}),/variação não pertence/);
  assert.equal(sales.confirm("a","u",order.id).status,"confirmed");
  assert.equal(database.prepare("SELECT reserved_quantity FROM product_variants WHERE id=?").get(variant.id).reserved_quantity,6);
  const receivable=new FinanceService(database).list("a","receivable")[0];
  assert.equal(receivable.balance,419.4);
  assert.throws(()=>sales.confirm("a","u",order.id),/rascunho/);
  const first=sales.deliver("a","u",order.id,[{lineId:order.lines[0].id,quantity:2}]);
  assert.equal(first.status,"partially_delivered");
  assert.equal(first.deliveredQuantity,2);
  assert.deepEqual(database.prepare("SELECT stock_on_hand AS stock,reserved_quantity AS reserved FROM product_variants WHERE id=?").get(variant.id),{stock:8,reserved:4});
  const done=sales.deliver("a","u",order.id,[{lineId:order.lines[0].id,quantity:4}]);
  assert.equal(done.status,"delivered");
  assert.equal(done.deliveredQuantity,6);
  assert.deepEqual(database.prepare("SELECT stock_on_hand AS stock,reserved_quantity AS reserved FROM product_variants WHERE id=?").get(variant.id),{stock:4,reserved:0});
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM sales_stock_movements WHERE company_id='a'").get().n,2);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity='sales_order'").get().n,4);
  const history=new CustomerService(database).history("a","customer-a");
  assert.equal(history.summary.orderCount,1);assert.equal(history.summary.orderedValue,419.4);assert.equal(history.summary.pendingValue,419.4);assert.equal(history.products[0].quantity,6);
  const rep=new SalesRepresentativeService(database).create("a","u",{name:"Marina",commissionRate:10});
  const quote=sales.create("a","u",{customerId:"customer-a",orderDate:"2026-11-17",dueDate:"2026-12-01",isQuote:true,quoteValidUntil:"2026-12-15",discountAmount:5,freightAmount:10,paymentMethod:"Boleto",installmentCount:2,representativeId:rep.id,lines:[{variantId:variant.id,quantity:1}]});
  assert.equal(quote.total,74.9);assert.equal(quote.isQuote,true);
  sales.convertQuote("a","u",quote.id);const confirmed=sales.confirm("a","u",quote.id);assert.equal(confirmed.status,"confirmed");assert.equal(confirmed.installments.length,2);assert.deepEqual(confirmed.installments.map(row=>row.amount),[37.45,37.45]);
  const commission=database.prepare("SELECT amount,commission_base FROM sales_commissions WHERE company_id='a' AND sales_order_id=?").get(quote.id);assert.deepEqual(commission,{amount:6.49,commission_base:64.9});
  const repSummary=new SalesRepresentativeService(database).list("a").items[0];assert.equal(repSummary.commissionAmount,6.49);
  const analytics=new AnalyticsService(database);assert.equal(analytics.report("a","sales",{from:"2026-11-01",to:"2026-11-30",page:1,pageSize:1,sort:"date"}).total,2);assert.equal(analytics.dashboard("a",{from:"2026-11-01",to:"2026-11-30"}).sales.orders,1);
  const shipment=sales.deliver("a","u",quote.id,{lines:[{lineId:confirmed.lines[0].id,quantity:1}],shipment:{carrier:"Correios",trackingCode:"BR123",proofReference:"https://example.test/comprovante"}});assert.equal(shipment.shippingCarrier,"Correios");assert.equal(shipment.shipments[0].trackingCode,"BR123");
  assert.ok(new ProductProfitabilityService(database).list("a",{from:"2026-11-01",to:"2026-11-30"})[0].costBreakdown.some(row=>row.description==="Saquinho"));
  const supplierPayload={id:"supplier-a",name:"Fio Firme",type:"Fornecedor"};database.prepare("INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)").run("supplier-a","a","suppliers",JSON.stringify(supplierPayload));
  const supplierService=new SupplierService(database);supplierService.evaluate("a","u","supplier-a",{rating:4,quality:5,onTime:true,notes:"Entrega correta"});assert.equal(supplierService.history("a","supplier-a").summary.onTimeRate,100);
});

test("sales confirmation creates an OP for shortages and production reserves its output for the order",(t)=>{
  const database=createDatabase();t.after(()=>database.close());
  for(const migration of ["003_inventory_movements.sql","004_purchases_and_finance.sql","005_customers.sql","006_product_variants_recipes.sql","007_production_orders.sql","008_sales_orders.sql","009_facade_batches.sql","010_facade_tenant_key.sql","011_cost_snapshots.sql","012_cost_completeness.sql","014_sales_production_link.sql","015_recipe_labor_cost.sql","016_sales_cost_breakdown.sql","017_sales_production_costs.sql","018_saas_operations.sql","019_subscription_payment_recovery.sql","020_support_retention.sql"])
    database.exec(readFileSync(new URL(`./migrations/${migration}`,import.meta.url),"utf8"));
  database.prepare("INSERT INTO companies (id,name) VALUES ('a','Empresa A')").run();
  database.prepare("INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES ('u','A','a@test','x','owner','a')").run();
  const insert=database.prepare("INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)");
  insert.run("product","a","products",JSON.stringify({id:"product",name:"Body Íris",price:80}));
  insert.run("material","a","materials",JSON.stringify({id:"material",name:"Renda",unit:"m",quantity:20,unitCost:5}));
  database.prepare("INSERT INTO customers (id,company_id,name,created_by) VALUES ('customer','a','Boutique Íris','u')").run();
  const inventory=new InventoryService(database);const specs=new ProductSpecificationService(database);
  const variant=specs.addVariant("a","u","product",{sku:"IRIS-P",color:"Vinho",size:"P"});
  specs.saveRecipe("a","u","product",{lines:[{materialId:"material",quantityPerPiece:0.5}]});
  inventory.move("a","u","material",{direction:"in",quantity:20,reason:"Abertura"});
  database.prepare("UPDATE product_variants SET stock_on_hand=2 WHERE id=?").run(variant.id);
  const sales=new SalesOrderService(database);const production=new ProductionOrderService(database,inventory);
  const draft=sales.create("a","u",{customerId:"customer",orderDate:"2026-11-17",lines:[{variantId:variant.id,quantity:5,unitPrice:80}]});
  const confirmed=sales.confirm("a","u",draft.id);
  assert.equal(confirmed.status,"confirmed");assert.equal(confirmed.productionQuantity,3);
  assert.equal(database.prepare("SELECT reserved_quantity FROM product_variants WHERE id=?").get(variant.id).reserved_quantity,2);
  const linked=database.prepare("SELECT id,status,planned_quantity AS quantity,sales_order_id AS salesOrderId FROM production_orders WHERE company_id='a'").get();
  assert.equal(linked.quantity,3);assert.equal(linked.salesOrderId,draft.id);
  for(const stage of ["separation","cutting","sewing","finishing","quality"])production.advance("a","u",linked.id,stage);
  const salesLine=draft.lines[0];
  const partial=production.complete("a","u",linked.id,{lines:[{variantId:variant.id,approvedQuantity:1,rejectedQuantity:0}]});
  assert.equal(partial.status,"quality");assert.equal(sales.get("a",draft.id).productionQuantity,2);
  assert.equal(database.prepare("SELECT reserved_quantity FROM product_variants WHERE id=?").get(variant.id).reserved_quantity,3);
  const finished=production.complete("a","u",linked.id,{lines:[{variantId:variant.id,approvedQuantity:2,rejectedQuantity:0}]});
  assert.equal(finished.status,"completed");assert.equal(sales.get("a",draft.id).productionQuantity,0);
  assert.equal(database.prepare("SELECT reserved_quantity FROM sales_order_lines WHERE id=?").get(salesLine.id).reserved_quantity,5);
  const delivered=sales.deliver("a","u",draft.id,[{lineId:salesLine.id,quantity:5}]);
  assert.equal(delivered.status,"delivered");
  assert.deepEqual(database.prepare("SELECT stock_on_hand AS stock,reserved_quantity AS reserved FROM product_variants WHERE id=?").get(variant.id),{stock:0,reserved:0});
  const next=sales.create("a","u",{customerId:"customer",orderDate:"2026-11-17",lines:[{variantId:variant.id,quantity:1,unitPrice:80}]});
  sales.confirm("a","u",next.id);
  const linkedToCancel=database.prepare("SELECT id FROM production_orders WHERE company_id='a' AND sales_order_id=?").get(next.id).id;
  assert.equal(sales.cancel("a","u",next.id).status,"cancelled");
  assert.equal(database.prepare("SELECT status FROM production_orders WHERE id=?").get(linkedToCancel).status,"cancelled");
});

test("facade dispatches track partial quality returns, block stage changes and accrue service costs",(t)=>{
  const database=createDatabase();t.after(()=>database.close());
  for(const migration of ["003_inventory_movements.sql","004_purchases_and_finance.sql","005_customers.sql","006_product_variants_recipes.sql","007_production_orders.sql","008_sales_orders.sql","009_facade_batches.sql","010_facade_tenant_key.sql","011_cost_snapshots.sql","012_cost_completeness.sql","014_sales_production_link.sql","015_recipe_labor_cost.sql","016_sales_cost_breakdown.sql","017_sales_production_costs.sql","018_saas_operations.sql","019_subscription_payment_recovery.sql","020_support_retention.sql"])
    database.exec(readFileSync(new URL(`./migrations/${migration}`,import.meta.url),"utf8"));
  database.prepare("INSERT INTO companies (id,name) VALUES ('a','Empresa A')").run();
  database.prepare("INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES ('u','A','a@test','x','owner','a')").run();
  const insert=database.prepare("INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)");
  insert.run("product","a","products",JSON.stringify({id:"product",name:"Conjunto Íris"}));
  insert.run("material","a","materials",JSON.stringify({id:"material",name:"Renda",unit:"m",quantity:20}));
  insert.run("supplier","a","suppliers",JSON.stringify({id:"supplier",name:"Facção Costura Fina",type:"Facção · Costura"}));
  const specs=new ProductSpecificationService(database);const variant=specs.addVariant("a","u","product",{sku:"IRIS-P",color:"Vinho",size:"P"});
  specs.saveRecipe("a","u","product",{lines:[{materialId:"material",quantityPerPiece:0.5}]});
  const inventory=new InventoryService(database);const production=new ProductionOrderService(database,inventory);
  const order=production.create("a","u",{productId:"product",assigned:"Equipe",lines:[{variantId:variant.id,quantity:5}]});
  production.advance("a","u",order.id,"separation");production.advance("a","u",order.id,"cutting");production.advance("a","u",order.id,"sewing");
  const facades=new FacadeService(database);const batch=facades.create("a","u",{productionOrderId:order.id,supplierId:"supplier",stage:"sewing",dueDate:"2026-11-25",lines:[{variantId:variant.id,quantity:5}]});
  assert.equal(batch.sentQuantity,5);assert.equal(batch.status,"sent");
  assert.equal(facades.list("a",{page:1,pageSize:1}).total,1);
  assert.throws(()=>production.advance("a","u",order.id,"finishing"),/retorno completo/);
  const first=facades.receive("a","u",batch.id,{returnDate:"2026-11-20",serviceUnitCost:4.5,lines:[{lineId:batch.lines[0].lineId,approvedQuantity:2,rejectedQuantity:1}]});
  assert.equal(first.batch.status,"partially_returned");assert.equal(first.serviceCost,13.5);
  assert.equal(new FinanceService(database).list("a","payable").length,1);
  assert.throws(()=>facades.receive("a","u",batch.id,{returnDate:"2026-11-21",serviceUnitCost:4.5,lines:[{lineId:batch.lines[0].lineId,approvedQuantity:3,rejectedQuantity:0}]}),/excede/);
  const second=facades.receive("a","u",batch.id,{returnDate:"2026-11-21",serviceUnitCost:4.5,lines:[{lineId:batch.lines[0].lineId,approvedQuantity:2,rejectedQuantity:0}]});
  assert.equal(second.batch.status,"returned");assert.equal(second.batch.approvedQuantity,4);assert.equal(second.batch.rejectedQuantity,1);assert.equal(new FinanceService(database).list("a","payable").length,2);
  assert.equal(database.prepare("SELECT actual_facade_cost AS cost FROM production_orders WHERE id=?").get(order.id).cost,22.5);
  assert.equal(production.advance("a","u",order.id,"finishing").status,"finishing");
});

function checksumDocument(base) {
  const digits = [...base].map(Number);
  const digit = (numbers, weight) => {
    const remainder =
      (numbers.reduce((sum, value) => sum + value * weight--, 0) * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  const first = digit(digits, 10);
  const second = digit([...digits, first], 11);
  return `${base}${first}${second}`;
}
