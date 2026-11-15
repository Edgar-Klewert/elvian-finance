/**
 * Importação de histórico de um cartão a partir de um arquivo JSON (faturas antigas, parceladas e pagamentos).
 *
 * - Idempotente: cada compra recebe um externalId estável (prefixo:data:sequência no dia); rodar de novo não duplica.
 * - Compras lançadas à mão com a mesma data e o mesmo valor total no mesmo cartão são tratadas como duplicadas e puladas.
 * - Pagamentos iguais (mesma fatura, data e valor) também são pulados.
 * - Ajusta o cadastro do cartão (bandeira, final, limite, fechamento, vencimento, emissor) e recalcula as faturas das
 *   compras manuais que já existiam no cartão, já que o dia de fechamento pode ter mudado.
 * - Tudo roda numa transação. Sem `apply`, a transação é desfeita no final (simulação).
 *
 * O arquivo de dados com valores reais fica fora do Git (pasta private/).
 */
import { z } from "zod";
import type { Db } from "@/lib/db";
import { addMonths, dateOnly, isIsoDate, isMonth, toIsoDate } from "@/lib/dates";
import { D, Decimal } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { invoiceMonthFor, splitInstallments } from "./domain/cycle";

const money = z.string().regex(/^\d+(\.\d{1,2})?$/, "Use valores como 123.45");
/** Lançamentos podem ser negativos (estornos, créditos, saldo levado para a fatura seguinte). */
const signedMoney = z.string().regex(/^-?\d+(\.\d{1,2})?$/, "Use valores como 123.45 ou -10.00");
const isoDate = z.string().refine(isIsoDate, "Data inválida (AAAA-MM-DD)");
const month = z.string().refine(isMonth, "Mês inválido (AAAA-MM)");

export const historyFileSchema = z.object({
  version: z.literal(1),
  source: z.string().optional(),
  card: z.object({
    match: z.string().min(1),
    keyPrefix: z.string().regex(/^[a-z0-9-]+$/),
    brand: z.enum(["VISA", "MASTERCARD", "ELO", "AMEX", "HIPERCARD", "OTHER"]),
    last4: z.string().regex(/^\d{4}$/),
    limit: money,
    closingDay: z.number().int().min(1).max(31),
    dueDay: z.number().int().min(1).max(31),
    issuer: z.string().min(1),
  }),
  purchases: z
    .array(
      z.object({
        date: isoDate,
        description: z.string().min(1).max(200),
        amount: signedMoney,
        installments: z.number().int().min(1).max(72),
        category: z.string().nullable().optional(),
        notes: z.string().max(500).optional(),
        /** Saldo não pago da fatura anterior: entra na fatura, mas não é despesa. */
        balanceCarry: z.boolean().optional(),
        /** Parcelas explícitas (número, valor e fatura). Sem isto, divide o valor e calcula as faturas pelo dia de fechamento. */
        parts: z
          .array(z.object({ number: z.number().int().min(1).max(72), amount: signedMoney, invoiceMonth: month }))
          .min(1)
          .max(72)
          .optional(),
      }),
    )
    .max(5000),
  payments: z
    .array(z.object({ invoiceMonth: month, date: isoDate, amount: money, note: z.string().max(300).optional(), advance: z.boolean().optional() }))
    .max(2000),
  expectedInvoiceCharges: z.record(month, money).optional(),
  expectedInvoiceRemaining: z.record(month, money).optional(),
});
export type HistoryFile = z.infer<typeof historyFileSchema>;

export type InvoiceCheck = { month: string; charges: string; paid: string; remaining: string; expectedCharges?: string; expectedRemaining?: string; ok: boolean };

export type HistoryImportReport = {
  applied: boolean;
  card: { id: string; name: string; created: boolean };
  purchasesCreated: number;
  purchasesAlreadyImported: number;
  purchasesManualDuplicates: { date: string; amount: string; description: string }[];
  /** Lançamentos manuais com o valor de UMA parcela de uma compra parcelada importada: substituídos (excluídos). */
  manualInstallmentEntriesReplaced: { date: string; amount: string; description: string }[];
  paymentsCreated: number;
  paymentsSkipped: number;
  manualPurchasesRecomputed: number;
  uncategorized: string[];
  invoices: InvoiceCheck[];
};

function partsFor(item: HistoryFile["purchases"][number], closingDay: number): { number: number; amount: Decimal; invoiceMonth: string }[] {
  if (item.parts) return item.parts.map((x) => ({ number: x.number, amount: D(x.amount), invoiceMonth: x.invoiceMonth }));
  const first = invoiceMonthFor(item.date, closingDay);
  return splitInstallments(D(item.amount), item.installments).map((amount, i) => ({ number: i + 1, amount, invoiceMonth: addMonths(first, i) }));
}

class Rollback extends Error {
  constructor(public report: HistoryImportReport) {
    super("rollback");
  }
}

const dec = (v: Decimal) => new Prisma.Decimal(v.toFixed(4));
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

