import assert from "node:assert/strict";
import test from "node:test";
import { productionConfigErrors } from "./production-config.js";

test("production startup accepts complete HTTPS configuration and rejects sandbox or missing legal identity", () => {
  const valid = {
    NODE_ENV: "production", SAAS_LEGAL_NAME: "Ponto Sistemas Ltda.", SAAS_LEGAL_CNPJ: "12.345.678/0001-90",
    SAAS_LEGAL_ADDRESS: "Rua Exemplo, 10", SAAS_LEGAL_REPRESENTATIVE: "Ana Silva", SAAS_PRIVACY_EMAIL: "privacidade@example.test",
    SAAS_SUPPORT_EMAIL: "suporte@example.test", SAAS_SUPPORT_HOURS: "Dias úteis, 9h às 18h", SAAS_INCIDENT_EMAIL: "incidentes@example.test", SAAS_INCIDENT_RESPONSIBLE:"Líder de Operações",
    ASAAS_API_KEY: "asaas-token", ASAAS_API_URL: "https://api.asaas.com/v3", ASAAS_WEBHOOK_TOKEN: "w".repeat(40),
    PLATFORM_ADMIN_TOKEN: "p".repeat(40), APP_BASE_URL: "https://ponto.example.test",
    SUPPORT_ADMIN_EMAIL: "admin@example.test", SUPPORT_ADMIN_PASSWORD: "s".repeat(20),
  };
  assert.deepEqual(productionConfigErrors(valid), []);
  assert.ok(productionConfigErrors({ ...valid, ASAAS_API_URL: "https://api-sandbox.asaas.com/v3", SAAS_LEGAL_NAME: "" }).length >= 2);
  assert.deepEqual(productionConfigErrors({ NODE_ENV: "development" }), []);
});
