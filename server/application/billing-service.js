import { randomUUID, timingSafeEqual } from "node:crypto";

export const PLAN_CATALOG = Object.freeze({
  essential: { code: "essential", name: "Essencial", monthly: 99.9, setup: 250, audience: "Microconfecções", features: ["Produtos, clientes e pedidos", "Estoque de matéria-prima", "Acompanhamento da produção"] },
  professional: { code: "professional", name: "Profissional", monthly: 149.9, setup: 500, audience: "Confecções em crescimento", features: ["Tudo do Essencial", "Compras, ficha técnica e facções", "Financeiro e relatórios", "Rentabilidade por produto"] },
  enterprise: { code: "enterprise", name: "Empresarial", monthly: 249.9, setup: 1200, audience: "Operação com equipe", features: ["Tudo do Profissional", "Equipe e níveis de acesso", "Implantação acompanhada"] },
});

export const TERMS_VERSION = "2026-11-18";
export const PRIVACY_VERSION = "2026-11-18-v2";

export class BillingService {
  constructor(database) { this.database = database; }

  publicConfig() {
    const identity = [process.env.SAAS_LEGAL_NAME, process.env.SAAS_LEGAL_CNPJ, process.env.SAAS_LEGAL_ADDRESS, process.env.SAAS_PRIVACY_EMAIL].every(Boolean);
    return {
      brand: "Ponto",
      legalName: process.env.SAAS_LEGAL_NAME || "DADOS LEGAIS PENDENTES DE CADASTRO",
      cnpj: process.env.SAAS_LEGAL_CNPJ || "",
      address: process.env.SAAS_LEGAL_ADDRESS || "",
      privacyEmail: process.env.SAAS_PRIVACY_EMAIL || "",
      supportEmail: process.env.SAAS_SUPPORT_EMAIL || process.env.SAAS_PRIVACY_EMAIL || "",
      supportHours: process.env.SAAS_SUPPORT_HOURS || "Dias úteis, em horário comercial (horário de Brasília)",
      incidentEmail: process.env.SAAS_INCIDENT_EMAIL || process.env.SAAS_PRIVACY_EMAIL || "",
      incidentResponsible: process.env.SAAS_INCIDENT_RESPONSIBLE || "Responsável de operações do Ponto",
      legalRepresentative: process.env.SAAS_LEGAL_REPRESENTATIVE || "",
      legalConfigured: identity,
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
      plans: Object.values(PLAN_CATALOG),
    };
  }

  validateSignup({ planCode, referralCode, acceptedTerms, acceptedPrivacy }) {
    if (process.env.NODE_ENV === "production" && !this.publicConfig().legalConfigured)
      throw unavailable("O cadastro comercial aguarda os dados legais do operador em SAAS_LEGAL_NAME, SAAS_LEGAL_CNPJ, SAAS_LEGAL_ADDRESS e SAAS_PRIVACY_EMAIL.");
    if (!PLAN_CATALOG[planCode]) throw invalid("Selecione um plano disponível.");
    if (acceptedTerms !== true || acceptedPrivacy !== true) throw invalid("Aceite os termos de uso e a política de privacidade para criar a conta.");
    if (referralCode && !this.database.prepare("SELECT id FROM saas_referral_representatives WHERE code=? COLLATE NOCASE AND active=1").get(String(referralCode).trim())) throw invalid("O código do representante não foi encontrado ou está inativo.");
  }

  configureSignup(companyId, userId, input) {
    this.validateSignup(input);
    const plan = PLAN_CATALOG[input.planCode];
    const referralCode = String(input.referralCode || "").trim() || null;
    this.database.transaction(() => {
      this.database.prepare("UPDATE companies SET plan_code=?,subscription_status='pending_payment',billing_provider=? WHERE id=?")
        .run(plan.code, process.env.ASAAS_API_KEY ? "asaas" : "development", companyId);
      this.database.prepare("INSERT INTO policy_acceptances (id,company_id,user_id,terms_version,privacy_version) VALUES (?,?,?,?,?)")
        .run(randomUUID(), companyId, userId, TERMS_VERSION, PRIVACY_VERSION);
      this.database.prepare("INSERT INTO saas_checkout_sessions (id,company_id,plan_code,referral_code,setup_amount,monthly_amount) VALUES (?,?,?,?,?,?)")
        .run(randomUUID(), companyId, plan.code, referralCode, plan.setup, plan.monthly);
    })();
  }

