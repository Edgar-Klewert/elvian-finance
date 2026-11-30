import { addMonths } from "@/lib/dates";

export interface ReportPeriod {
  id: string; // "12m" ou "2026"
  label: string;
  firstMonth: string;
  months: number;
}

/** Período do relatório: últimos 12 meses (padrão) ou um ano-calendário (até o mês atual, se for o ano corrente). */
export function resolvePeriod(raw: string | undefined, thisMonth: string): ReportPeriod {
  const year = Number(thisMonth.slice(0, 4));
  if (raw && /^\d{4}$/.test(raw)) {
    const y = Number(raw);
    if (y >= 2000 && y <= year) {
      const months = y === year ? Number(thisMonth.slice(5, 7)) : 12;
      return { id: raw, label: String(y), firstMonth: `${y}-01`, months };
    }
  }
  return { id: "12m", label: "Últimos 12 meses", firstMonth: addMonths(thisMonth, -11), months: 12 };
}
