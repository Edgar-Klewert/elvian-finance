import { addMonths } from "@/lib/dates";
import { dayInMonth } from "@/modules/cards/domain/cycle";
import { D, Decimal, sum, type DecimalLike } from "@/lib/money";

export const DEBT_TYPES = ["LOAN", "FINANCING", "INSTALLMENT_PLAN", "PERSONAL", "OTHER"] as const;
export type DebtTypeValue = (typeof DEBT_TYPES)[number];
export const DEBT_TYPE_LABEL: Record<DebtTypeValue, string> = {
  LOAN: "Empréstimo",
  FINANCING: "Financiamento",
  INSTALLMENT_PLAN: "Parcelamento",
  PERSONAL: "Dívida pessoal",
  OTHER: "Outra obrigação",
};

/** Saldo devedor = saldo na data de referência − amortizações (ajustes entram com sinal). */
export function debtBalance(startBalance: DecimalLike, principals: DecimalLike[]): Decimal {
  return Decimal.max(D(startBalance).minus(sum(principals)), 0);
}

/**
 * Sugere a divisão de um pagamento entre juros e amortização:
 * juros do período = saldo × taxa mensal; o resto amortiza. Sempre editável pelo usuário.
 */
export function suggestSplit(balance: DecimalLike, monthlyRatePct: DecimalLike | null, payment: DecimalLike): { interest: Decimal; principal: Decimal } {
  const p = D(payment);
  if (!monthlyRatePct) return { interest: new Decimal(0), principal: Decimal.min(p, D(balance)) };
  const interest = Decimal.min(D(balance).times(D(monthlyRatePct)).div(100).toDecimalPlaces(2), p);
  return { interest, principal: p.minus(interest) };
}

/** Próximo vencimento a partir de hoje (inclusive), pelo dia de vencimento. */
export function nextDueDate(today: string, dueDay: number): string {
  const thisMonth = dayInMonth(today.slice(0, 7), dueDay);
  return thisMonth >= today ? thisMonth : dayInMonth(addMonths(today.slice(0, 7), 1), dueDay);
}
