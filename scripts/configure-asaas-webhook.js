const base = (process.env.ASAAS_API_URL || "https://api-sandbox.asaas.com/v3").replace(/\/$/, "");
const app = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
const key = process.env.ASAAS_API_KEY;
const token = process.env.ASAAS_WEBHOOK_TOKEN;
if (!key || !token || !app.startsWith("https://")) {
  console.error("Configure ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN e APP_BASE_URL HTTPS no ambiente.");
  process.exit(1);
}
if (token.length < 32) {
  console.error("ASAAS_WEBHOOK_TOKEN deve ter pelo menos 32 caracteres.");
  process.exit(1);
}
const url = `${app}/api/webhooks/asaas`;
const request = async (path, options = {}) => {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { access_token: key, accept: "application/json", "content-type": "application/json", ...options.headers },
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.errors?.[0]?.description || `Asaas respondeu HTTP ${response.status}.`);
  return body;
};
try {
  const existing = await request("/webhooks?offset=0&limit=100");
  if ((existing.data || []).some((hook) => hook.url === url && hook.enabled)) {
    console.log(`Webhook ativo já configurado em ${url}. Nenhuma alteração foi feita.`);
    process.exit(0);
  }
  const result = await request("/webhooks", {
    method: "POST",
    body: JSON.stringify({
      name: "Ponto ERP",
      url,
      email: process.env.SAAS_PRIVACY_EMAIL,
      enabled: true,
      interrupted: false,
      authToken: token,
      sendType: "SEQUENTIALLY",
      events: ["CHECKOUT_CREATED", "CHECKOUT_PAID", "CHECKOUT_CANCELED", "CHECKOUT_EXPIRED", "SUBSCRIPTION_CREATED", "SUBSCRIPTION_DELETED", "PAYMENT_CREATED", "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE", "PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_RECEIVED_IN_CASH_UNDONE"],
    }),
  });
  console.log(`Webhook ${result.id || "criado"} configurado para ${url}. O token não foi impresso.`);
} catch (error) {
  console.error(`Não foi possível configurar o webhook: ${error.message}`);
  process.exitCode = 1;
}
