export type QuoteKindValue = "REALTIME" | "DELAYED" | "CLOSE" | "MANUAL";

export const QUOTE_KIND_LABEL: Record<QuoteKindValue, string> = {
  REALTIME: "Tempo real",
  DELAYED: "Atrasada",
  CLOSE: "Fechamento",
  MANUAL: "Manual",
};

/**
 * Limite para marcar uma cotação como desatualizada.
 * Bolsa: 30 min em dia útil (fechamento vale até o próximo pregão + folga); renda fixa/manual: 3 dias.
 */
export function staleAfterMinutes(kind: QuoteKindValue, valuedByTotal: boolean): number {
  if (kind === "MANUAL" || valuedByTotal) return 3 * 24 * 60;
  if (kind === "CLOSE") return 4 * 24 * 60; // cobre fim de semana e feriado
  return 30;
}

export function isStale(asOf: Date, kind: QuoteKindValue, valuedByTotal: boolean, now = new Date()): boolean {
  return now.getTime() - asOf.getTime() > staleAfterMinutes(kind, valuedByTotal) * 60_000;
}
