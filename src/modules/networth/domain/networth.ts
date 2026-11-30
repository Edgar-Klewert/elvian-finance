/**
 * Patrimônio líquido = o que você tem − o que você deve, em reais.
 *
 * Cada real aparece uma vez só:
 * - contas: saldo (conta salário e FGTS ficam de fora: são só acompanhamento);
 * - investimentos: valor de mercado (ou custo, quando não há cotação);
 * - cartões: tudo o que foi comprado e ainda não foi pago, incluindo parcelas futuras (a compra já virou despesa);
 * - dívidas: saldo devedor.
 * Pagar uma fatura tira dinheiro da conta e reduz o passivo do cartão na mesma medida: o patrimônio não muda.
 */
import { D, Decimal, type DecimalLike } from "@/lib/money";
import { addMonths, monthRange } from "@/lib/dates";

export const NET_WORTH_PARTS = [
  { key: "accountsBRL", label: "Contas em reais", side: "asset" },
  { key: "accountsForeign", label: "Contas no exterior", side: "asset" },
  { key: "investmentsBR", label: "Investimentos no Brasil", side: "asset" },
  { key: "investmentsINTL", label: "Investimentos no exterior", side: "asset" },
  { key: "cards", label: "Cartões (faturas e parcelas a pagar)", side: "liability" },
  { key: "debts", label: "Dívidas", side: "liability" },
] as const;

export type NetWorthKey = (typeof NET_WORTH_PARTS)[number]["key"];
export type NetWorthParts = Record<NetWorthKey, Decimal>;

export interface NetWorth {
  parts: NetWorthParts;
  assets: Decimal;
  liabilities: Decimal;
  net: Decimal;
}

export function composeNetWorth(raw: Partial<Record<NetWorthKey, DecimalLike>>): NetWorth {
  const parts = Object.fromEntries(NET_WORTH_PARTS.map((p) => [p.key, D(raw[p.key] ?? 0).toDecimalPlaces(2)])) as NetWorthParts;
  const sum = (side: "asset" | "liability") => NET_WORTH_PARTS.filter((p) => p.side === side).reduce((a, p) => a.plus(parts[p.key]), new Decimal(0));
  const assets = sum("asset");
  const liabilities = sum("liability");
  return { parts, assets, liabilities, net: assets.minus(liabilities) };
}

/** Último dia de cada mês, do mais antigo ao mais recente; o mês atual termina em `today`. */
export function monthEnds(lastMonth: string, count: number, today: string): { month: string; date: string }[] {
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(lastMonth, i - (count - 1));
    const end = monthRange(month).to;
    return { month, date: end > today ? today : end };
  });
}

/** Variação entre dois pontos; percentual só quando a base é positiva (evita % sem sentido sobre patrimônio negativo). */
export function change(from: Decimal | null, to: Decimal): { value: Decimal; pct: Decimal | null } | null {
  if (!from) return null;
  const value = to.minus(from);
  return { value, pct: from.gt(0) ? value.div(from) : null };
}
