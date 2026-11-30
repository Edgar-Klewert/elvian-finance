import type { Decimal } from "@/lib/money";
import type { ProviderCredentials } from "./credentials";
import type { QuoteKindValue } from "@/modules/investments/domain/quote-freshness";

export interface AssetRef {
  id: string;
  ticker: string | null;
  market: "BR" | "INTL";
  category: string;
  currency: string;
}

export type QuoteResult =
  | { ok: true; assetId: string; price: Decimal; currency: string; asOf: Date; kind: QuoteKindValue; source: string; dailyChangePct: Decimal | null }
  | { ok: false; assetId: string; reason: "UNSUPPORTED" | "NOT_FOUND" | "RATE_LIMITED" | "UNAVAILABLE" | "NOT_CONFIGURED"; detail?: string };

/**
 * Provedor de cotações. Trocar de API = escrever outro provedor; as regras de negócio não mudam.
 * Um provedor nunca devolve preço inventado: sem dado, devolve ok:false com o motivo.
 */
export interface QuoteProvider {
  id: string;
  label: string;
  /** Configurado (ex.: tem chave de API)? */
  configured(creds: ProviderCredentials): boolean;
  supports(asset: AssetRef): boolean;
  getQuotes(assets: AssetRef[], creds: ProviderCredentials): Promise<QuoteResult[]>;
  /** Descrição honesta do tipo de dado e limites do plano. */
  notes: string;
}
