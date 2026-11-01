import { z } from "zod";
import { hexColor, idString } from "@/lib/form-schemas";

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome").max(40),
  kind: z.enum(["INCOME", "EXPENSE"]),
  parentId: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null),
  color: hexColor.optional(),
});

export const categoryRenameSchema = z.object({ id: idString, name: z.string().trim().min(1, "Informe o nome").max(40) });
