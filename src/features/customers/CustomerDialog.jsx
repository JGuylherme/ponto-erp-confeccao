import { useState } from "react";
import { X } from "lucide-react";

export function CustomerDialog({ customer, onSave, onClose }) {
  const [values, setValues] = useState(() => ({
    name: customer?.name ?? "",
    document: customer?.document ?? "",
    phone: customer?.phone ?? "",
    email: customer?.email ?? "",
    address: customer?.address ?? "",
    city: customer?.city ?? "",
    state: customer?.state ?? "",
    observations: customer?.observations ?? "",
    status: customer?.active ? "Ativo" : customer ? "Inativo" : "Ativo",
  }));
  const set = (key, value) =>
    setValues((current) => ({ ...current, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    onSave(values);
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="dialog customer-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">CLIENTES</p>
            <h2 id="customer-title">
              {customer ? "Editar cliente" : "Novo cliente"}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="form-field">
              <span>Nome ou razão social</span>
              <input
                value={values.name}
                onChange={(event) => set("name", event.target.value)}
                maxLength={120}
                required
                autoFocus
              />
            </label>
            <label className="form-field">
              <span>CPF/CNPJ</span>
              <input
                inputMode="numeric"
                value={formatDocument(values.document)}
                onChange={(event) => set("document", event.target.value)}
                placeholder="Opcional"
              />
            </label>
            <label className="form-field">
              <span>Telefone</span>
              <input
                type="tel"
                autoComplete="tel"
                value={formatPhone(values.phone)}
                onChange={(event) => set("phone", event.target.value)}
                maxLength={30}
              />
            </label>
            <label className="form-field">
              <span>E-mail</span>
              <input
                type="email"
                autoComplete="email"
                value={values.email}
                onChange={(event) => set("email", event.target.value)}
                maxLength={254}
              />
            </label>
            <label className="form-field customer-wide">
              <span>Endereço</span>
              <input
                autoComplete="street-address"
                value={values.address}
                onChange={(event) => set("address", event.target.value)}
                maxLength={180}
              />
            </label>
            <label className="form-field">
              <span>Cidade</span>
              <input
                autoComplete="address-level2"
                value={values.city}
                onChange={(event) => set("city", event.target.value)}
                maxLength={100}
              />
            </label>
            <label className="form-field">
              <span>Estado (UF)</span>
              <input
                autoComplete="address-level1"
                value={values.state}
                onChange={(event) =>
                  set("state", event.target.value.toUpperCase().slice(0, 2))
                }
                maxLength={2}
              />
            </label>
            <label className="form-field customer-wide">
              <span>Observações</span>
              <textarea
                value={values.observations}
                onChange={(event) => set("observations", event.target.value)}
                maxLength={2000}
                rows={3}
              />
            </label>
            {customer && (
              <label className="form-field">
                <span>Situação</span>
                <select
                  value={values.status}
                  onChange={(event) => set("status", event.target.value)}
                >
                  <option>Ativo</option>
                  <option>Inativo</option>
                </select>
              </label>
            )}
          </div>
          <div className="dialog-actions">
            <span />
            {customer && values.status === "Inativo" && (
              <small>O histórico comercial será preservado.</small>
            )}
            <button
              type="button"
              className="button button-outline"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button className="button button-primary">Salvar cliente</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function formatDocument(value) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 11) {
    if (digits.length > 9)
      return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, "$1.$2.$3-$4");
    if (digits.length > 6)
      return digits.replace(/(\d{3})(\d{3})(\d{0,3})/, "$1.$2.$3");
    if (digits.length > 3) return digits.replace(/(\d{3})(\d{0,3})/, "$1.$2");
    return digits;
  }
  return digits.replace(
    /(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2})/,
    "$1.$2.$3/$4-$5",
  );
}

function formatPhone(value) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length > 10)
    return digits.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3");
  if (digits.length > 6)
    return digits.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
  if (digits.length > 2) return digits.replace(/(\d{2})(\d{0,5})/, "($1) $2");
  return digits.length ? `(${digits}` : "";
}
