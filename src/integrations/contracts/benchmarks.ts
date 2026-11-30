import type { Decimal } from "@/lib/money";
import type { ProviderCredentials } from "./credentials";

export const BENCHMARK_CODES = ["CDI", "IPCA", "IBOV", "SP500"] as const;
export type BenchmarkCode = (typeof BENCHMARK_CODES)[number];

export interface BenchmarkPointData {
  date: string; // AAAA-MM-DD (IPCA: primeiro dia do mês de referência)
  value: Decimal; // CDI: % ao dia; IPCA: % no mês; IBOV/SP500: fechamento
}

export type BenchmarkResult =
  | { ok: true; points: BenchmarkPointData[]; source: string }
  | { ok: false; reason: "NOT_CONFIGURED" | "UNAVAILABLE" | "RATE_LIMITED" | "NOT_FOUND"; detail?: string };

/**
 * Provedor de série de referência. Nunca inventa valores: sem dado, devolve ok:false com o motivo.
 */
export interface BenchmarkProvider {
  code: BenchmarkCode;
  label: string;
  /** Como o valor é usado: taxa por período (CDI, IPCA) ou preço de fechamento (índices). */
  kind: "DAILY_RATE" | "MONTHLY_RATE" | "PRICE";
  currency: "BRL" | "USD";
  notes: string;
  configured(creds: ProviderCredentials): boolean;
  /** Pontos entre as datas (inclusive). O provedor pode devolver menos, conforme o plano. */
  fetch(from: string, to: string, creds: ProviderCredentials): Promise<BenchmarkResult>;
}
