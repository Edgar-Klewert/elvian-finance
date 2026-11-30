import { Decimal } from "@/lib/money";
import type { BenchmarkPointData, BenchmarkProvider, BenchmarkResult } from "../contracts/benchmarks";
import { getJson } from "../http";

/** Ibovespa pela brapi (^BVSP), fechamentos diários. No plano gratuito a brapi entrega só os últimos 3 meses. */
export function parseBrapiHistory(body: unknown): BenchmarkPointData[] | null {
  const hist = (body as { results?: { historicalDataPrice?: { date?: unknown; close?: unknown }[] }[] })?.results?.[0]?.historicalDataPrice;
  if (!Array.isArray(hist)) return null;
  const out: BenchmarkPointData[] = [];
  for (const h of hist) {
    if (typeof h.date !== "number" || (typeof h.close !== "number" && typeof h.close !== "string")) continue;
    // Data do pregão no fuso de Brasília
    const d = new Date(h.date * 1000 - 3 * 3600 * 1000).toISOString().slice(0, 10);
    out.push({ date: d, value: new Decimal(String(h.close)) });
  }
  return out;
}

export const ibovProvider: BenchmarkProvider = {
  code: "IBOV",
  label: "Ibovespa",
  kind: "PRICE",
  currency: "BRL",
  notes: "brapi.dev (^BVSP). No plano gratuito, só os últimos 3 meses de histórico.",
  configured: () => !!process.env.BRAPI_TOKEN,
  async fetch(from): Promise<BenchmarkResult> {
    const token = process.env.BRAPI_TOKEN;
    if (!token) return { ok: false, reason: "NOT_CONFIGURED" };
    const days = (Date.now() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000;
    // Pede o menor intervalo que cobre a data; o plano pode limitar (a resposta traz o que estiver disponível).
    const range = days <= 31 ? "1mo" : days <= 92 ? "3mo" : days <= 183 ? "6mo" : days <= 366 ? "1y" : days <= 731 ? "2y" : "5y";
    let res = await getJson(`https://brapi.dev/api/quote/%5EBVSP?range=${range}&interval=1d`, { headers: { authorization: `Bearer ${token}` }, timeoutMs: 15000 });
    if (res && res.status >= 400 && res.status < 500 && res.status !== 429 && range !== "3mo") {
      // Plano gratuito recusa intervalos longos: tenta os 3 meses disponíveis.
      res = await getJson(`https://brapi.dev/api/quote/%5EBVSP?range=3mo&interval=1d`, { headers: { authorization: `Bearer ${token}` }, timeoutMs: 15000 });
    }
    if (!res) return { ok: false, reason: "UNAVAILABLE" };
    if (res.status === 429) return { ok: false, reason: "RATE_LIMITED" };
    if (res.status === 401 || res.status === 403) return { ok: false, reason: "NOT_CONFIGURED", detail: "Token recusado" };
    if (res.status >= 400) return { ok: false, reason: "UNAVAILABLE", detail: `HTTP ${res.status}` };
    const points = parseBrapiHistory(res.body);
    return points ? { ok: true, points, source: "brapi.dev" } : { ok: false, reason: "UNAVAILABLE", detail: "Resposta inesperada" };
  },
};

/** S&P 500 pelo ETF SPY (Twelve Data), fechamentos diários em dólar. */
export function parseTwelveSeries(body: unknown): BenchmarkPointData[] | null {
  const r = body as { status?: string; values?: { datetime?: unknown; close?: unknown }[] } | null;
  if (!r || r.status === "error" || !Array.isArray(r.values)) return null;
  const out: BenchmarkPointData[] = [];
  for (const v of r.values) {
    if (typeof v.datetime !== "string" || typeof v.close !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(v.datetime)) continue;
    out.push({ date: v.datetime.slice(0, 10), value: new Decimal(v.close) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const sp500Provider: BenchmarkProvider = {
  code: "SP500",
  label: "S&P 500 (ETF SPY)",
  kind: "PRICE",
  currency: "USD",
  notes: "Twelve Data, ETF SPY como referência do S&P 500 (preço, sem dividendos), em dólar.",
  configured: () => !!process.env.TWELVE_DATA_API_KEY,
  async fetch(from, to): Promise<BenchmarkResult> {
    const key = process.env.TWELVE_DATA_API_KEY;
    if (!key) return { ok: false, reason: "NOT_CONFIGURED" };
    const res = await getJson(
      `https://api.twelvedata.com/time_series?symbol=SPY&interval=1day&start_date=${from}&end_date=${to}&outputsize=5000&apikey=${encodeURIComponent(key)}`,
      { timeoutMs: 15000 },
    );
    if (!res) return { ok: false, reason: "UNAVAILABLE" };
    const body = res.body as { status?: string; code?: number } | null;
    if (body?.status === "error") {
      return { ok: false, reason: body.code === 429 ? "RATE_LIMITED" : body.code === 401 ? "NOT_CONFIGURED" : "NOT_FOUND" };
    }
    const points = parseTwelveSeries(res.body);
    return points ? { ok: true, points, source: "Twelve Data (SPY)" } : { ok: false, reason: "UNAVAILABLE", detail: "Resposta inesperada" };
  },
};