  status(companyId) {
    const company = this.database.prepare("SELECT id,name,plan_code AS planCode,subscription_status AS status,billing_subscription_id AS subscriptionId,billing_payment_url AS paymentUrl,subscription_started_at AS startedAt,subscription_period_end AS periodEnd,implementation_paid_at AS implementationPaidAt,canceled_at AS canceledAt,retention_started_at AS retentionStartedAt,retention_deadline_at AS retentionDeadline,data_purged_at AS dataPurgedAt FROM companies WHERE id=?").get(companyId);
    if (!company) throw missing();
    const plan = PLAN_CATALOG[company.planCode] ?? PLAN_CATALOG.professional;
    const checkout = this.database.prepare("SELECT setup_checkout_url AS setupUrl,subscription_checkout_url AS subscriptionUrl,setup_paid AS setupPaid,subscription_checkout_paid AS subscriptionCheckoutPaid,first_subscription_payment_id AS firstPaymentId FROM saas_checkout_sessions WHERE company_id=?").get(companyId);
    const mode = process.env.ASAAS_API_KEY ? "asaas" : process.env.NODE_ENV === "production" ? "unconfigured" : "development";
    return { ...company, plan, checkout: checkout ? { ...checkout, setupPaid: Boolean(checkout.setupPaid), subscriptionCheckoutPaid: Boolean(checkout.subscriptionCheckoutPaid) } : null, mode };
  }

