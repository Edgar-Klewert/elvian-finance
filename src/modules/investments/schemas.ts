import { z } from "zod";
import { idString, isoDateString, optionalText } from "@/lib/form-schemas";
import { parseMoneyInput } from "@/lib/money";
import { CATEGORY_KEYS, OPERATION_TYPES } from "./domain/catalog";

/** Número decimal digitado (aceita 1.234,56). Vazio → null. */
const decimalField = (opts: { positive?: boolean; allowZero?: boolean } = {}) =>
  z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || parseMoneyInput(v) !== null, "Número inválido")
    .refine((v) => v === null || !parseMoneyInput(v)!.isNegative(), "Use um valor positivo")
    .refine((v) => v === null || opts.allowZero || !opts.positive || !parseMoneyInput(v)!.isZero(), "Deve ser maior que zero");

export const newAssetSchema = z.object({
  market: z.enum(["BR", "INTL"]),
  category: z.enum(CATEGORY_KEYS as [string, ...string[]]),
  ticker: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .regex(/^[A-Z0-9.\-^=]*$/, "Use só letras, números, ponto ou hífen")
    .optional()
    .transform((v) => (v ? v : null)),
  name: z.string().trim().min(1, "Informe o nome do ativo").max(100),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Moeda inválida"),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "País inválido (2 letras)"),
  exchange: optionalText(30),
  sector: optionalText(60),
});

export const operationInputSchema = z
  .object({
    // Posição existente OU ativo (existente/novo) + corretora (existente/nova)
    positionId: z.string().trim().optional().transform((v) => v || null),
    assetId: z.string().trim().optional().transform((v) => v || null),
    newAsset: newAssetSchema.optional().nullable(),
    brokerId: z.string().trim().optional().transform((v) => v || null),
    newBrokerName: z.string().trim().max(60).optional().transform((v) => v || null),

    type: z.enum(OPERATION_TYPES),
    date: isoDateString,
    quantity: decimalField({ positive: true }),
    unitPrice: decimalField({ allowZero: true }),
    amount: decimalField({ positive: true }),
    fees: decimalField({ allowZero: true }),
    taxes: decimalField({ allowZero: true }),
    factor: decimalField({ positive: true }),
    fxRate: decimalField({ positive: true }),
    fxSource: optionalText(60),
    accountId: z.string().trim().optional().transform((v) => v || null),
    notes: optionalText(500),
  })
  .superRefine((d, ctx) => {
    if (!d.positionId && !d.assetId && !d.newAsset) ctx.addIssue({ code: "custom", path: ["assetId"], message: "Escolha ou cadastre o ativo" });
    if (!d.positionId && !d.brokerId && !d.newBrokerName) ctx.addIssue({ code: "custom", path: ["brokerId"], message: "Escolha a corretora" });
    const need = (field: "quantity" | "unitPrice" | "amount" | "factor", msg: string) => {
      if (d[field] === null) ctx.addIssue({ code: "custom", path: [field], message: msg });
    };
    if (d.type === "BUY" || d.type === "SELL") {
      need("quantity", "Informe a quantidade");
      need("unitPrice", "Informe o preço unitário");
    }
    if (d.type === "BONUS") need("quantity", "Informe a quantidade recebida");
    if (d.type === "SPLIT" || d.type === "REVERSE_SPLIT") need("factor", "Informe o fator");
    if (["DIVIDEND", "JCP", "INTEREST", "AMORTIZATION", "FEE"].includes(d.type)) need("amount", "Informe o valor");
  });

export type OperationInput = z.input<typeof operationInputSchema>;

export const manualPriceSchema = z.object({
  positionId: idString,
  mode: z.enum(["UNIT", "TOTAL"]),
  value: z
    .string()
    .trim()
    .min(1, "Informe o valor")
    .refine((v) => {
      const d = parseMoneyInput(v);
      return d !== null && d.gt(0);
    }, "Informe um valor maior que zero"),
});

export const noteSchema = z.object({ assetId: idString, body: z.string().trim().min(1, "Escreva a nota").max(2000) });

export const brokerSchema = z.object({ name: z.string().trim().min(1, "Informe o nome").max(60) });
