import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, RotateCw, X } from "lucide-react";
import { api } from "../../lib/api-client.js";
import { PolicyDialog } from "../auth/PolicyDialog.jsx";

const money = (value) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(value || 0));

const statusLabels = {
  active: "Ativa",
  pending_payment: "Pendente",
  past_due: "Em atraso",
  canceled: "Cancelada",
  suspended: "Suspensa",
};

export function PlansPage({ onNotify, onActivated, legalConfig }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [policy, setPolicy] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const { item } = await api("/billing/status");
      setState(item);
      if (item.status === "active") onActivated?.();
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [onActivated]);

  useEffect(() => {
    load();
  }, [load]);

  const checkout = async () => {
    setLoading(true);
    setError("");
    try {
      const { item } = await api("/billing/checkout", { method: "POST" });
      setState(item);
    } catch (checkoutError) {
      setError(checkoutError.message);
    } finally {
      setLoading(false);
    }
  };

  const simulate = async (kind) => {
    setLoading(true);
    try {
      const { item } = await api("/billing/dev/activate", {
        method: "POST",
        body: JSON.stringify({ kind }),
      });
      setState(item);
      onNotify?.(
        item.status === "active"
          ? "Assinatura ativada no ambiente de desenvolvimento."
          : "Pagamento de teste registrado.",
      );
      if (item.status === "active") onActivated?.();
    } catch (simulationError) {
      setError(simulationError.message);
    } finally {
      setLoading(false);
    }
  };

  const cancel = async () => {
    if (
      !window.confirm(
        "Cancelar a assinatura e impedir novas cobranças mensais?",
      )
    ) {
      return;
    }
    setLoading(true);
    try {
      const { item } = await api("/billing/cancel", { method: "POST" });
      setState(item);
      onNotify?.("Assinatura cancelada.");
    } catch (cancelError) {
      setError(cancelError.message);
    } finally {
      setLoading(false);
    }
  };

  const active = state?.status === "active";
  const plans = legalConfig?.plans ?? (state?.plan ? [state.plan] : []);
  const subscriptionDescription = active
    ? `Plano ativo${state.periodEnd ? ` até ${state.periodEnd}` : ""}.`
    : state?.status === "past_due"
      ? "Pagamento vencido. Regularize a assinatura para restaurar o acesso."
      : state?.status === "canceled"
        ? "Assinatura cancelada. Gere um novo checkout para reativar."
        : "Acesso pendente até a confirmação dos pagamentos da implantação e da primeira mensalidade.";

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Plano e assinatura</h1>
          <p className="page-description">
            Consulte valores, pagamentos e situação do acesso da sua confecção.
          </p>
        </div>
        <button className="button button-outline" onClick={load}>
          <RotateCw size={15} />
          Atualizar
        </button>
      </section>

      {state && (
        <section
          className={`panel subscription-status ${
            active ? "subscription-active" : "subscription-pending"
          }`}
          aria-labelledby="subscription-heading"
        >
          <div className="subscription-summary">
            <p className="eyebrow">ASSINATURA DA EMPRESA</p>
            <div className="subscription-title">
              <h2 id="subscription-heading">{state.plan.name}</h2>
              <p className="subscription-price">
                <strong>{money(state.plan.monthly)}</strong>
                <span>/ mês</span>
              </p>
            </div>
            <p className="subscription-description">
              {subscriptionDescription}
            </p>
            <div className="subscription-facts">
              <div>
                <span>Implantação</span>
                <b>
                  {money(state.plan.setup)}
                  {state.implementationPaidAt ? " · paga" : " · pagamento único"}
                </b>
              </div>
              <div>
                <span>Situação</span>
                <b>{statusLabels[state.status] ?? state.status}</b>
              </div>
            </div>
            {state.paymentUrl && (
              <a
                className="button button-primary"
                href={state.paymentUrl}
                target="_blank"
                rel="noreferrer"
              >
                Regularizar cobrança
                <ExternalLink size={14} />
              </a>
            )}
          </div>
          {active && (
            <button
              className="button button-outline subscription-cancel"
              disabled={loading}
              onClick={cancel}
            >
              <X size={15} />
              Cancelar assinatura
            </button>
          )}
        </section>
      )}

      <section className="plan-grid" aria-label="Planos disponíveis">
        {plans.map((plan) => (
          <article
            className={`panel plan-card ${
              plan.code === state?.planCode ? "plan-featured" : ""
            }`}
            key={plan.code}
          >
            <p className="eyebrow">{plan.audience}</p>
            <h2>{plan.name}</h2>
            <p className="plan-price">
              <strong>{money(plan.monthly)}</strong>
              <span>/ mês</span>
            </p>
            <p className="plan-setup">
              Implantação única: <b>{money(plan.setup)}</b>
            </p>
            <ul className="plan-features">
              {plan.features?.map((feature) => (
                <li key={feature}>
                  <Check size={14} aria-hidden="true" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            {plan.code === state?.planCode && (
              <span className="plan-current">Plano selecionado</span>
            )}
          </article>
        ))}
      </section>

      {!active && state && (
        <section className="panel checkout-panel">
          <div>
            <h2>Ativar acesso</h2>
            <p>
              O checkout protegido do Asaas recebe o pagamento inicial da
              implantação e a autorização da mensalidade recorrente.
            </p>
          </div>
          {state.mode === "development" ? (
            <div className="checkout-actions">
              <p className="checkout-note">
                Modo local de demonstração: nenhuma cobrança real será feita.
              </p>
              <button
                className="button button-outline"
                disabled={loading || state.checkout?.setupPaid}
                onClick={() => simulate("setup")}
              >
                1. Simular implantação paga
              </button>
              <button
                className="button button-primary"
                disabled={loading || state.checkout?.subscriptionCheckoutPaid}
                onClick={() => simulate("subscription")}
              >
                2. Simular primeira mensalidade
              </button>
            </div>
          ) : (
            <div className="checkout-actions">
              {!state.checkout?.setupPaid && state.checkout?.setupUrl && (
                <a
                  className="button button-outline"
                  href={state.checkout.setupUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Pagar implantação
                  <ExternalLink size={14} />
                </a>
              )}
              {!state.checkout?.subscriptionCheckoutPaid &&
                state.checkout?.subscriptionUrl && (
                  <a
                    className="button button-primary"
                    href={state.checkout.subscriptionUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Assinar mensalidade
                    <ExternalLink size={14} />
                  </a>
                )}
              <button
                className="button button-outline"
                disabled={loading}
                onClick={checkout}
              >
                {loading
                  ? "Preparando checkout…"
                  : state.checkout?.setupUrl || state.checkout?.subscriptionUrl
                    ? "Atualizar situação"
                    : "Gerar links de pagamento"}
              </button>
            </div>
          )}
        </section>
      )}

      {state?.mode === "unconfigured" && (
        <div className="inline-error" role="status">
          Checkout indisponível: o operador precisa configurar a chave do Asaas
          e a URL pública HTTPS.
        </div>
      )}
      {error && (
        <div className="inline-error" role="alert">
          {error}
          <button onClick={checkout}>Tentar novamente</button>
        </div>
      )}

      <section className="panel plan-notes">
        <h2>Condições do serviço</h2>
        <p>
          <b>Personalizações:</b> escopo e valor sob negociação, com aprovação
          prévia da proposta.
        </p>
        <p>
          <b>Representantes do Ponto:</b> comissões sobre implantação e primeira
          mensalidade são registradas quando o pagamento confirma; os
          percentuais são configurados por código de representante.
        </p>
        <p>
          <b>Uso em celular:</b> sistema web responsivo. Aplicativo nativo não
          faz parte desta versão.
        </p>
        <p>
          <b>Documentos fiscais:</b> emissão NF-e, NFC-e e NFS-e ainda não está
          disponível.
        </p>
        <p>
          <button className="text-button" onClick={() => setPolicy("privacy")}>
            Política de Privacidade
          </button>
          {" · "}
          <button className="text-button" onClick={() => setPolicy("terms")}>
            Termos de Uso
          </button>
        </p>
        <small>
          Operador: {legalConfig?.legalName || "dados legais pendentes"} ·{" "}
          {legalConfig?.privacyEmail || "contato de privacidade pendente"}
        </small>
      </section>

      {policy && (
        <PolicyDialog
          kind={policy}
          config={legalConfig}
          onClose={() => setPolicy(null)}
        />
      )}
    </>
  );
}
