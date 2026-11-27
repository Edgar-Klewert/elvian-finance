import { addMonths } from "@/lib/dates";
import { dayInMonth } from "@/modules/cards/domain/cycle";
import { D, Decimal, sum, type DecimalLike } from "@/lib/money";

export const DEBT_TYPES = [
  "LOAN",
  "FINANCING",
  "INSTALLMENT_PLAN",
  "PERSONAL",
  "OTHER",
] as const;
export type DebtTypeValue = (typeof DEBT_TYPES)[number];
export const DEBT_TYPE_LABEL: Record<DebtTypeValue, string> = {
  LOAN: "Empréstimo",
  FINANCING: "Financiamento",
  INSTALLMENT_PLAN: "Parcelamento",
  PERSONAL: "Com uma pessoa",
  OTHER: "Outra obrigação",
};

/** Saldo devedor = saldo na data de referência − amortizações (ajustes entram com sinal). */
export function debtBalance(
  startBalance: DecimalLike,
  principals: DecimalLike[],
): Decimal {
  return Decimal.max(D(startBalance).minus(sum(principals)), 0);
}

/**
 * Sugere a divisão de um pagamento entre juros e amortização:
 * juros do período = saldo × taxa mensal; o resto amortiza. Sempre editável pelo usuário.
 */
export function suggestSplit(
  balance: DecimalLike,
  monthlyRatePct: DecimalLike | null,
  payment: DecimalLike,
): { interest: Decimal; principal: Decimal } {
  const p = D(payment);
  if (!monthlyRatePct)
    return { interest: new Decimal(0), principal: Decimal.min(p, D(balance)) };
  const interest = Decimal.min(
    D(balance).times(D(monthlyRatePct)).div(100).toDecimalPlaces(2),
    p,
  );
  return { interest, principal: p.minus(interest) };
}

/** Próximo vencimento a partir de hoje (inclusive), pelo dia de vencimento. */
export function nextDueDate(today: string, dueDay: number): string {
  const thisMonth = dayInMonth(today.slice(0, 7), dueDay);
  return thisMonth >= today
    ? thisMonth
    : dayInMonth(addMonths(today.slice(0, 7), 1), dueDay);
}

export type InstallmentStatus = "PAID" | "OVERDUE" | "NEXT" | "UPCOMING";
export interface ScheduledInstallment {
  number: number;
  due: string;
  amount: Decimal;
  status: InstallmentStatus;
}

/**
 * Cronograma de parcelas: vencimento de cada uma (1ª parcela + n meses, no mesmo dia, ajustado ao fim do mês),
 * valor e situação. As primeiras `paidCount` são consideradas pagas.
 * Sem a data da 1ª parcela, usa o dia de vencimento a partir da data de referência do saldo.
 */
export function installmentSchedule(
  d: {
    totalInstallments: number;
    installmentAmount: DecimalLike | null;
    originalAmount: DecimalLike;
    firstDueDate: string | null;
    dueDay: number | null;
    startDate: string;
    paidInstallmentsStart: number;
  },
  paidCount: number,
  today: string,
): ScheduledInstallment[] {
  const n = d.totalInstallments;
  let first: string | null = d.firstDueDate;
  if (!first && d.dueDay) {
    // a primeira parcela ainda não paga na data de referência vence no próximo dia de vencimento
    const nextOpen = nextDueDate(d.startDate, d.dueDay);
    first = dayInMonth(
      addMonths(nextOpen.slice(0, 7), -d.paidInstallmentsStart),
      d.dueDay,
    );
  }
  if (!first) return [];
  const day = Number(first.slice(8, 10));
  const amount = d.installmentAmount
    ? D(d.installmentAmount)
    : D(d.originalAmount).div(n).toDecimalPlaces(2);
  const out: ScheduledInstallment[] = [];
  let nextMarked = false;
  for (let k = 1; k <= n; k++) {
    const due = dayInMonth(addMonths(first.slice(0, 7), k - 1), day);
    let status: InstallmentStatus;
    if (k <= paidCount) status = "PAID";
    else if (due < today) status = "OVERDUE";
    else if (!nextMarked) {
      status = "NEXT";
      nextMarked = true;
    } else status = "UPCOMING";
    out.push({ number: k, due, amount, status });
  }
  return out;
}
