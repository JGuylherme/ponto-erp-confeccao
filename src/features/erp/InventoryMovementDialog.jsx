import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../../lib/api-client.js";

export function InventoryMovementDialog({ material, onSave, onClose }) {
  const [direction, setDirection] = useState("in");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [movements, setMovements] = useState([]);

  useEffect(() => {
    api(`/inventory/${material.id}/movements`)
      .then(({ items }) => setMovements(items))
      .catch(() => setMovements([]));
  }, [material.id]);

  const submit = (event) => {
    event.preventDefault();
    onSave({ direction, quantity: Number(quantity), reason, reference });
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
        aria-labelledby="movement-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">ESTOQUE</p>
            <h2 id="movement-title">Movimentar {material.name}</h2>
            <p className="movement-balance">
              Saldo disponível: {material.quantity} {material.unit}
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="form-field">
              <span>Operação</span>
              <select
                value={direction}
                onChange={(event) => setDirection(event.target.value)}
              >
                <option value="in">Entrada</option>
                <option value="out">Saída</option>
              </select>
            </label>
            <label className="form-field">
              <span>Quantidade ({material.unit})</span>
              <input
                type="number"
                min="0.001"
                step="any"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                required
                autoFocus
              />
            </label>
            <label className="form-field">
              <span>Motivo</span>
              <input
                type="text"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Ex.: recebimento de compra"
                maxLength={120}
                required
              />
            </label>
            <label className="form-field">
              <span>Documento de referência</span>
              <input
                type="text"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Opcional"
                maxLength={120}
              />
            </label>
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
              Registrar movimentação
            </button>
          </div>
        </form>
        <div className="movement-history">
          <h3>Movimentações recentes</h3>
          {movements.length ? (
            <ul>
              {movements.slice(0, 6).map((movement) => (
                <li key={movement.id}>
                  <span className={`movement-direction ${movement.direction}`}>
                    {movement.direction === "in" ? "Entrada" : "Saída"}
                  </span>
                  <b>
                    {movement.quantity} {material.unit}
                  </b>
                  <span>{movement.reason}</span>
                  <small>
                    {movement.userName ?? "Equipe"} · {date(movement.createdAt)}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">Nenhuma movimentação registrada.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function date(value) {
  const normalized = value.includes("T")
    ? value
    : `${value.replace(" ", "T")}Z`;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(normalized));
}
