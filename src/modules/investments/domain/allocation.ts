/**
 * Metas de alocação por classe e sugestão de rebalanceamento.
 * Valores em reais (o exterior entra convertido pelo câmbio do dia, como no resto da carteira).
 */
import { D, Decimal, type DecimalLike } from "@/lib/money";
import { ASSET_CATEGORIES, type AssetCategoryValue } from "./catalog";

export const ALLOCATION_CLASSES = [
  { key: "RENDA_FIXA", label: "Renda fixa", hint: "CDB, RDB, LCI/LCA, Tesouro, debêntures, caixinhas" },
  { key: "ACOES_BR", label: "Ações e ETFs no Brasil", hint: "Ações, ETFs, BDRs" },
  { key: "FII", label: "Fundos imobiliários", hint: "FIIs" },
  { key: "OUTROS_BR", label: "Fundos, previdência e outros", hint: "Fundos, previdência, cripto, COE" },
  { key: "EXTERIOR", label: "Exterior", hint: "Stocks, ETFs, REITs, bonds" },
] as const;

export type AllocationClass = (typeof ALLOCATION_CLASSES)[number]["key"];

export function classOf(category: AssetCategoryValue): AllocationClass {
  const c = ASSET_CATEGORIES[category];
  if (c.market === "INTL") return "EXTERIOR";
  if (category === "FII") return "FII";
  if (c.group === "FIXED") return "RENDA_FIXA";
  if (c.group === "VARIABLE") return "ACOES_BR";
  return "OUTROS_BR";
}

export interface AllocationRow {
  key: AllocationClass;
  label: string;
  value: Decimal;
  pct: Decimal; // % atual (0–100)
  target: Decimal | null; // meta (0–100)
  /** Quanto falta (+) ou sobra (−) para a meta, com a carteira de hoje. */
  gap: Decimal | null;
  /** Sugestão de aporte para a classe (só quando há valor de aporte). */
  contribution: Decimal | null;
}

/**
 * Sugere como dividir um aporte sem vender nada: primeiro cobre o que falta em cada classe para a meta
 * (considerando a carteira + o aporte); se o aporte não cobre tudo, divide em proporção ao que falta;
 * se sobra, distribui o resto pelas metas.
 */
export function splitContribution(values: Record<string, Decimal>, targets: Record<string, Decimal>, amount: Decimal): Record<string, Decimal> {
  const keys = Object.keys(targets).filter((k) => targets[k]!.gt(0));
  const out: Record<string, Decimal> = Object.fromEntries(keys.map((k) => [k, new Decimal(0)]));
  if (!amount.gt(0) || !keys.length) return out;
  const total = Object.values(values).reduce((a, v) => a.plus(v), new Decimal(0)).plus(amount);
  const need = Object.fromEntries(keys.map((k) => [k, Decimal.max(targets[k]!.div(100).times(total).minus(values[k] ?? 0), 0)]));
  const needSum = Object.values(need).reduce((a, v) => a.plus(v), new Decimal(0));
  if (needSum.gte(amount)) {
    for (const k of keys) out[k] = needSum.isZero() ? new Decimal(0) : amount.times(need[k]!).div(needSum);
  } else {
    const rest = amount.minus(needSum);
    const tSum = keys.reduce((a, k) => a.plus(targets[k]!), new Decimal(0));
    for (const k of keys) out[k] = need[k]!.plus(rest.times(targets[k]!).div(tSum));
  }
  // Centavos: arredonda e joga a diferença na maior parcela
  const rounded = Object.fromEntries(keys.map((k) => [k, out[k]!.toDecimalPlaces(2, Decimal.ROUND_DOWN)]));
  const diff = amount.minus(Object.values(rounded).reduce((a, v) => a.plus(v), new Decimal(0)));
  const biggest = keys.reduce((a, k) => (rounded[k]!.gt(rounded[a]!) ? k : a), keys[0]!);
  rounded[biggest] = rounded[biggest]!.plus(diff);
  return rounded;
}

export function buildAllocation(values: Partial<Record<AllocationClass, DecimalLike>>, targets: Partial<Record<AllocationClass, DecimalLike>>, contribution?: Decimal | null): AllocationRow[] {
  const v = Object.fromEntries(ALLOCATION_CLASSES.map((c) => [c.key, D(values[c.key] ?? 0)])) as Record<AllocationClass, Decimal>;
  const total = Object.values(v).reduce((a, x) => a.plus(x), new Decimal(0));
  const hasTargets = Object.values(targets).some((t) => t !== undefined && D(t).gt(0));
  const t = Object.fromEntries(ALLOCATION_CLASSES.map((c) => [c.key, D(targets[c.key] ?? 0)])) as Record<AllocationClass, Decimal>;
  const split = hasTargets && contribution?.gt(0) ? splitContribution(v, t, contribution) : null;
  return ALLOCATION_CLASSES.map((c) => ({
    key: c.key,
    label: c.label,
    value: v[c.key],
    pct: total.gt(0) ? v[c.key].div(total).times(100) : new Decimal(0),
    target: hasTargets ? t[c.key] : null,
    gap: hasTargets ? t[c.key].div(100).times(total).minus(v[c.key]) : null,
    contribution: split ? (split[c.key] ?? new Decimal(0)) : null,
  }));
}

/** As metas precisam somar 100% (ou estar todas vazias para remover). */
export function validateTargets(targets: Record<string, Decimal>): string | null {
  const sum = Object.values(targets).reduce((a, v) => a.plus(v), new Decimal(0));
  if (sum.isZero()) return null;
  if (Object.values(targets).some((v) => v.lt(0) || v.gt(100))) return "Cada meta deve ficar entre 0% e 100%.";
  if (!sum.minus(100).abs().lte("0.01")) return `As metas somam ${sum.toDecimalPlaces(2).toString().replace(".", ",")}%; precisam somar 100%.`;
  return null;
}
