const inferTone = (label) => {
  const value = String(label).toLocaleLowerCase("pt-BR");
  if (
    ["entregue", "ativo", "em dia", "pronto"].some((part) =>
      value.includes(part),
    )
  )
    return "success";
  if (
    ["produção", "repor", "alta", "pendente"].some((part) =>
      value.includes(part),
    )
  )
    return "warning";
  if (
    value.includes("corte") ||
    value.includes("costura") ||
    value.includes("revisão")
  )
    return "blue";
  if (value.includes("sem estoque")) return "danger";
  return "neutral";
};

export function StatusPill({ children, tone }) {
  return (
    <span className={`pill pill-${tone ?? inferTone(children)}`}>
      <i />
      {children}
    </span>
  );
}
