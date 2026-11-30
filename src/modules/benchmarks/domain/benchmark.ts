/**
 * Comparação com índices pelo método "mesmo dinheiro, mesmas datas":
 * cada aporte (e cada retirada) da carteira é aplicado no índice na mesma data e corrigido até hoje.
 * Assim a comparação respeita quando o dinheiro entrou e saiu (ponderada pelo capital), sem precisar de cotações antigas da carteira.
 *
 * - CDI: taxa diária composta nos dias úteis a partir da data do aporte (inclusive) até antes de hoje.
 * - IPCA: variação mensal composta a partir do mês seguinte ao aporte, até o último mês divulgado (o IPCA sai no mês seguinte).
 * - Índices (Ibovespa, S&P 500): fechamento de hoje ÷ fechamento do dia do aporte (ou o último pregão antes dele).
 * Sem dado que cubra a data de algum fluxo, o resultado é indisponível (nunca estimado).
 */
import { D, Decimal, type DecimalLike } from "@/lib/money";

export interface Point {
  date: string;
  value: Decimal;
}

export interface Flow {
  date: string;
  /** Positivo: dinheiro que entrou na carteira (aporte, taxa). Negativo: dinheiro que saiu (venda, provento, amortização). */
  amount: Decimal;
}

export type FactorFn = (from: string, to: string) => Decimal | null;

const ONE = new Decimal(1);
const monthOf = (iso: string) => iso.slice(0, 7);

const daysBetween = (a: string, b: string) => (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000;

/**
 * CDI acumulado: Π (1 + taxa/100) para os dias com taxa em [from, to).
 * A série precisa cobrir o período (tolerância de alguns dias para fins de semana, feriados e divulgação no dia seguinte).
 */
export function dailyRateFactor(points: Point[]): FactorFn {
  return (from, to) => {
    if (from >= to) return ONE;
    if (!points.length || daysBetween(from, points[0]!.date) > 5 || daysBetween(points[points.length - 1]!.date, to) > 7) return null;
    let f = ONE;
    for (const p of points) {
      if (p.date < from) continue;
      if (p.date >= to) break;
      f = f.times(ONE.plus(p.value.div(100)));
    }
    return f;
  };
}

/** IPCA acumulado: meses após o mês do aporte até o mês de `to` (inclusive), entre os já divulgados. */
export function monthlyRateFactor(points: Point[]): FactorFn {
  return (from, to) => {
    if (!points.length || monthOf(points[0]!.date) > monthOf(from)) return null;
    let f = ONE;
    for (const p of points) {
      const m = monthOf(p.date);
      if (m <= monthOf(from)) continue;
      if (m > monthOf(to)) break;
      f = f.times(ONE.plus(p.value.div(100)));
    }
    return f;
  };
}

/** Último ponto com data ≤ `date`, aceitando até `maxGapDays` de distância (feriados, fim de semana). */
export function closeOnOrBefore(points: Point[], date: string, maxGapDays = 7): Point | null {
  let found: Point | null = null;
  for (const p of points) {
    if (p.date > date) break;
    found = p;
  }
  if (!found) return null;
  const gap = (new Date(`${date}T00:00:00Z`).getTime() - new Date(`${found.date}T00:00:00Z`).getTime()) / 86_400_000;
  return gap <= maxGapDays ? found : null;
}

/** Índice de preço: fechamento em `to` ÷ fechamento em `from`. */
export function priceFactor(points: Point[]): FactorFn {
  return (from, to) => {
    const a = closeOnOrBefore(points, from);
    const b = closeOnOrBefore(points, to);
    if (!a || !b || a.value.isZero()) return null;
    return b.value.div(a.value);
  };
}

/** Valor hoje se cada fluxo tivesse ido para o índice. Null se faltar dado para algum fluxo. */
export function simulate(flows: Flow[], factor: FactorFn, today: string): Decimal | null {
  let total = new Decimal(0);
  for (const f of flows) {
    if (f.date > today) continue;
    const k = factor(f.date, today);
    if (!k) return null;
    total = total.plus(f.amount.times(k));
  }
  return total;
}

/** Acumulado do índice entre duas datas, em % (para o gráfico). */
export function accumulatedPct(factor: FactorFn, from: string, to: string): Decimal | null {
  const k = factor(from, to);
  return k ? k.minus(1).times(100) : null;
}

/** Fluxos de caixa de uma posição a partir das operações (moeda do ativo). */
export function operationFlows(
  ops: { type: string; date: string; quantity?: DecimalLike | null; unitPrice?: DecimalLike | null; amount?: DecimalLike | null; fees?: DecimalLike | null; taxes?: DecimalLike | null }[],
): Flow[] {
  const out: Flow[] = [];
  for (const o of ops) {
    const q = o.quantity != null ? D(o.quantity) : null;
    const p = o.unitPrice != null ? D(o.unitPrice) : null;
    const fees = D(o.fees ?? 0);
    const taxes = D(o.taxes ?? 0);
    const amount = o.amount != null ? D(o.amount) : null;
    switch (o.type) {
      case "BUY":
        if (q && p) out.push({ date: o.date, amount: q.times(p).plus(fees) });
        break;
      case "SELL":
        if (q && p) out.push({ date: o.date, amount: q.times(p).minus(fees).negated() });
        break;
      case "DIVIDEND":
      case "JCP":
      case "INTEREST":
        if (amount) out.push({ date: o.date, amount: amount.minus(taxes).negated() });
        break;
      case "AMORTIZATION":
        if (amount) out.push({ date: o.date, amount: amount.negated() });
        break;
      case "FEE":
        if (amount) out.push({ date: o.date, amount });
        break;
      default:
        break; // bonificação, desdobramento e grupamento não movem dinheiro
    }
  }
  return out;
}
