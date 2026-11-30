import { Decimal } from "@/lib/money";
import type { QuoteKindValue } from "@/modules/investments/domain/quote-freshness";
import type { AssetRef, QuoteProvider, QuoteResult } from "../contracts/quotes";
import { getJson } from "../http";

/**
 * brapi.dev — cotações da B3. Exige token (do usuário ou BRAPI_TOKEN no .env). No plano gratuito os dados
 * têm atraso; o tipo pode ser ajustado em BRAPI_QUOTE_KIND conforme o seu plano.
 * Uma requisição por ativo, para respeitar planos que aceitam um ticker por chamada.
 */
const BR_TICKER = /^[A-Z0-9]{4,6}[0-9]{0,2}F?$/;

export function parseBrapi(assetId: string, body: unknown, kind: QuoteKindValue): QuoteResult {
  const r = (body as { results?: Record<string, unknown>[] })?.results?.[0];
  const price = r?.regularMarketPrice;
  if (r === undefined || (typeof price !== "number" && typeof price !== "string")) return { ok: false, assetId, reason: "NOT_FOUND" };
  const time = typeof r.regularMarketTime === "string" || typeof r.regularMarketTime === "number" ? new Date(r.regularMarketTime as string) : null;
  const change = r.regularMarketChangePercent;
  return {
    ok: true,
    assetId,
    price: new Decimal(String(price)),
    currency: typeof r.currency === "string" ? r.currency : "BRL",
    asOf: time && !Number.isNaN(time.getTime()) ? time : new Date(),
    kind,
    source: "brapi.dev",
    dailyChangePct: typeof change === "number" ? new Decimal(String(change)) : null,
  };
}

export const brapiProvider: QuoteProvider = {
  id: "brapi",
  label: "brapi.dev (B3)",
  notes: "Ações, FIIs, ETFs e BDRs da B3. No plano gratuito as cotações são atrasadas e há limite mensal de requisições.",
  configured: (creds) => !!creds.brapi,
  supports: (a: AssetRef) => a.market === "BR" && !!a.ticker && BR_TICKER.test(a.ticker) && ["STOCK_BR", "FII", "ETF_BR", "BDR", "OTHER_EXCHANGE_BR"].includes(a.category),
  async getQuotes(assets, creds) {
    const token = creds.brapi;
    const kind = (process.env.BRAPI_QUOTE_KIND as QuoteKindValue) || "DELAYED";
    const out: QuoteResult[] = [];
    for (const a of assets) {
      if (!token) {
        out.push({ ok: false, assetId: a.id, reason: "NOT_CONFIGURED" });
        continue;
      }
      const res = await getJson(`https://brapi.dev/api/quote/${encodeURIComponent(a.ticker!)}`, { headers: { authorization: `Bearer ${token}` } });
      if (!res) out.push({ ok: false, assetId: a.id, reason: "UNAVAILABLE" });
      else if (res.status === 429) out.push({ ok: false, assetId: a.id, reason: "RATE_LIMITED" });
      else if (res.status === 401 || res.status === 403) out.push({ ok: false, assetId: a.id, reason: "NOT_CONFIGURED", detail: "Token recusado" });
      else if (res.status >= 400) out.push({ ok: false, assetId: a.id, reason: "NOT_FOUND" });
      else out.push(parseBrapi(a.id, res.body, kind));
    }
    return out;
  },
};
