import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { BillingService, PLAN_CATALOG } from "./billing-service.js";

function createDatabase() {
  const database = new Database(":memory:");
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE companies (id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE users (id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,role TEXT NOT NULL,company_id TEXT NOT NULL REFERENCES companies(id),active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE records (id TEXT PRIMARY KEY,company_id TEXT NOT NULL,collection TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE product_recipes (id TEXT PRIMARY KEY,company_id TEXT NOT NULL,labor_cost_per_piece REAL);
    CREATE TABLE product_recipe_lines (id TEXT PRIMARY KEY,company_id TEXT NOT NULL,recipe_id TEXT NOT NULL,material_id TEXT NOT NULL,quantity_per_piece REAL NOT NULL);
    CREATE TABLE product_recipe_cost_lines (id TEXT PRIMARY KEY,company_id TEXT NOT NULL,recipe_id TEXT NOT NULL,cost_per_piece REAL NOT NULL);
    CREATE TABLE production_orders (id TEXT PRIMARY KEY,company_id TEXT NOT NULL,recipe_id TEXT,planned_quantity INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  database.exec(readFileSync(new URL("../infrastructure/migrations/018_saas_operations.sql", import.meta.url), "utf8"));
  database.exec(readFileSync(new URL("../infrastructure/migrations/019_subscription_payment_recovery.sql", import.meta.url), "utf8"));
  database.exec(readFileSync(new URL("../infrastructure/migrations/020_support_retention.sql", import.meta.url), "utf8"));
  return database;
}

test("signup stores legal acceptance and both plan payments unlock tenant access", (t) => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousAsaas = process.env.ASAAS_API_KEY;
  process.env.NODE_ENV = "development";
  delete process.env.ASAAS_API_KEY;
  t.after(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousAsaas === undefined) delete process.env.ASAAS_API_KEY;
    else process.env.ASAAS_API_KEY = previousAsaas;
  });
  const database = createDatabase();
  t.after(() => database.close());
  const billing = new BillingService(database);
  const plan = PLAN_CATALOG.professional;
  assert.equal(plan.monthly, 149.9);
  assert.equal(plan.setup, 500);
  database.prepare("INSERT INTO companies(id,name) VALUES('co','Confecção Teste')").run();
  database.prepare("INSERT INTO users(id,name,email,password_hash,role,company_id) VALUES('u','Ana','ana@example.test','x','owner','co')").run();
  billing.createReferral({ name: "Representante Sul", code: "SUL10", email: "rep@example.test", monthlyCommissionRate: 5, setupCommissionRate: 10 });
  const consent = { planCode: "professional", referralCode: "SUL10", acceptedTerms: true, acceptedPrivacy: true };
  assert.throws(() => billing.validateSignup({ ...consent, acceptedPrivacy: false }), /aceite/i);
  billing.validateSignup(consent);
  billing.configureSignup("co", "u", consent);
  assert.equal(billing.status("co").status, "pending_payment");
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM policy_acceptances WHERE company_id='co'").get().count, 1);
  billing.devActivate("co", "setup");
  assert.equal(billing.status("co").status, "pending_payment");
  billing.devActivate("co", "subscription");
  assert.equal(billing.status("co").status, "active");
  assert.deepEqual(database.prepare("SELECT commission_type AS type,amount FROM saas_referral_commissions ORDER BY type").all(), [
    { type: "first_month", amount: 7.5 },
    { type: "setup", amount: 50 },
  ]);
});

test("Asaas webhook checks its secret and safely ignores duplicate events", (t) => {
  const previousToken = process.env.ASAAS_WEBHOOK_TOKEN;
  process.env.ASAAS_WEBHOOK_TOKEN = "test-webhook-secret";
  t.after(() => previousToken === undefined ? delete process.env.ASAAS_WEBHOOK_TOKEN : process.env.ASAAS_WEBHOOK_TOKEN = previousToken);
  const database = createDatabase();
  t.after(() => database.close());
  const billing = new BillingService(database);
  database.prepare("INSERT INTO companies(id,name) VALUES('co','Confecção Teste')").run();
  database.prepare("INSERT INTO users(id,name,email,password_hash,role,company_id) VALUES('u','Ana','ana@example.test','x','owner','co')").run();
  billing.configureSignup("co", "u", { planCode: "essential", acceptedTerms: true, acceptedPrivacy: true });
  database.prepare("UPDATE saas_checkout_sessions SET setup_checkout_id='setup-checkout' WHERE company_id='co'").run();
  const event = { id: "evt-1", event: "CHECKOUT_PAID", checkout: { id: "setup-checkout" }, payment: { id: "payment-1" } };
  assert.throws(() => billing.receiveWebhook("wrong", event), /não autorizado/i);
  assert.deepEqual(billing.receiveWebhook("test-webhook-secret", event), { duplicate: false });
  assert.deepEqual(billing.receiveWebhook("test-webhook-secret", event), { duplicate: true });
  assert.equal(billing.status("co").checkout.setupPaid, true);
  database.prepare("UPDATE saas_checkout_sessions SET subscription_checkout_id='monthly-checkout' WHERE company_id='co'").run();
  assert.deepEqual(billing.receiveWebhook("test-webhook-secret", {id:"evt-sub",event:"SUBSCRIPTION_CREATED",subscription:{id:"sub-1",externalReference:"ponto:subscription:co"}}),{duplicate:false});
  billing.receiveWebhook("test-webhook-secret", {id:"evt-monthly-checkout",event:"CHECKOUT_PAID",checkout:{id:"monthly-checkout"}});
  billing.receiveWebhook("test-webhook-secret", {id:"evt-first-payment",event:"PAYMENT_RECEIVED",payment:{id:"monthly-1",subscription:"sub-1",dueDate:"2026-12-18"}});
  assert.equal(billing.status("co").status,"active");
  billing.receiveWebhook("test-webhook-secret", {id:"evt-overdue",event:"PAYMENT_OVERDUE",payment:{id:"monthly-2",subscription:"sub-1",invoiceUrl:"https://pay.example.test/invoice"}});
  assert.equal(billing.status("co").status,"past_due");
  assert.equal(billing.status("co").paymentUrl,"https://pay.example.test/invoice");
  billing.receiveWebhook("test-webhook-secret", {id:"evt-recovered",event:"PAYMENT_RECEIVED",payment:{id:"monthly-2",subscription:"sub-1",dueDate:"2027-01-18"}});
  assert.equal(billing.status("co").status,"active");
  assert.equal(billing.status("co").paymentUrl,null);
});
