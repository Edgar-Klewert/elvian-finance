import { addMonths } from "@/lib/dates";
import { D, Decimal, type DecimalLike } from "@/lib/money";

/**
 * Ciclo da fatura.
 * - A fatura é identificada pelo mês em que FECHA ("AAAA-MM").
 * - Compra feita no dia do fechamento ou depois entra na fatura seguinte (o "melhor dia de compra").
 * - Vencimento: se o dia de vencimento é maior que o de fechamento, vence no mesmo mês; senão, no mês seguinte.
 * - Dias inexistentes (31 em fevereiro) usam o último dia do mês.
 */

export function dayInMonth(month: string, day: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

export const closingDate = (month: string, closingDay: number) => dayInMonth(month, closingDay);

export function dueDate(month: string, closingDay: number, dueDay: number): string {
  return dueDay > closingDay ? dayInMonth(month, dueDay) : dayInMonth(addMonths(month, 1), dueDay);
}

/** Mês pelo qual os bancos chamam a fatura: o do vencimento ("fatura de dezembro" vence em 05/12). */
export const invoiceDueMonth = (month: string, closingDay: number, dueDay: number) => dueDate(month, closingDay, dueDay).slice(0, 7);

/** "dezembro de 2026" */
export function invoiceLabel(month: string, closingDay: number, dueDay: number): string {
  const due = invoiceDueMonth(month, closingDay, dueDay);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${due}-01T00:00:00Z`));
}

export function invoiceMonthFor(purchaseDate: string, closingDay: number): string {
  const month = purchaseDate.slice(0, 7);
  return purchaseDate >= closingDate(month, closingDay) ? addMonths(month, 1) : month;
}

/** Divide em parcelas com centavos exatos: a diferença do arredondamento vai para a 1ª parcela. */
export function splitInstallments(total: DecimalLike, n: number): Decimal[] {
  if (!Number.isInteger(n) || n < 1 || n > 72) throw new Error("Número de parcelas inválido.");
  const t = D(total);
  const base = t.div(n).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  const first = t.minus(base.times(n - 1));
  return Array.from({ length: n }, (_, i) => (i === 0 ? first : base));
}

export type InvoiceStatus = "OPEN" | "CLOSED" | "PAID" | "OVERDUE" | "EMPTY";

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  OPEN: "Aberta",
  CLOSED: "Fechada",
  PAID: "Paga",
  OVERDUE: "Vencida",
  EMPTY: "Sem lançamentos",
};

export function invoiceStatus(opts: { total: DecimalLike; paid: DecimalLike; month: string; closingDay: number; dueDay: number; today: string }): InvoiceStatus {
  const total = D(opts.total);
  const paid = D(opts.paid);
  if (total.lte(0) && paid.lte(0)) return "EMPTY";
  if (paid.gte(total)) return "PAID";
  if (opts.today < closingDate(opts.month, opts.closingDay)) return "OPEN";
  if (opts.today <= dueDate(opts.month, opts.closingDay, opts.dueDay)) return "CLOSED";
  return "OVERDUE";
}
