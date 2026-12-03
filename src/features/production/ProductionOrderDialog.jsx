import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { api } from "../../lib/api-client.js";

export function ProductionOrderDialog({ order = null, onCreate, onClose }) {
  const editing = Boolean(order);
  const [products, setProducts] = useState([]);
  const [employees,setEmployees]=useState([]);const [assignedEmployeeId,setAssignedEmployeeId]=useState(order?.assignedEmployeeId ?? "");
  const [productId, setProductId] = useState(order?.productId ?? "");
  const [variants, setVariants] = useState([]);
  const [lines, setLines] = useState([{ variantId: "", quantity: "" }]);
  const [dueDate, setDueDate] = useState(order?.dueDate ?? "");
  const [priority, setPriority] = useState(order?.priority ?? "Normal");
  const [assigned, setAssigned] = useState(order?.assignedEmployeeId ? "" : (order?.assigned ?? ""));
  const [notes, setNotes] = useState(order?.notes ?? "");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!editing) {
      api("/products")
        .then(({ items }) => setProducts(items))
        .catch((loadError) => setError(loadError.message));
    }
    api("/employees").then(({items})=>setEmployees(items.filter(item=>item.active))).catch(()=>{});
  }, [editing]);
  useEffect(() => {
    if (editing || !productId) {
      setVariants([]);
      return;
    }
    api(`/products/${productId}/variants`)
      .then(({ items }) => {
        setVariants(items);
        setLines([{ variantId: "", quantity: "" }]);
      })
      .catch((loadError) => setError(loadError.message));
  }, [editing, productId]);
  const submit = (event) => {
    event.preventDefault();
    setError("");
    if (editing) {
      onCreate({
        dueDate: dueDate || null,
        priority,
        assigned,
        assignedEmployeeId: assignedEmployeeId || null,
        notes,
      });
      return;
    }
    onCreate({
      productId,
      dueDate: dueDate || null,
      priority,
      assigned,
      assignedEmployeeId:assignedEmployeeId||null,
      notes,
      lines: lines.map((line) => ({
        variantId: line.variantId,
        quantity: Number(line.quantity),
      })),
    });
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="dialog production-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="production-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">PRODUÇÃO</p>
            <h2 id="production-title">{editing ? `Editar ${order.id}` : "Nova ordem"}</h2>
            <p className="movement-balance">
              {editing ? `${order.product} · prazo, prioridade e responsável` : "A ordem usa a ficha técnica ativa do produto."}
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        <form onSubmit={submit}>
          <div className="form-grid">
            {!editing && (
              <label className="form-field customer-wide">
                <span>Produto</span>
                <select
                  value={productId}
                  onChange={(event) => setProductId(event.target.value)}
                  required
                >
                  <option value="">Selecione</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="form-field">
              <span>Responsável externo ou equipe</span>
              <input
                value={assigned}
                onChange={(event) => setAssigned(event.target.value)}
                maxLength={120}
              />
            </label>
            <label className="form-field"><span>Funcionário responsável</span><select value={assignedEmployeeId} onChange={e=>{setAssignedEmployeeId(e.target.value);if(e.target.value)setAssigned("")}}><option value="">Sem funcionário cadastrado</option>{employees.map(employee=><option key={employee.id} value={employee.id}>{employee.name}{employee.role?` · ${employee.role}`:""}</option>)}</select></label>
            <label className="form-field">
              <span>Previsão de entrega</span>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Prioridade</span>
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value)}
              >
                <option>Normal</option>
                <option>Alta</option>
              </select>
            </label>
            <label className="form-field customer-wide">
              <span>Observações</span>
              <textarea
                rows="2"
                maxLength="2000"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </div>
          {!editing && (
            <>
              <div className="purchase-lines-heading">
                <b>Grade da ordem</b>
                <button
                  type="button"
                  className="button button-outline"
                  disabled={!variants.length||(!assigned.trim()&&!assignedEmployeeId)}
                  onClick={() =>
                    setLines((current) => [
                      ...current,
                      { variantId: "", quantity: "" },
                    ])
                  }
                >
                  <Plus size={14} /> Adicionar variação
                </button>
              </div>
              {!productId ? (
                <p className="empty-state">Selecione um produto.</p>
              ) : !variants.length ? (
                <p className="empty-state">
                  Cadastre as variações do produto antes de abrir a ordem.
                </p>
              ) : (
                <div className="purchase-lines">
                  {lines.map((line, index) => (
                    <div className="purchase-line production-line" key={index}>
                      <label className="form-field">
                        <span>Variação</span>
                        <select
                          value={line.variantId}
                          onChange={(event) =>
                            setLines((current) =>
                              current.map((item, i) =>
                                i === index
                                  ? { ...item, variantId: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          required
                        >
                          <option value="">Selecione</option>
                          {variants
                            .filter(
                              (variant) =>
                                !lines.some(
                                  (item, i) =>
                                    i !== index && item.variantId === variant.id,
                                ),
                            )
                            .map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.sku} · {variant.color} · {variant.size}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="form-field">
                        <span>Quantidade de peças</span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={line.quantity}
                          onChange={(event) =>
                            setLines((current) =>
                              current.map((item, i) =>
                                i === index
                                  ? { ...item, quantity: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          required
                        />
                      </label>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          className="icon-button purchase-remove"
                          aria-label="Remover variação"
                          onClick={() =>
                            setLines((current) =>
                              current.filter((_, i) => i !== index),
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="dialog-actions">
            <span />
            {!editing && !products.length && <small>Cadastre um produto primeiro.</small>}
            <button
              type="button"
              className="button button-outline"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button
              className="button button-primary"
              disabled={!editing && !variants.length}
            >
              {editing ? "Salvar alterações" : "Criar ordem"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
