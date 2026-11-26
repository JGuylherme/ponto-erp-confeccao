import { assertProductionConfig, productionConfigErrors } from "../server/infrastructure/production-config.js";

if (process.env.NODE_ENV !== "production") {
  console.error("Defina NODE_ENV=production para validar a configuração comercial.");
  process.exitCode = 2;
} else {
  const errors = productionConfigErrors();
  if (errors.length) {
    console.error(`Configuração incompleta:\n- ${errors.join("\n- ")}`);
    process.exitCode = 1;
  } else {
    assertProductionConfig();
    console.log("Configuração comercial e de segurança presente.");
  }
}
