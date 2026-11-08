import type { Decimal } from "@/lib/money";

export type FxResult =
  | { ok: true; base: string; quote: string; rate: Decimal; date: string; source: string }
  | { ok: false; reason: "UNSUPPORTED" | "NOT_FOUND" | "UNAVAILABLE"; detail?: string };

/** Provedor de câmbio: reais por 1 unidade da moeda base, numa data. */
export interface FxProvider {
  id: string;
  label: string;
  supports(base: string): boolean;
  /** Cotação da data informada, ou do último dia útil anterior. */
  getRate(base: string, date: string): Promise<FxResult>;
}
