import { z } from "zod";
import { hexColor, idString, isoDateString, moneyString, optionalText } from "@/lib/form-schemas";
import { ACCOUNT_TYPES, SUPPORTED_CURRENCIES } from "./domain/catalog";

export const institutionInputSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome").max(60),
  kind: z.enum(["BANK", "BROKER", "BOTH", "OTHER"]).default("BANK"),
  color: hexColor.default("#5a6f74"),
});

/**
 * Conta: ou escolhe uma instituição existente (institutionId) ou cria uma nova pelo nome.
 */
export const accountInputSchema = z
  .object({
    institutionId: z.string().trim().optional().default(""),
    newInstitutionName: z.string().trim().max(60).optional().default(""),
    newInstitutionColor: hexColor.optional(),
    name: z.string().trim().min(1, "Dê um nome à conta").max(60),
    type: z.enum(ACCOUNT_TYPES),
    currency: z.enum(SUPPORTED_CURRENCIES),
    agency: optionalText(20),
    accountNumber: optionalText(40),
    openingBalance: moneyString({ allowNegative: true, allowZero: true }),
    openingDate: isoDateString,
    notes: optionalText(500),
  })
  .refine((d) => d.institutionId || d.newInstitutionName, {
    path: ["institutionId"],
    message: "Escolha a instituição ou digite o nome de uma nova",
  });

export type AccountInput = z.input<typeof accountInputSchema>;

export const accountUpdateSchema = z.object({
  id: idString,
  name: z.string().trim().min(1, "Dê um nome à conta").max(60),
  type: z.enum(ACCOUNT_TYPES),
  agency: optionalText(20),
  accountNumber: optionalText(40),
  notes: optionalText(500),
});

export const adjustBalanceSchema = z.object({
  accountId: idString,
  informedBalance: moneyString({ allowNegative: true, allowZero: true }),
  date: isoDateString,
});
