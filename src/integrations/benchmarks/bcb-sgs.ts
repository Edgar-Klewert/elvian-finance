import { Decimal } from "@/lib/money";
import type { BenchmarkPointData, BenchmarkProvider, BenchmarkResult } from "../contracts/benchmarks";
import { getJson } from "../http";

/**
 * SGS — Sistema Gerenciador de Séries Temporais do Banco Central (API pública, sem chave).
 * Série 12: CDI, taxa diária (% a.d.). Série 433: IPCA, variação mensal (%).
 * O BCB aceita no máximo 10 anos por consulta nas séries diárias.
 */
const br = (iso: string) => iso.split("-").reverse().join("/");

export function parseSgs(body: unknown, monthly: boolean): BenchmarkPointData[] | null {
  if (!Array.isArray(body)) return null;
  const out: BenchmarkPointData[] = [];
  for (const row of body as { data?: unknown; valor?: unknown }[]) {
    if (typeof row?.data !== "string" || (typeof row.valor !== "string" && typeof row.valor !== "number")) continue;
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(row.data);
    if (!m) continue;
    const value = String(row.valor).trim();
    if (!/^-?\d+(\.\d+)?$/.test(value)) continue;
    out.push({ date: monthly ? `${m[3]}-${m[2]}-01` : `${m[3]}-${m[2]}-${m[1]}`, value: new Decimal(value) });
  }
  return out;
}

function sgsProvider(code: "CDI" | "IPCA", series: number, monthly: boolean, label: string): BenchmarkProvider {
  return {
    code,
    label,
    kind: monthly ? "MONTHLY_RATE" : "DAILY_RATE",
    currency: "BRL",
    notes: "Dados oficiais do Banco Central (SGS), sem chave de API.",
    configured: () => true,
    async fetch(from, to): Promise<BenchmarkResult> {
      const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados?formato=json&dataInicial=${br(from)}&dataFinal=${br(to)}`;
      const res = await getJson(url, { timeoutMs: 15000 });
      if (!res) return { ok: false, reason: "UNAVAILABLE" };
      if (res.status === 429) return { ok: false, reason: "RATE_LIMITED" };
      // Sem dados no intervalo o SGS responde 404 com mensagem: não é erro de conexão.
      if (res.status === 404) return { ok: true, points: [], source: "Banco Central (SGS)" };
      if (res.status >= 400) return { ok: false, reason: "UNAVAILABLE", detail: `HTTP ${res.status}` };
      const points = parseSgs(res.body, monthly);
      return points ? { ok: true, points, source: "Banco Central (SGS)" } : { ok: false, reason: "UNAVAILABLE", detail: "Resposta inesperada" };
    },
  };
}

export const cdiProvider = sgsProvider("CDI", 12, false, "CDI");
export const ipcaProvider = sgsProvider("IPCA", 433, true, "IPCA");