export async function importCardHistory(
  db: Db,
  userId: string,
  raw: unknown,
  opts: { apply: boolean; cardName?: string },
): Promise<HistoryImportReport> {
  const file = historyFileSchema.parse(raw);
  try {
    return await db.$transaction(
      async (tx) => {
        const report = await run(tx, userId, file, opts.cardName);
        if (!opts.apply) throw new Rollback(report);
        await tx.auditLog.create({
          data: { userId, action: "card.history.import", entity: "CreditCard", entityId: report.card.id, metadata: { purchases: report.purchasesCreated, payments: report.paymentsCreated } },
        });
        return { ...report, applied: true };
      },
      { maxWait: 15_000, timeout: 120_000 },
    );
  } catch (e) {
    if (e instanceof Rollback) return e.report;
    throw e;
  }
}

async function run(tx: Prisma.TransactionClient, userId: string, file: HistoryFile, cardName?: string): Promise<HistoryImportReport> {
  const spec = file.card;

  // Emissor (banco)
  const banks = await tx.institution.findMany({ where: { userId, kind: "BANK" } });
  let issuer = banks.find((b) => norm(b.name) === norm(spec.issuer));
  issuer ??= await tx.institution.create({ data: { userId, kind: "BANK", name: spec.issuer, color: "#ff7a00" } });

  // Cartão
  const cards = await tx.creditCard.findMany({ where: { userId, archivedAt: null }, orderBy: { createdAt: "asc" } });
  const candidates = cardName
    ? cards.filter((c) => norm(c.name) === norm(cardName))
    : cards.filter((c) => norm(c.name).includes(norm(spec.match)));
  if (candidates.length > 1) {
    throw new Error(`Mais de um cartão combina com "${cardName ?? spec.match}": ${candidates.map((c) => c.name).join(", ")}. Use --cartao "Nome exato".`);
  }
  if (cardName && candidates.length === 0) throw new Error(`Cartão "${cardName}" não encontrado.`);
  let created = false;
  let card = candidates[0];
  const fields = { brand: spec.brand, last4: spec.last4, limit: dec(D(spec.limit)), closingDay: spec.closingDay, dueDay: spec.dueDay, issuerId: issuer.id };
  if (card) {
    card = await tx.creditCard.update({ where: { id: card.id }, data: fields });
  } else {
    card = await tx.creditCard.create({ data: { userId, name: `${spec.issuer} final ${spec.last4}`, ...fields } });
    created = true;
  }

  // Compras manuais que já existiam: recalcula as faturas com o fechamento correto.
  const existing = await tx.cardPurchase.findMany({ where: { cardId: card.id, deletedAt: null }, include: { parts: { orderBy: { number: "asc" } } } });
  let manualPurchasesRecomputed = 0;
  for (const p of existing.filter((x) => !x.externalId)) {
    const first = invoiceMonthFor(toIsoDate(p.date), spec.closingDay);
    for (const part of p.parts) {
      const m = addMonths(first, part.number - 1);
      if (part.invoiceMonth !== m) {
        await tx.cardInstallment.update({ where: { id: part.id }, data: { invoiceMonth: m } });
        manualPurchasesRecomputed++;
      }
    }
  }

  // Categorias de despesa: "Pai/Filho" ou "Nome"
  const cats = await tx.category.findMany({ where: { userId, kind: "EXPENSE", archivedAt: null } });
  const resolveCategory = (path: string | null | undefined): string | null | undefined => {
    if (!path) return null;
    const [parentName, childName] = path.split("/").map(norm);
    const parent = cats.find((c) => !c.parentId && norm(c.name) === parentName);
    if (childName) {
      const child = cats.find((c) => c.parentId && norm(c.name) === childName && (!parent || c.parentId === parent.id));
      if (child) return child.id;
    }
    return parent?.id; // undefined = não encontrada
  };

  // Compras
  const importedIds = new Set(existing.map((p) => p.externalId).filter(Boolean));
  const manual = existing.filter((p) => !p.externalId);
  const usedManual = new Set<string>();
  const seqByDate = new Map<string, number>();
  const uncategorized = new Set<string>();
  const manualDuplicates: HistoryImportReport["purchasesManualDuplicates"] = [];
  let purchasesCreated = 0;
  let purchasesAlreadyImported = 0;

  for (const item of file.purchases) {
    const seq = (seqByDate.get(item.date) ?? 0) + 1;
    seqByDate.set(item.date, seq);
    const externalId = `${spec.keyPrefix}:${item.date}:${seq}`;
    if (importedIds.has(externalId)) {
      purchasesAlreadyImported++;
      continue;
    }
    const total = D(item.amount);
    const dup = manual.find((p) => !usedManual.has(p.id) && toIsoDate(p.date) === item.date && D(p.totalAmount.toString()).equals(total));
    if (dup) {
      usedManual.add(dup.id);
      manualDuplicates.push({ date: item.date, amount: total.toFixed(2), description: dup.description });
      continue;
    }
    const categoryId = resolveCategory(item.category);
    if (categoryId === undefined) uncategorized.add(item.category!);
    const parts = partsFor(item, spec.closingDay);
    await tx.cardPurchase.create({
      data: {
        userId,
        cardId: card.id,
        description: item.description,
        totalAmount: dec(total),
        date: dateOnly(item.date),
        categoryId: categoryId ?? null,
        installments: item.installments,
        notes: item.notes ?? "Importado do histórico do cartão.",
        source: "IMPORT",
        externalId,
        isBalanceCarry: item.balanceCarry ?? false,
        parts: { create: parts.map((x) => ({ cardId: card.id, number: x.number, amount: dec(x.amount), invoiceMonth: x.invoiceMonth })) },
      },
    });
    purchasesCreated++;
  }

  // Compras manuais lançadas com o valor de uma parcela (ex.: 49,99 de uma compra 2× de 99,99) na mesma data de uma
  // compra parcelada do arquivo: a importada já cobre todas as parcelas, então a manual sai (exclusão reversível).
  const replaced: HistoryImportReport["manualInstallmentEntriesReplaced"] = [];
  for (const item of file.purchases.filter((x) => x.installments > 1)) {
    const values = partsFor(item, spec.closingDay).map((x) => x.amount);
    const hit = manual.find(
      (p) => !usedManual.has(p.id) && toIsoDate(p.date) === item.date && p.installments === 1 && values.some((v) => v.equals(p.totalAmount.toString())),
    );
    if (hit) {
      usedManual.add(hit.id);
      await tx.cardPurchase.update({ where: { id: hit.id }, data: { deletedAt: new Date() } });
      replaced.push({ date: item.date, amount: D(hit.totalAmount.toString()).toFixed(2), description: hit.description });
    }
  }

  // Pagamentos
  const existingPays = await tx.invoicePayment.findMany({ where: { cardId: card.id } });
  const usedPays = new Set<string>();
  let paymentsCreated = 0;
  let paymentsSkipped = 0;
  for (const pay of file.payments) {
    const amount = D(pay.amount);
    const same = existingPays.find(
      (x) => !usedPays.has(x.id) && x.invoiceMonth === pay.invoiceMonth && toIsoDate(x.date) === pay.date && D(x.amount.toString()).equals(amount),
    );
    if (same) {
      usedPays.add(same.id);
      if ((pay.note !== undefined && same.note !== pay.note) || (pay.advance !== undefined && same.isAdvance !== pay.advance)) {
        await tx.invoicePayment.update({ where: { id: same.id }, data: { note: pay.note ?? same.note, isAdvance: pay.advance ?? same.isAdvance } });
      }
      paymentsSkipped++;
      continue;
    }
    await tx.invoicePayment.create({ data: { userId, cardId: card.id, invoiceMonth: pay.invoiceMonth, amount: dec(amount), date: dateOnly(pay.date), note: pay.note ?? null, isAdvance: pay.advance ?? null } });
    paymentsCreated++;
  }

  // Conferência das faturas
  const parts = await tx.cardInstallment.findMany({ where: { cardId: card.id, purchase: { deletedAt: null } }, select: { invoiceMonth: true, amount: true } });
  const pays = await tx.invoicePayment.findMany({ where: { cardId: card.id }, select: { invoiceMonth: true, amount: true } });
  const charges = new Map<string, Decimal>();
  const paid = new Map<string, Decimal>();
  for (const p of parts) charges.set(p.invoiceMonth, (charges.get(p.invoiceMonth) ?? new Decimal(0)).plus(p.amount.toString()));
  for (const p of pays) paid.set(p.invoiceMonth, (paid.get(p.invoiceMonth) ?? new Decimal(0)).plus(p.amount.toString()));
  const months = [...new Set([...charges.keys(), ...paid.keys(), ...Object.keys(file.expectedInvoiceCharges ?? {})])].sort();
  const invoices: InvoiceCheck[] = months.map((m) => {
    const c = charges.get(m) ?? new Decimal(0);
    const pd = paid.get(m) ?? new Decimal(0);
    const rem = Decimal.max(c.minus(pd), 0);
    const expectedCharges = file.expectedInvoiceCharges?.[m];
    const expectedRemaining = file.expectedInvoiceRemaining?.[m];
    const ok = (!expectedCharges || D(expectedCharges).equals(c)) && (!expectedRemaining || D(expectedRemaining).equals(rem));
    return { month: m, charges: c.toFixed(2), paid: pd.toFixed(2), remaining: rem.toFixed(2), expectedCharges, expectedRemaining, ok };
  });

  return {
    applied: false,
    card: { id: card.id, name: card.name, created },
    purchasesCreated,
    purchasesAlreadyImported,
    purchasesManualDuplicates: manualDuplicates,
    manualInstallmentEntriesReplaced: replaced,
    paymentsCreated,
    paymentsSkipped,
    manualPurchasesRecomputed,
    uncategorized: [...uncategorized],
    invoices,
  };
}
