import { D, Decimal, type DecimalLike } from "@/lib/money";
import type { OperationTypeValue } from "./catalog";

/**
 * Calculadora de posição (regras puras, sem I/O).
 *
 * Convenções (padrão brasileiro de custo médio):
 * - Compra: custo += quantidade × preço + taxas. Preço médio = custo ÷ quantidade.
 * - Venda: NÃO altera o preço médio. Resultado realizado = valor líquido da venda − custo médio × quantidade vendida.
 * - Desdobramento/grupamento: muda a quantidade, mantém o custo total.
 * - Bonificação: soma ações ao custo unitário atribuído (pode ser zero).
 * - Amortização: devolução de capital; reduz o custo, não a quantidade.
 * - Proventos (dividendo, JCP, juros): renda recebida, líquida de IR retido. Não mexe no custo.
 * - Taxa avulsa: reduz o resultado realizado.
 *
 * Todos os valores ficam na moeda do ativo. Em paralelo, o custo em reais é acompanhado com o
 * câmbio de cada operação (fxRate), o que permite separar variação do ativo e efeito cambial.
 */

export interface OperationInput {
  type: OperationTypeValue;
  date: string;
  quantity?: DecimalLike | null;
  unitPrice?: DecimalLike | null;
  amount?: DecimalLike | null;
  fees?: DecimalLike | null;
  taxes?: DecimalLike | null;
  factor?: DecimalLike | null;
  fxRate?: DecimalLike | null; // reais por 1 unidade da moeda do ativo; 1 para ativos em BRL
}

export interface PositionState {
  quantity: Decimal;
  cost: Decimal; // custo total remanescente (moeda do ativo)
  avgPrice: Decimal | null;
  costBRL: Decimal; // custo remanescente em reais, pelo câmbio histórico
  invested: Decimal; // total aplicado em compras (moeda do ativo)
  realized: Decimal; // resultado realizado em vendas e taxas (moeda do ativo)
  realizedBRL: Decimal;
  incomeGross: Decimal;
  incomeNet: Decimal; // proventos líquidos (moeda do ativo)
  incomeNetBRL: Decimal;
  taxes: Decimal;
  fees: Decimal;
  firstDate: string | null;
  missingFx: boolean; // alguma operação sem câmbio (resultado em reais fica incompleto)
}

export class PositionError extends Error {
  constructor(public readonly code: "OVERSELL" | "INVALID", message: string) {
    super(message);
  }
}

const ZERO = new Decimal(0);
const opt = (v: DecimalLike | null | undefined) => (v === null || v === undefined || v === "" ? null : D(v));

export function emptyPosition(): PositionState {
  return {
    quantity: ZERO, cost: ZERO, avgPrice: null, costBRL: ZERO, invested: ZERO, realized: ZERO, realizedBRL: ZERO,
    incomeGross: ZERO, incomeNet: ZERO, incomeNetBRL: ZERO, taxes: ZERO, fees: ZERO, firstDate: null, missingFx: false,
  };
}

