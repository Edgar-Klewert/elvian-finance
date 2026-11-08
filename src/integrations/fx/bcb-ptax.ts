import { addDaysIso } from "../dates";
import { Decimal } from "@/lib/money";
import type { FxProvider, FxResult } from "../contracts/fx";
import { getJson } from "../http";

/**
 * PTAX do Banco Central (API pública Olinda): cotação de venda do boletim de fechamento.
 * Sem boletim na data (fim de semana/feriado), usa o último dia útil anterior (até 7 dias).
 */
const SUPPORTED = new Set(["USD", "EUR", "GBP", "CHF", "CAD", "JPY", "AUD", "DKK", "NOK", "SEK"]);

export function parsePtax(body: unknown): { rate: Decimal; at: string } | null {
  const values = (body as { value?: { cotacaoVenda?: number; dataHoraCotacao?: string; tipoBoletim?: string }[] })?.value;
  if (!Array.isArray(values) || values.length === 0) return null;
  const closing = values.find((v) => v.tipoBoletim === "Fechamento") ?? values[values.length - 1]!;
  if (typeof closing.cotacaoVenda !== "number") return null;
  return { rate: new Decimal(String(closing.cotacaoVenda)), at: closing.dataHoraCotacao ?? "" };
}

const mmddyyyy = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${m}-${d}-${y}`;
};

export const bcbPtaxProvider: FxProvider = {
  id: "bcb-ptax",
  label: "PTAX — Banco Central do Brasil",
  supports: (base) => SUPPORTED.has(base),
  async getRate(base, date): Promise<FxResult> {
    if (!SUPPORTED.has(base)) return { ok: false, reason: "UNSUPPORTED" };
    for (let i = 0; i < 7; i++) {
      const d = addDaysIso(date, -i);
      const url =
        `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)` +
        `?@moeda='${base}'&@dataCotacao='${mmddyyyy(d)}'&$format=json&$select=cotacaoVenda,dataHoraCotacao,tipoBoletim`;
      const res = await getJson(url, { timeoutMs: 8000 });
      if (!res || res.status >= 500) return { ok: false, reason: "UNAVAILABLE" };
      const parsed = parsePtax(res.body);
      if (parsed) return { ok: true, base, quote: "BRL", rate: parsed.rate, date: d, source: "PTAX venda (BCB)" };
    }
    return { ok: false, reason: "NOT_FOUND", detail: "Sem boletim PTAX nos 7 dias anteriores." };
  },
};
