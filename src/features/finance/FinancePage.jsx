import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { api } from "../../lib/api-client.js";
import { StatusPill } from "../../components/ui/StatusPill.jsx";
import { PaymentDialog } from "./PaymentDialog.jsx";

const money = (value) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(value || 0),
  );
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(
        new Date(`${value}T12:00:00`),
      )
    : "—";

export function FinancePage({ onNotify, onChanged }) {
  const [type, setType] = useState("payable");
  const [items, setItems] = useState([]);
  const [projected, setProjected] = useState([]);
  const [payment, setPayment] = useState(null);
  const [entryDialog, setEntryDialog] = useState(null);
  const [history, setHistory] = useState({});
  const [error, setError] = useState("");
  const [page,setPage]=useState(1);const [pageMeta,setPageMeta]=useState({page:1,pageSize:25,total:0,summary:{openCount:0,outstanding:0,overdue:0,paid:0}});

  const load = useCallback(async () => {
    setError("");
    try {
      if (type === "projected") {
        const result = await api("/finance/cashflow/projected");
        setProjected(result.items ?? []);
        return;
      }
      const result=await api(`/finance/${type}?page=${page}&pageSize=25`);
      setItems(result.items);setPageMeta(result);
      setHistory({});
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [type,page]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const refresh = () => load();
    window.addEventListener("erp:refresh", refresh);
    return () => window.removeEventListener("erp:refresh", refresh);
  }, [load]);

  const savePayment = async (values) => {
    try {
      await api(`/finance/${payment.id}/payments`, {
        method: "POST",
        body: JSON.stringify(values),
      });
      setPayment(null);
      await load();
      onChanged?.();
      onNotify("Pagamento registrado.");
    } catch (saveError) {
      onNotify(saveError.message);
    }
  };

  const toggleHistory = async (entryId) => {
    if (history[entryId])
      return setHistory((current) => ({ ...current, [entryId]: null }));
    try {
      const { items: rows } = await api(`/finance/${entryId}/payments`);
      setHistory((current) => ({ ...current, [entryId]: rows }));
    } catch (loadError) {
      onNotify(loadError.message);
    }
  };

  const saveEntry = async (values) => {
    try {
      const editing = Boolean(entryDialog?.entry);
      await api(editing ? `/finance/${entryDialog.entry.id}` : "/finance", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(values),
      });
      setEntryDialog(null);
      await load();
      onChanged?.();
      onNotify(editing ? "Lançamento atualizado." : "Lançamento registrado.");
    } catch (saveError) {
      onNotify(saveError.message);
    }
  };

  const removeEntry = async (entry) => {
    if (!window.confirm(`Excluir o lançamento "${entry.description}"?`)) return;
    try {
      await api(`/finance/${entry.id}`, { method: "DELETE" });
      await load();
      onChanged?.();
      onNotify("Lançamento excluído.");
    } catch (removeError) {
      onNotify(removeError.message);
    }
  };

  const outstanding = items.reduce(
    (sum, item) => sum + Number(item.balance),
    0,
  );
  const overdue = items
    .filter((item) => item.status === "Atrasado")
    .reduce((sum, item) => sum + Number(item.balance), 0);
  const paid = items.reduce((sum, item) => sum + Number(item.paidAmount), 0);

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Financeiro</h1>
          <p className="page-description">
            Contas ligadas às compras, vendas, facções e despesas avulsas.
          </p>
        </div>
        <button className="button button-primary" onClick={() => setEntryDialog({ entry: null })}>
          <Plus size={16} /> Novo lançamento
        </button>
      </section>
      <div className="finance-tabs" role="tablist" aria-label="Tipo de conta">
        <button
          role="tab"
          aria-selected={type === "payable"}
          className={type === "payable" ? "active" : ""}
          onClick={() => {setPage(1);setType("payable")}}
        >
          Contas a pagar
        </button>
        <button
          role="tab"
          aria-selected={type === "receivable"}
          className={type === "receivable" ? "active" : ""}
          onClick={() => {setPage(1);setType("receivable")}}
        >
          Contas a receber
        </button>
        <button
          role="tab"
          aria-selected={type === "projected"}
          className={type === "projected" ? "active" : ""}
          onClick={() => setType("projected")}
        >
          Fluxo projetado
        </button>
      </div>
      {type === "projected" ? (
        <section className="panel data-panel">
          <div className="data-toolbar">
            <b>Fluxo de caixa projetado (títulos em aberto por vencimento)</b>
            <span className="cell-muted">{projected.length} meses</span>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Mês</th>
                  <th>A receber</th>
                  <th>A pagar</th>
                  <th>Saldo do mês</th>
                  <th>Saldo acumulado</th>
                </tr>
              </thead>
              <tbody>
                {projected.map((row) => (
                  <tr key={row.period}>
                    <td><b>{row.period}</b></td>
                    <td>{money(row.receivable)}</td>
                    <td>{money(row.payable)}</td>
                    <td><b className={row.net >= 0 ? "cell-profit" : ""}>{money(row.net)}</b></td>
                    <td><b>{money(row.cumulative)}</b></td>
                  </tr>
                ))}
                {!projected.length && (
                  <tr><td className="empty-state" colSpan="5">Nenhum título em aberto para projeção.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <>
      <section className="report-kpis finance-kpis">
        <article className="panel report-kpi">
          <span>Saldo em aberto</span>
          <b>{money(pageMeta.summary?.outstanding??outstanding)}</b>
          <small>
            {pageMeta.summary?.openCount??items.filter((item) => item.balance > 0).length} lançamentos
          </small>
        </article>
        <article className="panel report-kpi">
          <span>Vencido</span>
          <b>{money(pageMeta.summary?.overdue??overdue)}</b>
          <small>Saldo com vencimento anterior a hoje</small>
        </article>
        <article className="panel report-kpi">
          <span>Já pago</span>
          <b>{money(pageMeta.summary?.paid??paid)}</b>
          <small>Pagamentos parciais e totais</small>
        </article>
      </section>
      {error && (
        <div className="inline-error" role="alert">
          {error} <button onClick={load}>Tentar de novo</button>
        </div>
      )}
      <section className="panel data-panel">
        <div className="data-toolbar">
          <b>{type === "payable" ? "Contas a pagar" : "Contas a receber"}</b>
          <span className="cell-muted">{pageMeta.total} registros</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Vencimento</th>
                <th>Valor</th>
                <th>Pago</th>
                <th>Saldo</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((entry) => (
                <FinanceRow
                  key={entry.id}
                  entry={entry}
                  type={type}
                  payments={history[entry.id]}
                  onPay={() => setPayment(entry)}
                  onHistory={() => toggleHistory(entry.id)}
                  onEdit={() => setEntryDialog({ entry })}
                  onDelete={() => removeEntry(entry)}
                />
              ))}
              {!items.length && (
                <tr>
                  <td className="empty-state" colSpan="7">
                    {type === "payable"
                      ? "As contas a pagar serão criadas ao aprovar uma compra."
                      : "As contas a receber serão criadas quando um pedido for integrado ao faturamento."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-bottom"><span>{pageMeta.total===0?"Nenhum lançamento":`Exibindo ${(page-1)*pageMeta.pageSize+1}–${Math.min(page*pageMeta.pageSize,pageMeta.total)} de ${pageMeta.total}`}</span><div><button className="icon-button" disabled={page<=1} onClick={()=>setPage(value=>value-1)} aria-label="Página anterior"><ChevronLeft size={16}/></button><span>Página {page} de {Math.max(1,Math.ceil(pageMeta.total/pageMeta.pageSize))}</span><button className="icon-button" disabled={page>=Math.ceil(pageMeta.total/pageMeta.pageSize)} onClick={()=>setPage(value=>value+1)} aria-label="Próxima página"><ChevronRight size={16}/></button></div></div>
      </section>
      </>
      )}
      {payment && (
        <PaymentDialog
          entry={payment}
          onSave={savePayment}
          onClose={() => setPayment(null)}
        />
      )}
      {entryDialog && (
        <FinancialEntryDialog
          entry={entryDialog.entry}
          defaultType={type === "receivable" ? "receivable" : "payable"}
          onSave={saveEntry}
          onClose={() => setEntryDialog(null)}
        />
      )}
    </>
  );
}

function FinancialEntryDialog({ entry, defaultType, onSave, onClose }) {
  const [entryType, setEntryType] = useState(entry?.type ?? defaultType);
  const [description, setDescription] = useState(entry?.description ?? "");
  const [category, setCategory] = useState(entry?.category ?? "Outros");
  const [amount, setAmount] = useState(entry ? String(entry.amount) : "");
  const [dueDate, setDueDate] = useState(entry?.dueDate ?? new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const submit = (event) => {
    event.preventDefault();
    onSave({
      type: entryType,
      description,
      category,
      amount: entry?.relatedType === "manual" || !entry ? Number(amount) : undefined,
      dueDate,
      notes,
    });
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="dialog" role="dialog" aria-modal="true">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">FINANCEIRO</p>
            <h2>{entry ? "Editar lançamento" : "Novo lançamento manual"}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            {!entry && (
              <label className="form-field">
                <span>Tipo</span>
                <select value={entryType} onChange={(e) => setEntryType(e.target.value)}>
                  <option value="payable">Conta a pagar</option>
                  <option value="receivable">Conta a receber</option>
                </select>
              </label>
            )}
            <label className="form-field">
              <span>Categoria</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {["Aluguel", "Energia / Água", "Folha de pagamento", "Impostos", "Manutenção", "Fornecedores", "Vendas", "Outros"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="form-field customer-wide">
              <span>Descrição</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={160} required />
            </label>
            <label className="form-field">
              <span>Valor (R$)</span>
              <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={Boolean(entry && entry.relatedType !== "manual")} required />
            </label>
            <label className="form-field">
              <span>Vencimento</span>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
            </label>
            <label className="form-field customer-wide">
              <span>Observações</span>
              <textarea rows="2" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
          <div className="dialog-actions">
            <span />
            <button type="button" className="button button-outline" onClick={onClose}>Cancelar</button>
            <button type="submit" className="button button-primary">Salvar</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function FinanceRow({ entry, type, payments, onPay, onHistory, onEdit, onDelete }) {
  return (
    <>
      <tr>
        <td>
          <b className="cell-primary">{entry.description}</b>
        </td>
        <td className="cell-muted">{date(entry.dueDate)}</td>
        <td>{money(entry.amount)}</td>
        <td>{money(entry.paidAmount)}</td>
        <td>
          <b className="cell-money">{money(entry.balance)}</b>
        </td>
        <td>
          <StatusPill
            tone={
              entry.status === "Pago"
                ? "success"
                : entry.status === "Atrasado"
                  ? "danger"
                  : "warning"
            }
          >
            {entry.status}
          </StatusPill>
        </td>
        <td className="row-actions finance-actions">
          {entry.balance > 0 && (
            <button className="row-edit" onClick={onPay}>
              {type === "payable"
                ? "Registrar pagamento"
                : "Registrar recebimento"}
            </button>
          )}
          <button className="row-edit" onClick={onHistory}>
            Histórico
          </button>
          {entry.relatedType === "manual" && (
            <button className="row-edit" onClick={onEdit}>Editar</button>
          )}
          {entry.relatedType === "manual" && entry.paidAmount === 0 && (
            <button className="icon-button" onClick={onDelete} aria-label="Excluir lançamento" title="Excluir">
              <Trash2 size={14} />
            </button>
          )}
        </td>
      </tr>
      {payments && (
        <tr>
          <td colSpan="7" className="finance-history-cell">
            {payments.length
              ? payments.map((item) => (
                  <span key={item.id}>
                    {date(item.paidAt)} · {money(item.amount)} · {item.method} ·{" "}
                    {item.userName ?? "Equipe"}
                  </span>
                ))
              : "Nenhum pagamento registrado."}
          </td>
        </tr>
      )}
    </>
  );
}
