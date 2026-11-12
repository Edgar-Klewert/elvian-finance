import { D, Decimal, sum, type DecimalLike } from "@/lib/money";

export const TRANSACTION_KINDS = ["INCOME", "EXPENSE", "TRANSFER_OUT", "TRANSFER_IN", "ADJUSTMENT", "INVESTMENT_OUT", "INVESTMENT_IN", "INVESTMENT_INCOME", "CARD_PAYMENT", "DEBT_PAYMENT"] as const;
export type TxKind = (typeof TRANSACTION_KINDS)[number];

export const KIND_LABEL: Record<TxKind, string> = {
  INCOME: "Entrada",
  EXPENSE: "Saída",
  TRANSFER_OUT: "Transferência enviada",
  TRANSFER_IN: "Transferência recebida",
  ADJUSTMENT: "Ajuste de saldo",
  INVESTMENT_OUT: "Aplicação em investimento",
  INVESTMENT_IN: "Resgate de investimento",
  INVESTMENT_INCOME: "Provento de investimento",
  CARD_PAYMENT: "Pagamento de fatura",
  DEBT_PAYMENT: "Pagamento de dívida",
};

/** Lançamentos gerados por outro módulo (investimentos, cartões, dívidas): editados só na origem. */
export const isLinkedKind = (k: TxKind) => k === "INVESTMENT_OUT" || k === "INVESTMENT_IN" || k === "INVESTMENT_INCOME" || k === "CARD_PAYMENT" || k === "DEBT_PAYMENT";

/** Para onde levar o usuário para alterar um lançamento vinculado. */
export const LINKED_ORIGIN: Partial<Record<TxKind, { href: string; label: string }>> = {
  INVESTMENT_OUT: { href: "/investimentos/nacional", label: "Investimentos" },
  INVESTMENT_IN: { href: "/investimentos/nacional", label: "Investimentos" },
  INVESTMENT_INCOME: { href: "/investimentos/proventos", label: "Investimentos" },
  CARD_PAYMENT: { href: "/cartoes", label: "Cartões" },
  DEBT_PAYMENT: { href: "/dividas", label: "Dívidas" },
};

/** Lançamentos gerados por operações de investimento: editados só pela tela de investimentos. */
export const isInvestmentKind = (k: TxKind) => k === "INVESTMENT_OUT" || k === "INVESTMENT_IN" || k === "INVESTMENT_INCOME";

/** Só estes tipos contam como receita/despesa. Transferências e ajustes não alteram o resultado do mês. */
export const isIncomeOrExpense = (k: TxKind) => k === "INCOME" || k === "EXPENSE" || k === "INVESTMENT_INCOME";

/**
 * Converte o valor digitado (sempre positivo) no efeito com sinal sobre o saldo.
 * Ajuste é o único que aceita valor com sinal.
 */
export function signedAmount(kind: TxKind, value: DecimalLike): Decimal {
  const v = D(value);
  if (kind === "ADJUSTMENT") {
    if (v.isZero()) throw new Error("O ajuste não pode ser zero.");
    return v;
  }
  if (v.lte(0)) throw new Error("O valor deve ser maior que zero.");
  return kind === "INCOME" || kind === "TRANSFER_IN" || kind === "INVESTMENT_IN" || kind === "INVESTMENT_INCOME" ? v : v.negated();
}

/** Confere se o sinal gravado é coerente com o tipo (invariante do livro de lançamentos). */
export function isSignConsistent(kind: TxKind, amount: DecimalLike): boolean {
  const v = D(amount);
  if (v.isZero()) return false;
  if (kind === "ADJUSTMENT") return true;
  return kind === "INCOME" || kind === "TRANSFER_IN" || kind === "INVESTMENT_IN" || kind === "INVESTMENT_INCOME" ? v.gt(0) : v.lt(0);
}

/** Saldo = saldo inicial + soma dos lançamentos (já com sinal). */
export function computeBalance(openingBalance: DecimalLike, amounts: DecimalLike[]): Decimal {
  return D(openingBalance).plus(sum(amounts));
}

/** Diferença a lançar como ajuste para que o saldo calculado vire o saldo informado. */
export function adjustmentDelta(computed: DecimalLike, informed: DecimalLike): Decimal {
  return D(informed).minus(D(computed));
}

export interface SummaryRow {
  kind: TxKind;
  amount: DecimalLike;
}

/** Receitas, despesas (positivas) e resultado, ignorando transferências e ajustes. */
export function summarize(rows: SummaryRow[]) {
  let income = new Decimal(0);
  let expense = new Decimal(0);
  for (const r of rows) {
    if (r.kind === "INCOME" || r.kind === "INVESTMENT_INCOME") income = income.plus(D(r.amount));
    else if (r.kind === "EXPENSE") expense = expense.plus(D(r.amount).abs());
  }
  return { income, expense, result: income.minus(expense) };
}
