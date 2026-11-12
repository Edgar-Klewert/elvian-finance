import { z } from "zod";
import { idString, isoDateString, moneyString, optionalText } from "@/lib/form-schemas";
import { isMonth, isIsoDate } from "@/lib/dates";

const base = {
  accountId: idString,
  date: isoDateString,
  description: z.string().trim().min(1, "Descreva o lançamento").max(200),
  notes: optionalText(500),
};

/** Entrada, saída e ajuste. O valor é sempre digitado positivo; o tipo define o sinal. */
export const transactionInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("INCOME"), ...base, amount: moneyString(), categoryId: z.string().trim().optional() }),
  z.object({ kind: z.literal("EXPENSE"), ...base, amount: moneyString(), categoryId: z.string().trim().optional() }),
  z.object({
    kind: z.literal("ADJUSTMENT"),
    ...base,
    amount: moneyString(),
    direction: z.enum(["UP", "DOWN"]),
  }),
  z.object({
    kind: z.literal("TRANSFER"),
    ...base,
    amount: moneyString(),
    toAccountId: idString,
  }),
]);
export type TransactionInput = z.input<typeof transactionInputSchema>;

export const transactionUpdateSchema = z.object({
  id: idString,
  date: isoDateString,
  description: z.string().trim().min(1, "Descreva o lançamento").max(200),
  amount: moneyString(),
  categoryId: z.string().trim().optional(),
  notes: optionalText(500),
});

const optionalDate = z
  .string()
  .optional()
  .transform((v) => (v && isIsoDate(v) ? v : undefined));

/** Filtros vindos da URL: valores inválidos são ignorados, nunca quebram a página. */
export const transactionFiltersSchema = z.object({
  from: optionalDate,
  to: optionalDate,
  month: z
    .string()
    .optional()
    .transform((v) => (v && isMonth(v) ? v : undefined)),
  accountId: z.string().max(40).optional(),
  institutionId: z.string().max(40).optional(),
  categoryId: z.string().max(40).optional(),
  kind: z.enum(["INCOME", "EXPENSE", "TRANSFER", "ADJUSTMENT", "INVESTMENT", "PAYMENTS"]).optional().catch(undefined),
  min: z.string().max(30).optional(),
  max: z.string().max(30).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional().catch(1),
});
export type TransactionFilters = z.output<typeof transactionFiltersSchema>;
