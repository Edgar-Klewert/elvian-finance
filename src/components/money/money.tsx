import { cn } from "@/lib/utils";
import { D, formatMoney, type DecimalLike } from "@/lib/money";

/**
 * Valor monetário: números tabulares, sinal explícito opcional e cor só para variação.
 * Marcado como sensível para o modo "ocultar valores".
 */
export function Money({
  value,
  currency = "BRL",
  signed,
  tone,
  className,
}: {
  value: DecimalLike | string;
  currency?: string;
  signed?: boolean;
  tone?: "auto" | "none";
  className?: string;
}) {
  const v = D(value);
  const text = formatMoney(v.abs(), currency);
  const sign = v.isNegative() ? "−" : signed && v.gt(0) ? "+" : "";
  const color = tone === "auto" ? (v.isNegative() ? "text-negative" : v.gt(0) ? "text-positive" : "") : "";
  return (
    <span data-sensitive className={cn("tabular whitespace-nowrap", color, className)}>
      {sign}
      {text}
    </span>
  );
}

export function InstitutionBadge({ name, color, size = "md" }: { name: string; color: string; size?: "sm" | "md" }) {
  const initials = (() => {
    const stop = new Set(["de", "da", "do", "das", "dos", "e"]);
    const w = name.trim().split(/\s+/).filter((x) => x && !stop.has(x.toLowerCase()));
    if (w.length <= 1) return (w[0] ?? "?").slice(0, 2).toUpperCase();
    return (w[0]![0]! + w[1]![0]!).toUpperCase();
  })();
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-md font-semibold text-white", size === "sm" ? "size-7 text-[11px]" : "size-9 text-xs")}
      style={{ background: color, color: readableOn(color) }}
    >
      {initials}
    </span>
  );
}

function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#10232a" : "#ffffff";
}
