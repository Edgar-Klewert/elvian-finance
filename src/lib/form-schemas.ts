import { z } from "zod";
import { isIsoDate } from "./dates";
import { parseMoneyInput } from "./money";

/** Campos reutilizados em formulários (validados igualmente no cliente e no servidor). */
export const moneyString = (opts: { allowNegative?: boolean; allowZero?: boolean } = {}) =>
  z
    .string()
    .trim()
    .min(1, "Informe o valor")
    .max(30, "Valor muito longo")
    .refine((v) => parseMoneyInput(v) !== null, "Valor inválido. Use o formato 1.234,56")
    .refine((v) => opts.allowNegative || !parseMoneyInput(v)?.isNegative(), "Use um valor positivo")
    .refine((v) => opts.allowZero || !parseMoneyInput(v)?.isZero(), "O valor não pode ser zero")
    .refine((v) => (parseMoneyInput(v)?.abs().lt("1e14") ?? true), "Valor fora do limite");

export const isoDateString = z.string().trim().refine(isIsoDate, "Data inválida");

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres`)
    .optional()
    .transform((v) => (v ? v : null));

export const idString = z.string().trim().min(1).max(40).regex(/^[a-z0-9]+$/i, "Identificador inválido");

export const hexColor = z.string().trim().regex(/^#[0-9a-f]{6}$/i, "Cor inválida");
