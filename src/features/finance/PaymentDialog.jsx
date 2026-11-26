import { useState } from "react";
import { X } from "lucide-react";

export function PaymentDialog({ entry, onSave, onClose }) {
  const [amount, setAmount] = useState(String(entry.balance));
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState("Transferência");
  const submit = (event) => {
    event.preventDefault();
    onSave({ amount: Number(amount), paidAt, method });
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
        aria-labelledby="payment-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">FINANCEIRO</p>
            <h2 id="payment-title">
              {entry.type === "payable"
                ? "Registrar pagamento"
                : "Registrar recebimento"}
            </h2>
            <p className="movement-balance">
              Saldo pendente:{" "}
              {new Intl.NumberFormat("pt-BR", {
                style: "currency",
                currency: "BRL",
              }).format(entry.balance)}
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="form-field">
              <span>Valor</span>
              <input
                type="number"
                min="0.01"
                max={entry.balance}
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
            </label>
            <label className="form-field">
              <span>Data</span>
              <input
                type="date"
                value={paidAt}
                onChange={(event) => setPaidAt(event.target.value)}
                required
              />
            </label>
            <label className="form-field">
              <span>Forma</span>
              <select
                value={method}
                onChange={(event) => setMethod(event.target.value)}
              >
                <option>Transferência</option>
                <option>PIX</option>
                <option>Boleto</option>
                <option>Cartão</option>
                <option>Dinheiro</option>
                <option>Outro</option>
              </select>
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
            <button className="button button-primary">Salvar lançamento</button>
          </div>
        </form>
      </section>
    </div>
  );
}
