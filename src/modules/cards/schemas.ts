import { z } from "zod";
import { idString, isoDateString, moneyString, optionalText } from "@/lib/form-schemas";

const day = z.coerce.number().int("Dia inválido").min(1, "Entre 1 e 31").max(31, "Entre 1 e 31");

export const CARD_BRANDS = ["VISA", "MASTERCARD", "ELO", "AMEX", "HIPERCARD", "OTHER"] as const;
export const BRAND_LABEL: Record<(typeof CARD_BRANDS)[number], string> = { VISA: "Visa", MASTERCARD: "Mastercard", ELO: "Elo", AMEX: "American Express", HIPERCARD: "Hipercard", OTHER: "Outra" };

const last4 = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || /^\d{4}$/.test(v), "Informe só os 4 últimos dígitos");

export const cardInputSchema = z
  .object({
    issuerId: z.string().trim().optional().default(""),
    newIssuerName: z.string().trim().max(60).optional().default(""),
    name: z.string().trim().min(1, "Dê um nome ao cartão").max(60),
    brand: z.enum(CARD_BRANDS),
    last4,
    limit: moneyString({ allowZero: true }),
    closingDay: day,
    dueDay: day,
  })
  .refine((d) => d.issuerId || d.newIssuerName, { path: ["issuerId"], message: "Escolha o banco emissor" });

export const cardUpdateSchema = z.object({
  id: idString,
  name: z.string().trim().min(1, "Dê um nome ao cartão").max(60),
  brand: z.enum(CARD_BRANDS),
  last4,
  limit: moneyString({ allowZero: true }),
  closingDay: day,
  dueDay: day,
});

export const purchaseInputSchema = z.object({
  cardId: idString,
  description: z.string().trim().min(1, "Descreva a compra").max(200),
  date: isoDateString,
  amountMode: z.enum(["TOTAL", "INSTALLMENT"]),
  amount: moneyString(),
  installments: z.coerce.number().int("Número inteiro").min(1, "Mínimo 1").max(72, "Máximo 72"),
  categoryId: z.string().trim().optional().transform((v) => v || null),
  notes: optionalText(500),
});

export const invoicePaymentSchema = z.object({
  cardId: idString,
  invoiceMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Fatura inválida"),
  amount: moneyString(),
  date: isoDateString,
  accountId: z.string().trim().optional().transform((v) => v || null),
});