/** Ordena por data mantendo a ordem de inserção no mesmo dia (compras antes de vendas do mesmo dia não são presumidas). */
export function computePosition(ops: OperationInput[], baseIsBRL = true): PositionState {
  const s = emptyPosition();
  const sorted = [...ops].map((o, i) => ({ o, i })).sort((a, b) => (a.o.date < b.o.date ? -1 : a.o.date > b.o.date ? 1 : a.i - b.i)).map((x) => x.o);

  for (const op of sorted) {
    const fees = opt(op.fees) ?? ZERO;
    const taxes = opt(op.taxes) ?? ZERO;
    let fx = baseIsBRL ? new Decimal(1) : opt(op.fxRate);
    if (!fx) {
      s.missingFx = true;
      fx = ZERO;
    }
    s.fees = s.fees.plus(fees);
    if (!s.firstDate) s.firstDate = op.date;

    switch (op.type) {
      case "BUY": {
        const q = opt(op.quantity);
        const p = opt(op.unitPrice);
        if (!q || q.lte(0) || !p || p.lt(0)) throw new PositionError("INVALID", "Compra precisa de quantidade e preço.");
        const gross = q.times(p).plus(fees);
        s.quantity = s.quantity.plus(q);
        s.cost = s.cost.plus(gross);
        s.costBRL = s.costBRL.plus(gross.times(fx));
        s.invested = s.invested.plus(gross);
        break;
      }
      case "SELL": {
        const q = opt(op.quantity);
        const p = opt(op.unitPrice);
        if (!q || q.lte(0) || !p || p.lt(0)) throw new PositionError("INVALID", "Venda precisa de quantidade e preço.");
        if (q.gt(s.quantity)) {
          throw new PositionError("OVERSELL", `Venda de ${q.toString()} maior que a posição de ${s.quantity.toString()} em ${op.date.split("-").reverse().join("/")}.`);
        }
        const share = q.div(s.quantity);
        const costSold = s.cost.times(share);
        const costSoldBRL = s.costBRL.times(share);
        const proceeds = q.times(p).minus(fees);
        s.realized = s.realized.plus(proceeds.minus(costSold));
        s.realizedBRL = s.realizedBRL.plus(proceeds.times(fx).minus(costSoldBRL));
        s.quantity = s.quantity.minus(q);
        s.cost = s.cost.minus(costSold);
        s.costBRL = s.costBRL.minus(costSoldBRL);
        if (s.quantity.isZero()) {
          s.cost = ZERO;
          s.costBRL = ZERO;
        }
        break;
      }
      case "SPLIT":
      case "REVERSE_SPLIT": {
        const f = opt(op.factor);
        if (!f || f.lte(0)) throw new PositionError("INVALID", "Informe o fator (ex.: 2 para 1 → 2).");
        s.quantity = op.type === "SPLIT" ? s.quantity.times(f) : s.quantity.div(f);
        break;
      }
      case "BONUS": {
        const q = opt(op.quantity);
        if (!q || q.lte(0)) throw new PositionError("INVALID", "Informe a quantidade recebida.");
        const unit = opt(op.unitPrice) ?? ZERO;
        const added = q.times(unit);
        s.quantity = s.quantity.plus(q);
        s.cost = s.cost.plus(added);
        s.costBRL = s.costBRL.plus(added.times(fx));
        break;
      }
      case "AMORTIZATION": {
        const a = opt(op.amount);
        if (!a || a.lte(0)) throw new PositionError("INVALID", "Informe o valor amortizado.");
        const reduce = Decimal.min(a, s.cost);
        const ratio = s.cost.isZero() ? ZERO : reduce.div(s.cost);
        s.costBRL = s.costBRL.minus(s.costBRL.times(ratio));
        s.cost = s.cost.minus(reduce);
        // valor recebido além do custo é ganho realizado
        if (a.gt(reduce)) {
          s.realized = s.realized.plus(a.minus(reduce));
          s.realizedBRL = s.realizedBRL.plus(a.minus(reduce).times(fx));
        }
        break;
      }
      case "DIVIDEND":
      case "JCP":
      case "INTEREST": {
        const a = opt(op.amount);
        if (!a || a.lte(0)) throw new PositionError("INVALID", "Informe o valor do provento.");
        const net = a.minus(taxes).minus(fees);
        s.incomeGross = s.incomeGross.plus(a);
        s.incomeNet = s.incomeNet.plus(net);
        s.incomeNetBRL = s.incomeNetBRL.plus(net.times(fx));
        s.taxes = s.taxes.plus(taxes);
        break;
      }
      case "FEE": {
        const a = opt(op.amount) ?? ZERO;
        s.fees = s.fees.plus(a);
        s.realized = s.realized.minus(a);
        s.realizedBRL = s.realizedBRL.minus(a.times(fx));
        break;
      }
    }
    s.avgPrice = s.quantity.gt(0) ? s.cost.div(s.quantity) : null;
  }
  return s;
}

export interface Valuation {
  price: Decimal | null;
  marketValue: Decimal | null; // moeda do ativo
  marketValueBRL: Decimal | null;
  unrealized: Decimal | null; // moeda do ativo
  unrealizedPct: Decimal | null;
  /** Em reais: variação do preço do ativo convertida pelo câmbio atual. */
  priceEffectBRL: Decimal | null;
  /** Em reais: efeito do câmbio sobre o custo (câmbio atual − câmbio histórico). */
  fxEffectBRL: Decimal | null;
  /** Em reais: variação não realizada total = efeito preço + efeito câmbio. */
  unrealizedBRL: Decimal | null;
}

/**
 * Avalia a posição com um preço unitário (moeda do ativo) e o câmbio atual.
 * Sem preço, nada é estimado: os campos de mercado ficam nulos.
 */
export function valuePosition(s: PositionState, price: DecimalLike | null, fxNow: DecimalLike | null): Valuation {
  const p = price === null ? null : D(price);
  const fx = fxNow === null ? null : D(fxNow);
  if (!p) return { price: null, marketValue: null, marketValueBRL: null, unrealized: null, unrealizedPct: null, priceEffectBRL: null, fxEffectBRL: null, unrealizedBRL: null };
  const marketValue = s.quantity.times(p);
  const unrealized = marketValue.minus(s.cost);
  const unrealizedPct = s.cost.gt(0) ? unrealized.div(s.cost) : null;
  if (!fx) return { price: p, marketValue, marketValueBRL: null, unrealized, unrealizedPct, priceEffectBRL: null, fxEffectBRL: null, unrealizedBRL: null };
  const marketValueBRL = marketValue.times(fx);
  const priceEffectBRL = unrealized.times(fx);
  // Sem câmbio de alguma compra, o custo em reais é desconhecido: não dá para separar o efeito cambial.
  if (s.missingFx) return { price: p, marketValue, marketValueBRL, unrealized, unrealizedPct, priceEffectBRL, fxEffectBRL: null, unrealizedBRL: priceEffectBRL };
  const fxEffectBRL = s.cost.times(fx).minus(s.costBRL);
  return { price: p, marketValue, marketValueBRL, unrealized, unrealizedPct, priceEffectBRL, fxEffectBRL, unrealizedBRL: priceEffectBRL.plus(fxEffectBRL) };
}

/** Yield on cost: proventos líquidos dos últimos 12 meses ÷ custo atual. */
export function yieldOnCost(incomeLast12m: DecimalLike, cost: DecimalLike): Decimal | null {
  const c = D(cost);
  return c.gt(0) ? D(incomeLast12m).div(c) : null;
}
