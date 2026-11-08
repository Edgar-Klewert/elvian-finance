import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { QUOTE_KIND_LABEL, type QuoteKindValue } from "../domain/quote-freshness";

const fmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Selo da cotação: tipo (tempo real, atrasada, fechamento, manual), horário, fonte e aviso de desatualizada. */
export function QuoteBadge({ kind, asOf, source, stale, compact }: { kind: QuoteKindValue; asOf: string; source: string; stale: boolean; compact?: boolean }) {
  const label = `${QUOTE_KIND_LABEL[kind]} · ${fmt.format(new Date(asOf))}${compact ? "" : ` · ${source}`}`;
  return (
    <span
      title={`${QUOTE_KIND_LABEL[kind]} — ${source} — ${new Date(asOf).toLocaleString("pt-BR")}${stale ? " — desatualizada" : ""}`}
      className={cn("inline-flex items-center gap-1 text-xs tabular", stale ? "text-[#c98436]" : "text-muted")}
    >
      {stale ? <AlertTriangle className="size-3" aria-label="Desatualizada" /> : null}
      {label}
    </span>
  );
}

export function NoQuote({ reason = "Sem cotação" }: { reason?: string }) {
  return <span className="text-xs text-muted">{reason}</span>;
}
