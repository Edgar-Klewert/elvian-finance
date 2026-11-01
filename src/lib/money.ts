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

/**
 * Interpreta valores digitados ou vindos de extratos, sem passar por float:
 * "1.234,56", "1234,56", "-R$ 1.234,56", "(1.234,56)", "1,234.56", "1234.56", "R$ 10".
 * Retorna null se não for um número válido.
 */
export function parseMoneyInput(raw: string): Decimal | null {
  let v = raw.trim().replace(/\s| /g, "");
  if (!v) return null;
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  }
  if (v.startsWith("-")) {
    negative = !negative;
    v = v.slice(1);
  } else if (v.endsWith("-")) {
    negative = !negative;
    v = v.slice(0, -1);
  }
  v = v.replace(/^(R\$|US\$|\$|€|£)/i, "");
  if (v.startsWith("-")) {
    negative = !negative;
    v = v.slice(1);
  }
  if (!/^[\d.,]+$/.test(v) || !/\d/.test(v)) return null;

  const lastComma = v.lastIndexOf(",");
  const lastDot = v.lastIndexOf(".");
  let normalized: string;
  if (lastComma > -1 && lastDot > -1) {
    // O separador que aparece por último é o decimal.
    normalized = lastComma > lastDot ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  } else if (lastComma > -1) {
    const commas = v.split(",").length - 1;
    const decimals = v.length - lastComma - 1;
    // "1,234,567" ou "1,234" (3 casas após vírgula única com mais dígitos antes) seria milhar en-US,
    // mas no Brasil vírgula é decimal: só tratamos como milhar quando há várias vírgulas.
    normalized = commas > 1 && decimals === 3 ? v.replace(/,/g, "") : v.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > -1) {
    const dots = v.split(".").length - 1;
    const decimals = v.length - lastDot - 1;
    // "1.234" e "1.234.567" são milhar pt-BR; "1234.5" ou "12.34" é decimal.
    normalized = dots > 1 || decimals === 3 ? v.replace(/\./g, "") : v;
  } else {
    normalized = v;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const d = new Decimal(normalized);
  return negative ? d.negated() : d;
}

/** Valor para inputs de formulário: "1234,56". */
export function toInputMoney(v: DecimalLike): string {
  return D(v).toFixed(2).replace(".", ",");
}
