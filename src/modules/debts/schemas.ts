import { z } from "zod";
import {
  idString,
  isoDateString,
  moneyString,
  optionalText,
} from "@/lib/form-schemas";
import { parseMoneyInput } from "@/lib/money";
import { DEBT_TYPES } from "./domain/debt";

const optionalMoney = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null)
  .refine(
    (v) =>
      v === null ||
      (parseMoneyInput(v) !== null && !parseMoneyInput(v)!.isNegative()),
    "Valor inválido",
  );
const optionalInt = (min: number, max: number) =>
  z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => (v === undefined || v === "" ? null : Number(v)))
    .refine(
      (v) => v === null || (Number.isInteger(v) && v >= min && v <= max),
      `Entre ${min} e ${max}`,
    );

export const debtInputSchema = z
  .object({
    name: z.string().trim().min(1, "Dê um nome").max(80),
    creditor: z.string().trim().min(1, "Informe o credor").max(80),
    type: z.enum(DEBT_TYPES),
    originalAmount: moneyString(),
    // vazio = calcula: valor total − parcelas já pagas
    currentBalance: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || null),
    balanceDate: isoDateString,
    firstDueDate: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || null),
    monthlyRate: optionalMoney,
    totalInstallments: optionalInt(1, 600),
    paidInstallments: optionalInt(0, 600),
    installmentAmount: optionalMoney,
    dueDay: optionalInt(1, 31),
    contractDate: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || null),
    notes: optionalText(500),
  })
  .refine(
    (d) =>
      d.paidInstallments === null ||
      d.totalInstallments === null ||
      d.paidInstallments <= d.totalInstallments,
    { path: ["paidInstallments"], message: "Maior que o total de parcelas" },
  );

export const debtUpdateSchema = z.object({
  id: idString,
  name: z.string().trim().min(1).max(80),
  creditor: z.string().trim().min(1).max(80),
  monthlyRate: optionalMoney,
  totalInstallments: optionalInt(1, 600),
  installmentAmount: optionalMoney,
  dueDay: optionalInt(1, 31),
  firstDueDate: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null),
  notes: optionalText(500),
});

export const debtPaymentSchema = z.object({
  debtId: idString,
  date: isoDateString,
  amount: moneyString(),
  interest: optionalMoney, // vazio = calcular pela taxa
  countsInstallment: z.boolean().default(true),
  accountId: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null),
  notes: optionalText(300),
});

export const debtAdjustSchema = z.object({
  debtId: idString,
  date: isoDateString,
  informedBalance: moneyString({ allowZero: true }),
});
