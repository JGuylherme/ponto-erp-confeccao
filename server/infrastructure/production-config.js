export function productionConfigErrors(env = process.env) {
  if (env.NODE_ENV !== "production") return [];
  const required = [
    "SAAS_LEGAL_NAME",
    "SAAS_LEGAL_CNPJ",
    "SAAS_LEGAL_ADDRESS",
    "SAAS_LEGAL_REPRESENTATIVE",
    "SAAS_PRIVACY_EMAIL",
    "SAAS_SUPPORT_EMAIL",
    "SAAS_SUPPORT_HOURS",
    "SAAS_INCIDENT_EMAIL",
    "SAAS_INCIDENT_RESPONSIBLE",
    "ASAAS_API_KEY",
    "ASAAS_API_URL",
    "ASAAS_WEBHOOK_TOKEN",
    "PLATFORM_ADMIN_TOKEN",
    "APP_BASE_URL",
    "SUPPORT_ADMIN_EMAIL",
    "SUPPORT_ADMIN_PASSWORD",
  ];
  const errors = required.filter((key) => !String(env[key] ?? "").trim()).map((key) => `${key} precisa estar configurada.`);
  if (env.APP_BASE_URL && !/^https:\/\//i.test(env.APP_BASE_URL)) errors.push("APP_BASE_URL deve usar HTTPS em produção.");
  if (env.SAAS_PRIVACY_EMAIL && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.SAAS_PRIVACY_EMAIL)) errors.push("SAAS_PRIVACY_EMAIL precisa ser um endereço válido.");
  for (const key of ["SAAS_SUPPORT_EMAIL","SAAS_INCIDENT_EMAIL"]) if (env[key] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env[key])) errors.push(`${key} precisa ser um endereço válido.`);
  if (Number(env.BACKUP_RETENTION_DAYS || 14) > 14) errors.push("BACKUP_RETENTION_DAYS deve ser de no máximo 14 dias para cumprir a janela publicada de descarte.");
  if (env.ASAAS_WEBHOOK_TOKEN && env.ASAAS_WEBHOOK_TOKEN.length < 32) errors.push("ASAAS_WEBHOOK_TOKEN deve ter pelo menos 32 caracteres.");
  if (env.PLATFORM_ADMIN_TOKEN && env.PLATFORM_ADMIN_TOKEN.length < 32) errors.push("PLATFORM_ADMIN_TOKEN deve ter pelo menos 32 caracteres.");
  if (env.SUPPORT_ADMIN_PASSWORD && env.SUPPORT_ADMIN_PASSWORD.length < 16) errors.push("SUPPORT_ADMIN_PASSWORD deve ter pelo menos 16 caracteres.");
  if (env.SUPPORT_ADMIN_EMAIL && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.SUPPORT_ADMIN_EMAIL)) errors.push("SUPPORT_ADMIN_EMAIL precisa ser um endereço válido.");
  if (env.ASAAS_API_URL && /sandbox/i.test(env.ASAAS_API_URL)) errors.push("ASAAS_API_URL não pode apontar para o sandbox em produção.");
  if (env.ASAAS_API_URL && !/^https:\/\//i.test(env.ASAAS_API_URL)) errors.push("ASAAS_API_URL deve usar HTTPS.");
  return errors;
}

export function assertProductionConfig(env = process.env) {
  const errors = productionConfigErrors(env);
  if (errors.length) throw new Error(`Configuração de produção incompleta:\n- ${errors.join("\n- ")}`);
}
