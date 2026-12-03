import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCw, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api-client.js";

const ENTITY_LABELS = {
  company: "Empresa",
  user: "Usuário",
  customer: "Cliente",
  product: "Produto",
  product_variant: "Variação",
  product_recipe: "Ficha técnica",
  material: "Matéria-prima",
  purchase: "Compra",
  production_order: "Ordem de produção",
  sales_order: "Pedido de venda",
  facade_batch: "Facção",
  financial_entry: "Financeiro",
  supplier: "Fornecedor",
};

const dateTime = (value) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(
        new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`),
      )
    : "—";

export function AuditPage({ query = "" }) {
  const [items, setItems] = useState([]);
  const [entityFilter, setEntityFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api("/audit");
      setItems(res.items ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const entities = useMemo(
    () => Array.from(new Set(items.map((item) => item.entity).filter(Boolean))).sort(),
    [items],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (entityFilter !== "all" && item.entity !== entityFilter) return false;
      if (!q) return true;
      return [item.action, item.entity, item.entity_id, item.user_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [items, entityFilter, query]);

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Auditoria</h1>
          <p className="page-description">Registro recente de ações operacionais e de segurança da confecção.</p>
        </div>
        <button className="button button-outline" onClick={load}>
          <RotateCw size={15} /> Atualizar
        </button>
      </section>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <section className="panel data-panel">
        <div className="data-toolbar">
          <div className="data-count">
            <ShieldCheck size={16} /> <b>{filtered.length}</b> eventos
          </div>
          <div className="data-controls">
            <label className="form-field">
              <span>Módulo</span>
              <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}>
                <option value="all">Todos</option>
                {entities.map((entity) => (
                  <option key={entity} value={entity}>
                    {ENTITY_LABELS[entity] ?? entity}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Data e hora</th>
                <th>Usuário</th>
                <th>Módulo</th>
                <th>Ação</th>
                <th>Registro</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id}>
                  <td className="cell-muted">{dateTime(item.created_at)}</td>
                  <td>{item.user_name || "Sistema"}</td>
                  <td>{ENTITY_LABELS[item.entity] ?? item.entity}</td>
                  <td><code>{item.action}</code></td>
                  <td className="cell-muted">{item.entity_id || "—"}</td>
                </tr>
              ))}
              {!loading && !filtered.length && (
                <tr>
                  <td colSpan="5" className="empty-state">
                    Nenhum evento de auditoria encontrado.
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan="5" className="empty-state">
                    Carregando auditoria…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