  async createCheckout(companyId, userId) {
    let state = this.status(companyId);
    if(state.dataPurgedAt) throw invalid("Os dados desta conta já foram eliminados após o prazo de retenção. Crie uma nova conta para contratar o sistema.");
    if (state.status === "active") return state;
    if (["canceled","past_due","suspended","archived"].includes(state.status) && process.env.ASAAS_API_KEY) {
      this.database.transaction(() => {
        this.database.prepare("UPDATE companies SET subscription_status='pending_payment',billing_subscription_id=NULL,canceled_at=NULL,retention_started_at=NULL,retention_deadline_at=NULL,data_purged_at=NULL WHERE id=?").run(companyId);
        this.database.prepare("UPDATE saas_checkout_sessions SET subscription_checkout_id=NULL,subscription_checkout_url=NULL,subscription_checkout_paid=0,first_subscription_payment_id=NULL,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(companyId);
      })();
      state = this.status(companyId);
    }
    const row = this.database.prepare("SELECT * FROM saas_checkout_sessions WHERE company_id=?").get(companyId);
    if (!row) throw invalid("A contratação não foi preparada para esta empresa.");
    if (!process.env.ASAAS_API_KEY) {
      if (process.env.NODE_ENV === "production") throw unavailable("A integração de pagamento ainda não está configurada.");
      if (["canceled","past_due","suspended"].includes(state.status)) this.database.prepare("UPDATE companies SET subscription_status='pending_payment',retention_started_at=NULL,retention_deadline_at=NULL WHERE id=?").run(companyId);
      return { ...state, mode: "development", checkout: { ...(state.checkout ?? {}), setupUrl: null, subscriptionUrl: null } };
    }
    const baseUrl = String(process.env.APP_BASE_URL || "").replace(/\/$/, "");
    if (!baseUrl.startsWith("https://")) throw unavailable("Configure APP_BASE_URL com a URL HTTPS pública do sistema.");
    const user = this.database.prepare("SELECT name,email FROM users WHERE id=? AND company_id=?").get(userId, companyId);
    if (!user) throw missing();
    const callbacks = { successUrl: `${baseUrl}/?billing=return`, cancelUrl: `${baseUrl}/?billing=cancel`, expiredUrl: `${baseUrl}/?billing=expired` };
    let setup = null;
    let subscription = null;
    if (!row.setup_checkout_id) {
      setup = await this.#createAsaasCheckout({
        billingTypes: ["PIX", "CREDIT_CARD"], chargeTypes: ["DETACHED"], minutesToExpire: 1440,
        externalReference: `ponto:setup:${companyId}`,
        callback: callbacks,
        items: [{ name: `Implantação Ponto · ${state.plan.name}`, description: "Taxa única de implantação do ERP", quantity: 1, value: Number(row.setup_amount) }],
      });
      this.database.prepare("UPDATE saas_checkout_sessions SET setup_checkout_id=?,setup_checkout_url=?,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(setup.id, setup.link ?? setup.url ?? null, companyId);
    }
    if (!row.subscription_checkout_id) {
      subscription = await this.#createAsaasCheckout({
        billingTypes: ["CREDIT_CARD"], chargeTypes: ["RECURRENT"], minutesToExpire: 1440,
        externalReference: `ponto:subscription:${companyId}`,
        callback: callbacks,
        items: [{ name: `Plano Ponto ${state.plan.name}`, description: "Assinatura mensal do ERP para confecções", quantity: 1, value: Number(row.monthly_amount) }],
        subscription: { cycle: "MONTHLY", nextDueDate: tomorrow() },
      });
      this.database.prepare("UPDATE saas_checkout_sessions SET subscription_checkout_id=?,subscription_checkout_url=?,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(subscription.id, subscription.link ?? subscription.url ?? null, companyId);
    }
    return this.status(companyId);
  }

  async cancel(companyId) {
    const row = this.database.prepare("SELECT billing_subscription_id AS subscriptionId FROM companies WHERE id=?").get(companyId);
    if (!row) throw missing();
    if (row.subscriptionId && process.env.ASAAS_API_KEY) await this.#asaas(`/subscriptions/${encodeURIComponent(row.subscriptionId)}`, { method: "DELETE" });
    this.database.prepare("UPDATE companies SET subscription_status='canceled',canceled_at=CURRENT_TIMESTAMP,retention_started_at=CURRENT_TIMESTAMP,retention_deadline_at=datetime('now','+60 days'),data_purged_at=NULL WHERE id=?").run(companyId);
    return this.status(companyId);
  }

  async changePlan(companyId, planCode) {
    const plan=PLAN_CATALOG[planCode]; if(!plan) throw invalid("Plano inválido.");
    const company=this.database.prepare("SELECT billing_subscription_id AS subscriptionId,subscription_status AS status FROM companies WHERE id=?").get(companyId);
    if(!company) throw missing();
    const checkout=this.database.prepare("SELECT setup_checkout_id,setup_paid,subscription_checkout_id,subscription_checkout_paid FROM saas_checkout_sessions WHERE company_id=?").get(companyId);
    if(checkout&&((checkout.setup_checkout_id&&!checkout.setup_paid)||(checkout.subscription_checkout_id&&!checkout.subscription_checkout_paid))) throw invalid("Há um checkout de pagamento pendente. Aguarde sua confirmação ou expiração antes de alterar o plano.");
    if(company.subscriptionId&&company.status==="active"&&process.env.ASAAS_API_KEY){
      await this.#asaas(`/subscriptions/${encodeURIComponent(company.subscriptionId)}`,{method:"PUT",body:{value:plan.monthly,updatePendingPayments:false}});
    }
    this.database.transaction(()=>{
      this.database.prepare("UPDATE companies SET plan_code=? WHERE id=?").run(planCode,companyId);
      this.database.prepare("UPDATE saas_checkout_sessions SET plan_code=?,monthly_amount=?,setup_amount=CASE WHEN setup_paid=0 THEN ? ELSE setup_amount END,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(planCode,plan.monthly,plan.setup,companyId);
    })();
    return this.status(companyId);
  }

  async devActivate(companyId, kind) {
    if (process.env.NODE_ENV === "production" || process.env.ASAAS_API_KEY) throw missing();
    if (!["setup", "subscription"].includes(kind)) throw invalid("Tipo de pagamento de teste inválido.");
    const row = this.database.prepare("SELECT * FROM saas_checkout_sessions WHERE company_id=?").get(companyId);
    if (!row) throw missing();
    this.database.transaction(() => {
      if (kind === "setup") this.#markSetupPaid(row, `dev_setup_${companyId}`);
      else {
        this.database.prepare("UPDATE saas_checkout_sessions SET subscription_checkout_paid=1,first_subscription_payment_id=COALESCE(first_subscription_payment_id,?),updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(`dev_month_${companyId}`,companyId);
        this.#createCommission(companyId, "first_month", Number(row.monthly_amount), `dev_month_${companyId}`);
      }
      this.#refreshAccess(companyId);
    })();
    return this.status(companyId);
  }

  receiveWebhook(token, payload) {
    const expected = process.env.ASAAS_WEBHOOK_TOKEN;
    if (!expected || !secureEqual(token, expected)) throw unauthorized();
    if (!payload || typeof payload.id !== "string" || typeof payload.event !== "string") throw invalid("Evento de pagamento inválido.");
    return this.database.transaction(() => {
      const inserted = this.database.prepare("INSERT OR IGNORE INTO saas_webhook_events (event_id,event_type,payload_json) VALUES (?,?,?)").run(payload.id,payload.event,JSON.stringify(payload));
      if (!inserted.changes) return { duplicate: true };
      const checkoutId = payload.checkout?.id;
      if (checkoutId) {
        const row = this.database.prepare("SELECT * FROM saas_checkout_sessions WHERE setup_checkout_id=? OR subscription_checkout_id=?").get(checkoutId,checkoutId);
        if (row && payload.event === "CHECKOUT_PAID") {
          if (row.setup_checkout_id === checkoutId) this.#markSetupPaid(row,payload.payment?.id ?? payload.id);
          if (row.subscription_checkout_id === checkoutId) this.database.prepare("UPDATE saas_checkout_sessions SET subscription_checkout_paid=1,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(row.company_id);
          this.#refreshAccess(row.company_id);
        }
        if(row&&["CHECKOUT_CANCELED","CHECKOUT_EXPIRED"].includes(payload.event)){
          if(row.setup_checkout_id===checkoutId&&!row.setup_paid)this.database.prepare("UPDATE saas_checkout_sessions SET setup_checkout_id=NULL,setup_checkout_url=NULL,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(row.company_id);
          if(row.subscription_checkout_id===checkoutId&&!row.subscription_checkout_paid)this.database.prepare("UPDATE saas_checkout_sessions SET subscription_checkout_id=NULL,subscription_checkout_url=NULL,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(row.company_id);
        }
      }
      const subscriptionId = payload.subscription?.id ?? payload.payment?.subscription;
      if (subscriptionId) {
        const externalReference=payload.subscription?.externalReference??payload.payment?.externalReference;
        const externalCompany=typeof externalReference==="string"?externalReference.match(/^ponto:subscription:(.+)$/)?.[1]:null;
        const company = this.database.prepare("SELECT id FROM companies WHERE billing_subscription_id=? OR id=?").get(subscriptionId,externalCompany??"__none__");
        if (company) this.#applySubscriptionEvent(company.id, payload, subscriptionId);
      }
      this.database.prepare("UPDATE saas_webhook_events SET processed_at=CURRENT_TIMESTAMP WHERE event_id=?").run(payload.id);
      return { duplicate: false };
    })();
  }

  createReferral(input) {
    const name=clean(input?.name,120),code=clean(input?.code,32).toUpperCase(),email=clean(input?.email,254).toLowerCase();
    const monthlyRate=Number(input?.monthlyCommissionRate),setupRate=Number(input?.setupCommissionRate);
    if (!name || !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code) || !Number.isFinite(monthlyRate)||monthlyRate<0||monthlyRate>100||!Number.isFinite(setupRate)||setupRate<0||setupRate>100) throw invalid("Confira o nome, o código e os percentuais do representante.");
    const id=randomUUID();
    this.database.prepare("INSERT INTO saas_referral_representatives (id,code,name,email,monthly_commission_rate,setup_commission_rate) VALUES (?,?,?,?,?,?)").run(id,code,name,email||null,monthlyRate,setupRate);
    return {id,code,name,email:email||null,monthlyCommissionRate:monthlyRate,setupCommissionRate:setupRate};
  }

  listReferrals() {
    return this.database.prepare("SELECT r.id,r.code,r.name,r.email,r.monthly_commission_rate AS monthlyCommissionRate,r.setup_commission_rate AS setupCommissionRate,r.active,COUNT(DISTINCT c.company_id) AS referredCompanies,COALESCE(SUM(c.amount),0) AS commissionTotal FROM saas_referral_representatives r LEFT JOIN saas_referral_commissions c ON c.representative_id=r.id GROUP BY r.id ORDER BY r.name COLLATE NOCASE").all();
  }

  async #createAsaasCheckout(body) {
    const result = await this.#asaas("/checkouts", { method: "POST", body });
    if (!result?.id || !(result.link ?? result.url)) throw unavailable("O provedor não retornou um link de pagamento válido.");
    return result;
  }

  async #asaas(path, { method = "GET", body } = {}) {
    const base = process.env.ASAAS_API_URL || "https://api-sandbox.asaas.com/v3";
    let response;
    try {
      response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
        method,
        headers: { access_token: process.env.ASAAS_API_KEY, accept: "application/json", "content-type": "application/json", "user-agent": "PontoERP/1.0" },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
      });
    } catch { throw unavailable("Não foi possível conectar ao Asaas. Tente novamente."); }
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw unavailable(json.errors?.[0]?.description || "O Asaas recusou a operação. Confira a configuração e os dados da conta.");
    return json;
  }

  #markSetupPaid(row, paymentId) {
    this.database.prepare("UPDATE saas_checkout_sessions SET setup_paid=1,setup_payment_id=?,updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(paymentId,row.company_id);
    this.database.prepare("UPDATE companies SET implementation_paid_at=COALESCE(implementation_paid_at,CURRENT_TIMESTAMP) WHERE id=?").run(row.company_id);
    this.#createCommission(row.company_id,"setup",Number(row.setup_amount),paymentId);
  }

  #createCommission(companyId, kind, base, paymentId) {
    const row=this.database.prepare("SELECT s.referral_code,s.setup_amount,s.monthly_amount,r.id,r.setup_commission_rate,r.monthly_commission_rate FROM saas_checkout_sessions s JOIN saas_referral_representatives r ON r.code=s.referral_code COLLATE NOCASE AND r.active=1 WHERE s.company_id=?").get(companyId);
    if (!row) return;
    const rate=Number(kind === "setup" ? row.setup_commission_rate : row.monthly_commission_rate);
    const amount=Math.round(base*rate)/100;
    this.database.prepare("INSERT OR IGNORE INTO saas_referral_commissions (id,company_id,representative_id,commission_type,base_amount,commission_rate,amount,payment_reference) VALUES (?,?,?,?,?,?,?,?)")
      .run(randomUUID(),companyId,row.id,kind,base,rate,amount,paymentId);
  }

  #refreshAccess(companyId) {
    const row=this.database.prepare("SELECT setup_paid,subscription_checkout_paid,first_subscription_payment_id FROM saas_checkout_sessions WHERE company_id=?").get(companyId);
    if (row?.setup_paid && row.subscription_checkout_paid && row.first_subscription_payment_id) this.database.prepare("UPDATE companies SET subscription_status='active',subscription_started_at=COALESCE(subscription_started_at,CURRENT_TIMESTAMP),canceled_at=NULL,retention_started_at=NULL,retention_deadline_at=NULL,data_purged_at=NULL WHERE id=? AND subscription_status<>'canceled'").run(companyId);
  }

  #applySubscriptionEvent(companyId,payload,subscriptionId) {
    const event=payload.event;
    if (event === "SUBSCRIPTION_CREATED") this.database.prepare("UPDATE companies SET billing_subscription_id=?,billing_provider='asaas' WHERE id=?").run(subscriptionId,companyId);
    if (event === "SUBSCRIPTION_DELETED") this.database.prepare("UPDATE companies SET subscription_status='canceled',canceled_at=CURRENT_TIMESTAMP,retention_started_at=CURRENT_TIMESTAMP,retention_deadline_at=datetime('now','+60 days') WHERE id=?").run(companyId);
    const payment=payload.payment;
    if (!payment) return;
    if (["PAYMENT_CONFIRMED","PAYMENT_RECEIVED"].includes(event)) {
      const session=this.database.prepare("SELECT * FROM saas_checkout_sessions WHERE company_id=?").get(companyId);
      const first=!session.first_subscription_payment_id;
      this.database.prepare("UPDATE saas_checkout_sessions SET first_subscription_payment_id=COALESCE(first_subscription_payment_id,?),updated_at=CURRENT_TIMESTAMP WHERE company_id=?").run(payment.id,companyId);
      if (first) this.#createCommission(companyId,"first_month",Number(session.monthly_amount),payment.id);
      this.#refreshAccess(companyId);
      this.database.prepare("UPDATE companies SET billing_payment_url=NULL WHERE id=?").run(companyId);
      if (payment.dueDate) this.database.prepare("UPDATE companies SET subscription_period_end=? WHERE id=?").run(payment.dueDate,companyId);
    } else if (event === "PAYMENT_OVERDUE") {
      this.database.prepare("UPDATE companies SET subscription_status='past_due',billing_payment_url=?,retention_started_at=COALESCE(retention_started_at,CURRENT_TIMESTAMP),retention_deadline_at=COALESCE(retention_deadline_at,datetime('now','+60 days')) WHERE id=?").run(payment.invoiceUrl??payment.bankSlipUrl??null,companyId);
    } else if (["PAYMENT_REFUNDED","PAYMENT_CHARGEBACK_REQUESTED","PAYMENT_RECEIVED_IN_CASH_UNDONE"].includes(event)) {
      this.database.prepare("UPDATE companies SET subscription_status='suspended',retention_started_at=COALESCE(retention_started_at,CURRENT_TIMESTAMP),retention_deadline_at=COALESCE(retention_deadline_at,datetime('now','+60 days')) WHERE id=?").run(companyId);
    }
  }
}

function tomorrow(){const d=new Date();d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;}
function clean(v,max){return typeof v==="string"?v.trim().slice(0,max):"";}
function secureEqual(actual,expected){if(typeof actual!=="string")return false;const a=Buffer.from(actual),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);}
function invalid(message){const e=new Error(message);e.status=400;return e;}
function missing(){const e=new Error("Registro não encontrado.");e.status=404;return e;}
function unauthorized(){const e=new Error("Webhook não autorizado.");e.status=401;return e;}
function unavailable(message){const e=new Error(message);e.status=503;return e;}
