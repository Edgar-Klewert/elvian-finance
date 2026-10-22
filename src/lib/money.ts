import Decimal from "decimal.js";

/**
 * Aritmética monetária com decimal.js — nunca `number` em cálculos financeiros.
 * Valores monetários: 4 casas no banco, arredondamento bancário (half-even) na exibição.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

export { Decimal };
export type DecimalLike = Decimal | string | number | { toString(): string };

export const D = (v: DecimalLike): Decimal => (v instanceof Decimal ? v : new Decimal(v.toString()));

export const sum = (values: DecimalLike[]): Decimal => values.reduce<Decimal>((acc, v) => acc.plus(D(v)), new Decimal(0));

/** Arredonda para centavos (ou casas da moeda) — use apenas para exibição/liquidação. */
export const roundMoney = (v: DecimalLike, places = 2): Decimal => D(v).toDecimalPlaces(places, Decimal.ROUND_HALF_EVEN);

export const ISO_CURRENCIES = ["BRL", "USD", "EUR", "GBP", "CHF", "JPY", "CAD", "AUD"] as const;
export type Currency = (typeof ISO_CURRENCIES)[number] | (string & {});

/** Formata em pt-BR sem converter para float antes de arredondar. */
export function formatMoney(v: DecimalLike, currency: Currency = "BRL", locale = "pt-BR"): string {
  const rounded = roundMoney(v, 2);
  // Intl aceita string numérica (ES2023), preservando precisão.
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(rounded.toFixed(2) as unknown as number);
}

export function formatPercent(v: DecimalLike, digits = 2, locale = "pt-BR"): string {
  return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
    D(v).toFixed(digits + 2) as unknown as number,
  );
}
