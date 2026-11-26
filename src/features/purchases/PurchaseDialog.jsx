import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";

export function PurchaseDialog({ purchase, suppliers, materials, onSave, onClose }) {
  const [supplierId, setSupplierId] = useState(purchase?.supplierId ?? "");
  const [expectedDate, setExpectedDate] = useState(purchase?.expectedDate ?? "");
  const [dueDate, setDueDate] = useState(purchase?.dueDate ?? "");
  const [reference, setReference] = useState(purchase?.reference ?? "");
  const [lines, setLines] = useState(() =>
    purchase?.lines?.length
      ? purchase.lines.map((l) => ({
          materialId: l.materialId,
          quantity: String(l.quantity),
          unitCost: String(l.unitCost),
        }))
      : [{ materialId: "", quantity: "", unitCost: "" }],
  );
  const total = lines.reduce(
    (sum, line) =>
      sum + Number(line.quantity || 0) * Number(line.unitCost || 0),
    0,
  );

  const updateLine = (index, key, value) =>
    setLines((current) =>
      current.map((line, i) =>
        i === index ? { ...line, [key]: value } : line,
      ),
    );
  const submit = (event) => {
    event.preventDefault();
    onSave({
      supplierId,
      expectedDate: expectedDate || null,
      dueDate: dueDate || null,
      reference,
      lines: lines.map((line) => ({
        materialId: line.materialId,
        quantity: Number(line.quantity),
        unitCost: Number(line.unitCost),
      })),
    });
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="dialog purchase-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">COMPRAS</p>
            <h2 id="purchase-title">{purchase ? `Editar compra ${purchase.id}` : "Nova compra"}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        {!suppliers.length || !materials.length ? (
          <p className="empty-state">
            Cadastre ao menos um fornecedor e um insumo antes de registrar uma
            compra.
          </p>
        ) : (
          <form onSubmit={submit}>
            <div className="form-grid">
              <label className="form-field">
                <span>Fornecedor</span>
                <select
                  value={supplierId}
                  onChange={(event) => setSupplierId(event.target.value)}
                  required
                >
                  <option value="">Selecione</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Referência</span>
                <input
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Número do pedido do fornecedor"
                  maxLength={120}
                />
              </label>
              <label className="form-field">
                <span>Previsão de entrega</span>
                <input
                  type="date"
                  value={expectedDate}
                  onChange={(event) => setExpectedDate(event.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Vencimento da conta</span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </label>
            </div>
            <div className="purchase-lines-heading">
              <b>Insumos</b>
              <button
                type="button"
                className="button button-outline"
                onClick={() =>
                  setLines((current) => [
                    ...current,
                    { materialId: "", quantity: "", unitCost: "" },
                  ])
                }
              >
                <Plus size={14} /> Adicionar item
              </button>
            </div>
            <div className="purchase-lines">
              {lines.map((line, index) => (
                <div className="purchase-line" key={index}>
                  <label className="form-field">
                    <span>Insumo</span>
                    <select
                      value={line.materialId}
                      onChange={(event) =>
                        updateLine(index, "materialId", event.target.value)
                      }
                      required
                    >
                      <option value="">Selecione</option>
                      {materials.map((material) => (
                        <option key={material.id} value={material.id}>
                          {material.name} ({material.unit})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Quantidade</span>
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      value={line.quantity}
                      onChange={(event) =>
                        updateLine(index, "quantity", event.target.value)
                      }
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Custo unitário</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitCost}
                      onChange={(event) =>
                        updateLine(index, "unitCost", event.target.value)
                      }
                      required
                    />
                  </label>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      className="icon-button purchase-remove"
                      aria-label="Remover item"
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
            <div className="purchase-total">
              <span>Total calculado</span>
              <b>
                {new Intl.NumberFormat("pt-BR", {
                  style: "currency",
                  currency: "BRL",
                }).format(total)}
              </b>
            </div>
            <div className="dialog-actions">
              <span />
              <button
                type="button"
                className="button button-outline"
                onClick={onClose}
              >
                Cancelar
              </button>
              <button type="submit" className="button button-primary">
                Salvar rascunho
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
