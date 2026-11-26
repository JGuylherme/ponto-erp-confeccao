import { useState } from "react";
import { X } from "lucide-react";

export function ReceivePurchaseDialog({ purchase, onReceive, onClose }) {
  const pending = purchase.lines.filter(
    (line) => line.quantity > line.receivedQuantity,
  );
  const [quantities, setQuantities] = useState(() =>
    Object.fromEntries(
      pending.map((line) => [
        line.id,
        String(line.quantity - line.receivedQuantity),
      ]),
    ),
  );
  const submit = (event) => {
    event.preventDefault();
    onReceive(
      pending
        .map((line) => ({
          lineId: line.id,
          quantity: Number(quantities[line.id] || 0),
        }))
        .filter((line) => line.quantity > 0),
    );
  };
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receive-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">RECEBIMENTO</p>
            <h2 id="receive-title">Compra {purchase.id}</h2>
            <p className="movement-balance">
              Informe o que chegou. O saldo será somado ao estoque.
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="receive-lines">
            {pending.map((line) => (
              <label className="receive-line form-field" key={line.id}>
                <span>
                  {line.material} · faltam{" "}
                  {line.quantity - line.receivedQuantity} {line.unit}
                </span>
                <input
                  type="number"
                  min="0"
                  max={line.quantity - line.receivedQuantity}
                  step="any"
                  value={quantities[line.id]}
                  onChange={(event) =>
                    setQuantities((current) => ({
                      ...current,
                      [line.id]: event.target.value,
                    }))
                  }
                />
              </label>
            ))}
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
              Registrar recebimento
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
