import { useState } from "react";
import { X } from "lucide-react";

export function RecordDialog({ module, record, onSave, onDelete, onClose }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      module.fields.map(([key, , type, options]) => {
        if (record?.[key] !== undefined) return [key, record[key]];
        if (key === "date") return [key, new Date().toISOString().slice(0, 10)];
        if (type === "select")
          return [
            key,
            typeof options[0] === "string"
              ? options[0]
              : (options[0]?.value ?? ""),
          ];
        return [key, ""];
      }),
    ),
  );
  const submit = (event) => {
    event.preventDefault();
    const cleaned = Object.fromEntries(
      Object.entries(values)
        .filter(([key]) => key !== "password" || values[key])
        .map(([key, value]) => [
          key,
          ["quantity", "minimum", "items", "total", "cost", "price"].includes(
            key,
          )
            ? Number(value)
            : value,
        ]),
    );
    onSave(cleaned);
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
        aria-labelledby="dialog-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">
              {record ? "ATUALIZAR CADASTRO" : "NOVO CADASTRO"}
            </p>
            <h2 id="dialog-title">
              {record ? "Editar" : "Adicionar"} {module.singular}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            {module.fields.map(([key, label, type, options]) => (
              <label className="form-field" key={key}>
                <span>{label}</span>
                {type === "select" ? (
                  <select
                    required
                    value={values[key]}
                    onChange={(event) =>
                      setValues({ ...values, [key]: event.target.value })
                    }
                  >
                    {options.map((option) =>
                      typeof option === "string" ? (
                        <option key={option}>{option}</option>
                      ) : (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ),
                    )}
                  </select>
                ) : (
                  <input
                    required={key !== "password" || !record}
                    minLength={key === "password" ? 12 : undefined}
                    autoComplete={
                      key === "password" ? "new-password" : undefined
                    }
                    type={type}
                    min={
                      key === "quantity" && module.collection === "production"
                        ? "1"
                        : [
                              "quantity",
                              "minimum",
                              "items",
                              "total",
                              "cost",
                              "price",
                            ].includes(key)
                          ? "0"
                          : undefined
                    }
                    step={type === "number" ? "any" : undefined}
                    value={values[key]}
                    onChange={(event) =>
                      setValues({ ...values, [key]: event.target.value })
                    }
                  />
                )}
              </label>
            ))}
          </div>
          <div className="dialog-actions">
            {record && (
              <button
                type="button"
                className="button button-danger"
                onClick={onDelete}
              >
                Excluir
              </button>
            )}
            <span />{" "}
            <button
              type="button"
              className="button button-outline"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button type="submit" className="button button-primary">
              {record ? "Salvar alterações" : "Salvar cadastro"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
