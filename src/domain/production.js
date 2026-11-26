export const PRODUCTION_STAGES = [
  "Planejamento",
  "Separação de materiais",
  "Corte",
  "Costura",
  "Acabamento",
  "Revisão de qualidade",
  "Concluída",
];

export function progressForStage(stage) {
  const index = PRODUCTION_STAGES.indexOf(stage);
  return index < 0
    ? 0
    : Math.round((index / (PRODUCTION_STAGES.length - 1)) * 100);
}

export function stockState(quantity, minimum) {
  if (quantity <= 0) return "out";
  return quantity <= minimum ? "low" : "ok";
}
