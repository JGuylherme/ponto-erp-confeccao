import { useEffect, useState } from "react";
import { api } from "../../lib/api-client.js";

export function SupportPage({ user, onNotify, legalConfig }) {
  const [tickets, setTickets] = useState([]);
  const [requests, setRequests] = useState([]);
  const [tables, setTables] = useState([]);
  const [selected, setSelected] = useState(null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [type, setType] = useState("access");
  const [details, setDetails] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);

  async function load() {
    try {
      const [ticketData, privacyData, catalog, billing] = await Promise.all([
        api("/support/tickets"),
        api("/support/privacy-requests"),
        user.role === "owner"
          ? api("/account/export/catalog")
          : Promise.resolve({ items: [] }),
        api("/billing/status"),
      ]);
      setTickets(ticketData.items);
      setRequests(privacyData.items);
      setTables(catalog.items);
      setStatus(billing.item);
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function createTicket(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/support/tickets", {
        method: "POST",
        body: JSON.stringify({ subject, message }),
      });
      setSubject("");
      setMessage("");
      onNotify("Chamado enviado ao suporte.");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function createRequest(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/support/privacy-requests", {
        method: "POST",
        body: JSON.stringify({ type, details }),
      });
      setDetails("");
      onNotify("Solicitação registrada.");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function openTicket(id) {
    try {
      setSelected((await api(`/support/tickets/${id}`)).item);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function sendReply(event) {
    event.preventDefault();
    if (!selected) return;
    try {
      const result = await api(`/support/tickets/${selected.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: reply }),
      });
      setSelected(result.item);
      setReply("");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const download = (path) => {
    const anchor = document.createElement("a");
    anchor.href = path;
    anchor.click();
  };
  const deadline = status?.retentionDeadline;

  return (
    <div className="support-user-page">
      <section className="page-heading">
        <div>
          <h1>Suporte e dados</h1>
          <p className="page-description">
            Atendimento da conta {user.companyName} e controle dos seus dados.
          </p>
        </div>
      </section>

      {error && (
        <div className="inline-error" role="alert">
          {error}
          <button onClick={() => setError("")}>Fechar</button>
        </div>
      )}

      {status && status.status !== "active" && (
        <section className="support-retention">
          <b>Acesso temporário para exportar seus dados</b>
          <p>
            Esta conta está {status.status}. Os dados operacionais ficam
            disponíveis até{" "}
            {deadline
              ? new Date(deadline).toLocaleString("pt-BR")
              : "60 dias após o cancelamento ou início da inadimplência"}
            . A regularização do pagamento antes do descarte restaura o acesso
            operacional.
          </p>
        </section>
      )}

      <div className="support-user-grid">
        <section className="panel data-panel support-user-card">
          <h2>Exportar dados</h2>
          <p>
            Baixe uma cópia dos registros da confecção. Credenciais e senhas
            nunca são incluídas.
          </p>
          {user.role === "owner" ? (
            <>
              <button
                className="button button-primary"
                onClick={() => download("/api/account/export.json")}
              >
                Baixar exportação JSON completa
              </button>
              <h3>CSV por tabela</h3>
              <div className="export-links">
                {tables.map((table) => (
                  <button
                    className="button button-outline export-link"
                    key={table.table}
                    onClick={() =>
                      download(
                        `/api/account/export.csv?table=${encodeURIComponent(table.table)}`,
                      )
                    }
                  >
                    {label(table.table)}
                    <small>{table.rows}</small>
                  </button>
                ))}
              </div>
              <small className="support-note">
                Os CSVs contêm apenas os dados desta confecção. Arquivos
                anexados são incluídos como base64 na exportação JSON.
              </small>
            </>
          ) : (
            <p>
              A exportação completa fica disponível para a pessoa proprietária
              da conta.
            </p>
          )}
        </section>

        <section className="panel data-panel support-user-card">
          <h2>Abrir chamado</h2>
          <form className="support-user-form" onSubmit={createTicket}>
            <label className="form-field">
              <span>Assunto</span>
              <input
                maxLength="160"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                required
              />
            </label>
            <label className="form-field">
              <span>Descreva como podemos ajudar</span>
              <textarea
                maxLength="10000"
                rows="4"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                required
              />
            </label>
            <button className="button button-primary" disabled={busy}>
              Enviar chamado
            </button>
          </form>

          <h3>Seus chamados</h3>
          <div className="user-ticket-list">
            {tickets.map((ticket) => (
              <button
                className={`button button-outline ticket-item ${
                  selected?.id === ticket.id ? "selected" : ""
                }`}
                key={ticket.id}
                onClick={() => openTicket(ticket.id)}
              >
                <b>{ticket.subject}</b>
                <span>
                  {ticket.status} ·{" "}
                  {new Date(ticket.updatedAt).toLocaleDateString("pt-BR")}
                </span>
              </button>
            ))}
            {!tickets.length && <p>Nenhum chamado aberto.</p>}
          </div>

          {selected && (
            <div className="user-ticket-detail">
              <h3>{selected.subject}</h3>
              {selected.messages?.map((item, index) => (
                <p key={index}>
                  <b>
                    {item.authorType === "support" ? "Suporte" : "Você"}
                  </b>
                  <br />
                  {item.body}
                </p>
              ))}
              <form className="support-user-form" onSubmit={sendReply}>
                <label className="form-field">
                  <span>Responder ao suporte</span>
                  <textarea
                    rows="2"
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                    required
                  />
                </label>
                <button className="button button-outline">Responder</button>
              </form>
            </div>
          )}
        </section>

        <section className="panel data-panel support-user-card">
          <h2>Solicitações de privacidade</h2>
          <p>
            Registre pedidos de acesso, correção, exportação ou eliminação de
            dados pessoais. A equipe acompanha a conclusão por aqui.
          </p>
          <form className="support-user-form" onSubmit={createRequest}>
            <label className="form-field">
              <span>Tipo</span>
              <select
                value={type}
                onChange={(event) => setType(event.target.value)}
              >
                <option value="access">Acesso ou confirmação</option>
                <option value="correction">Correção</option>
                <option value="export">Exportação</option>
                <option value="deletion">Eliminação</option>
                <option value="other">Outro direito</option>
              </select>
            </label>
            <label className="form-field">
              <span>Detalhes</span>
              <textarea
                rows="3"
                maxLength="4000"
                value={details}
                onChange={(event) => setDetails(event.target.value)}
              />
            </label>
            <button className="button button-primary" disabled={busy}>
              Registrar solicitação
            </button>
          </form>
          <div className="user-ticket-list">
            {requests.map((request) => (
              <article key={request.id}>
                <b>{label(request.type)}</b>
                <span>
                  {request.status} ·{" "}
                  {new Date(request.createdAt).toLocaleDateString("pt-BR")}
                </span>
                {request.resolution && <p>{request.resolution}</p>}
              </article>
            ))}
            {!requests.length && <p>Nenhuma solicitação registrada.</p>}
          </div>
        </section>

        <section className="panel data-panel support-user-card">
          <h2>Prazo de retenção</h2>
          <p>
            Em cancelamento ou inadimplência, os dados operacionais ficam
            retidos por 60 dias corridos. Durante esse prazo, o titular da conta
            pode acessar as exportações JSON e CSV. No fim do prazo, os dados
            operacionais e anexos são eliminados ou anonimizados. Registros
            mínimos de cobrança, aceite e auditoria podem permanecer pelo tempo
            exigido por lei ou necessário ao exercício regular de direitos.
          </p>
          <p>
            Quando houver restauração da assinatura antes da eliminação, o prazo
            é cancelado. Cópias de segurança protegidas podem permanecer por até
            14 dias adicionais, conforme a rotação técnica dos backups.
          </p>
          <p>
            Solicitações de eliminação são analisadas considerando as hipóteses
            legais de conservação previstas na LGPD.
          </p>
        </section>

        <section className="panel data-panel support-user-card">
          <h2>Atendimento e indisponibilidade</h2>
          <p>
            Portal autenticado: chamados de operação, dúvidas e falhas de
            cobrança. Horário:{" "}
            {legalConfig?.supportHours ||
              "dias úteis, em horário comercial (horário de Brasília)"}.
          </p>
          <p>
            E-mail de suporte:{" "}
            {legalConfig?.supportEmail ? (
              <a href={`mailto:${legalConfig.supportEmail}`}>
                {legalConfig.supportEmail}
              </a>
            ) : (
              "a configurar pelo operador"
            )}
            . Incidentes de segurança:{" "}
            {legalConfig?.incidentEmail ? (
              <a href={`mailto:${legalConfig.incidentEmail}`}>
                {legalConfig.incidentEmail}
              </a>
            ) : (
              "canal a configurar pelo operador"
            )}
            .
          </p>
          <p>
            Em indisponibilidade, informe horário, telas afetadas e impacto no
            chamado. Não inclua senhas, dados de cartão ou dados pessoais
            desnecessários.
          </p>
        </section>
      </div>
    </div>
  );
}

function label(value) {
  return String(value || "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
