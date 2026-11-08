import { Decimal } from "@/lib/money";
import type { AssetRef, QuoteProvider, QuoteResult } from "../contracts/quotes";
import { getJson } from "../http";

/**
 * Twelve Data — ações, ETFs e REITs do exterior. Exige chave (TWELVE_DATA_API_KEY).
 * Plano gratuito: poucas requisições por minuto e dados atrasados/fechamento.
 */
export function parseTwelveData(assetId: string, body: unknown): QuoteResult {
  const r = body as Record<string, unknown> | null;
  if (!r || r.status === "error") {
    const code = r?.code;
    return { ok: false, assetId, reason: code === 429 ? "RATE_LIMITED" : code === 401 ? "NOT_CONFIGURED" : "NOT_FOUND", detail: typeof r?.message === "string" ? r.message.slice(0, 120) : undefined };
  }
  const close = r.close;
  if (typeof close !== "string" && typeof close !== "number") return { ok: false, assetId, reason: "NOT_FOUND" };
  const ts = typeof r.timestamp === "number" ? new Date(r.timestamp * 1000) : typeof r.datetime === "string" ? new Date(r.datetime) : new Date();
  const change = r.percent_change;
  return {
    ok: true,
    assetId,
    price: new Decimal(String(close)),
    currency: typeof r.currency === "string" ? r.currency : "USD",
    asOf: Number.isNaN(ts.getTime()) ? new Date() : ts,
    kind: r.is_market_open === true ? "DELAYED" : "CLOSE",
    source: "Twelve Data",
    dailyChangePct: typeof change === "string" || typeof change === "number" ? new Decimal(String(change)) : null,
  };
}

export const twelveDataProvider: QuoteProvider = {
  id: "twelvedata",
  label: "Twelve Data (exterior)",
  notes: "Stocks, ETFs, REITs e ADRs. O plano gratuito limita requisições por minuto e por dia; cotações atrasadas ou de fechamento.",
  configured: () => !!process.env.TWELVE_DATA_API_KEY,
  supports: (a: AssetRef) => a.market === "INTL" && !!a.ticker && ["STOCK_INTL", "ETF_INTL", "REIT", "ADR", "OTHER_INTL"].includes(a.category),
  async getQuotes(assets) {
    const key = process.env.TWELVE_DATA_API_KEY;
    const out: QuoteResult[] = [];
    for (const a of assets) {
      if (!key) {
        out.push({ ok: false, assetId: a.id, reason: "NOT_CONFIGURED" });
        continue;
      }
      const res = await getJson(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(a.ticker!)}&apikey=${encodeURIComponent(key)}`);
      if (!res) out.push({ ok: false, assetId: a.id, reason: "UNAVAILABLE" });
      else out.push(parseTwelveData(a.id, res.body));
    }
    return out;
  },
};
