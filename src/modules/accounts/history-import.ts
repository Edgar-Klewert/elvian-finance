/**
 * Importação do extrato de uma conta (vários meses) a partir de um arquivo JSON já classificado.
 *
 * - Idempotente: cada lançamento recebe um externalId estável (prefixo:data:sequência no dia).
 * - Lançamentos manuais já existentes na conta com a mesma data e o mesmo valor são tratados como duplicados.
 * - Pagamentos de fatura ("link.card") são ligados ao pagamento da fatura do cartão com a mesma data e valor,
 *   para não contar duas vezes e para a fatura mostrar de qual conta saiu o dinheiro.
 * - Ajusta o saldo inicial da conta para o do primeiro extrato.
 * - Tudo numa transação. Sem `apply`, é desfeita no final (simulação).
 */
import { z } from "zod";
import type { Db } from "@/lib/db";
import { dateOnly, isIsoDate, toIsoDate } from "@/lib/dates";
import { D, Decimal } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { isSignConsistent, TRANSACTION_KINDS } from "@/modules/transactions/domain/rules";
import { BANK_SUGGESTIONS } from "./domain/catalog";

const signed = z.string().regex(/^-?\d+(\.\d{1,2})?$/);
const isoDate = z.string().refine(isIsoDate, "Data inválida (AAAA-MM-DD)");

export const accountHistorySchema = z.object({
  version: z.literal(1),
  source: z.string().optional(),
  keyPrefix: z.string().regex(/^[a-z0-9-]+$/),
  account: z.object({
    institution: z.string().min(1),
    name: z.string().min(1).max(80),
    type: z.enum(["CHECKING", "SALARY", "SAVINGS", "PAYMENT", "INVESTMENT_CASH", "FGTS", "CASH", "OTHER"]),
    currency: z.string().length(3).default("BRL"),
    openingBalance: signed,
    openingDate: isoDate,
  }),
  transactions: z
    .array(
      z.object({
        date: isoDate,
        kind: z.enum(TRANSACTION_KINDS).refine((k) => k !== "TRANSFER_IN" && k !== "TRANSFER_OUT" && k !== "DEBT_PAYMENT", "Tipo não suportado na importação"),
        amount: signed,
        description: z.string().min(1).max(200),
        category: z.string().nullable().optional(),
        notes: z.string().max(500).optional(),
        link: z.object({ card: z.string().min(1), last4: z.string().regex(/^\d{4}$/).optional() }).optional(),
      }),
    )
    .max(20000),
  expectedFinalBalance: signed.optional(),
});
export type AccountHistory = z.infer<typeof accountHistorySchema>;

export type AccountImportReport = {
  applied: boolean;
  account: { id: string; name: string; created: boolean; previousOpening?: { balance: string; date: string } };
  created: number;
  alreadyImported: number;
  manualDuplicates: number;
  cardPaymentsLinked: number;
  cardPaymentsUnlinked: { date: string; amount: string }[];
  uncategorizedPaths: string[];
  finalBalance: string;
  currency: string;
  expectedFinalBalance?: string;
  ok: boolean;
};

class Rollback extends Error {
  constructor(public report: AccountImportReport) {
    super("rollback");
  }
}

const dec = (v: Decimal) => new Prisma.Decimal(v.toFixed(4));
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

export async function importAccountHistory(db: Db, userId: string, raw: unknown, opts: { apply: boolean }): Promise<AccountImportReport> {
  const file = accountHistorySchema.parse(raw);
  for (const t of file.transactions) {
    if (t.kind !== "ADJUSTMENT" && !isSignConsistent(t.kind, t.amount)) throw new Error(`Sinal incoerente: ${t.date} ${t.kind} ${t.amount} ${t.description}`);
  }
  try {
    return await db.$transaction(
      async (tx) => {
        const report = await run(tx, userId, file);
        if (!opts.apply) throw new Rollback(report);
        await tx.auditLog.create({ data: { userId, action: "account.history.import", entity: "Account", entityId: report.account.id, metadata: { created: report.created } } });
        return { ...report, applied: true };
      },
      { maxWait: 15_000, timeout: 300_000 },
    );
  } catch (e) {
    if (e instanceof Rollback) return e.report;
    throw e;
  }
}

async function run(tx: Prisma.TransactionClient, userId: string, file: AccountHistory): Promise<AccountImportReport> {
  const spec = file.account;

  const suggestion = BANK_SUGGESTIONS.find((b) => norm(b.name) === norm(spec.institution));
  let bank = await tx.institution.findFirst({ where: { userId, kind: "BANK", name: { equals: spec.institution, mode: "insensitive" } } });
  bank ??= await tx.institution.create({ data: { userId, kind: "BANK", name: suggestion?.name ?? spec.institution, color: suggestion?.color ?? "#5a6f74" } });
  // Corrige a cor de instituições criadas por versões anteriores desta importação (todas em roxo).
  if (suggestion && bank.color === "#820ad1" && suggestion.color !== bank.color) bank = await tx.institution.update({ where: { id: bank.id }, data: { color: suggestion.color } });

  // Conta: mesmo nome no mesmo banco; senão, a única conta desse banco e tipo que ainda não tem lançamentos; senão, cria.
  const accounts = await tx.account.findMany({ where: { userId, institutionId: bank.id, archivedAt: null }, include: { _count: { select: { transactions: true } } }, orderBy: { createdAt: "asc" } });
  const byName = accounts.filter((a) => norm(a.name) === norm(spec.name) && a.currency === spec.currency);
  const empty = accounts.filter((a) => a.type === spec.type && a.currency === spec.currency && a._count.transactions === 0);
  let account: Prisma.AccountGetPayload<object> | undefined = byName[0] ?? (empty.length === 1 ? empty[0] : undefined);
  let created = false;
  let previousOpening: AccountImportReport["account"]["previousOpening"];
  if (account) {
    previousOpening = { balance: D(account.openingBalance).toFixed(2), date: toIsoDate(account.openingDate) };
    account = await tx.account.update({ where: { id: account.id }, data: { openingBalance: dec(D(spec.openingBalance)), openingDate: dateOnly(spec.openingDate) } });
  } else {
    account = await tx.account.create({
      data: { userId, institutionId: bank.id, name: spec.name, type: spec.type, currency: spec.currency, openingBalance: dec(D(spec.openingBalance)), openingDate: dateOnly(spec.openingDate) },
    });
    created = true;
  }

  const cats = await tx.category.findMany({ where: { userId, archivedAt: null } });
  const missing = new Set<string>();
  const resolveCategory = (path: string | null | undefined, kind: string): string | null => {
    if (!path) return null;
    const ck = kind === "INCOME" || kind === "INVESTMENT_INCOME" ? "INCOME" : "EXPENSE";
    const [p, c] = path.split("/").map(norm);
    const parent = cats.find((x) => x.kind === ck && !x.parentId && norm(x.name) === p);
    if (c) {
      const child = cats.find((x) => x.kind === ck && x.parentId && norm(x.name) === c && (!parent || x.parentId === parent.id));
      if (child) return child.id;
    }
    if (!parent) missing.add(path);
    return parent?.id ?? null;
  };

  const existing = await tx.transaction.findMany({ where: { accountId: account.id, deletedAt: null }, select: { id: true, externalId: true, date: true, amount: true } });
  const imported = new Set(existing.map((t) => t.externalId).filter(Boolean));
  const manual = existing.filter((t) => !t.externalId);
  const usedManual = new Set<string>();

  // Pagamentos de fatura ainda sem conta, por cartão
  const cardCache = new Map<string, { id: string; payments: { id: string; date: string; amount: Decimal; accountId: string | null; cashTransactionId: string | null }[] } | null>();
  const cardFor = async (match: string, last4?: string) => {
    if (!cardCache.has(match)) {
      const all = await tx.creditCard.findMany({ where: { userId, archivedAt: null }, orderBy: { createdAt: "asc" } });
      const card = (last4 && all.find((c) => c.last4 === last4)) || all.find((c) => norm(c.name).includes(norm(match)));
      cardCache.set(
        match,
        card
          ? {
              id: card.id,
              payments: (await tx.invoicePayment.findMany({ where: { cardId: card.id } })).map((p) => ({ id: p.id, date: toIsoDate(p.date), amount: D(p.amount), accountId: p.accountId, cashTransactionId: p.cashTransactionId })),
            }
          : null,
      );
    }
    return cardCache.get(match)!;
  };

  const seq = new Map<string, number>();
  let created_ = 0;
  let alreadyImported = 0;
  let manualDuplicates = 0;
  let linked = 0;
  const unlinked: AccountImportReport["cardPaymentsUnlinked"] = [];

  for (const t of file.transactions) {
    const n = (seq.get(t.date) ?? 0) + 1;
    seq.set(t.date, n);
    const externalId = `${file.keyPrefix}:${t.date}:${n}`;
    const amount = D(t.amount);
    if (imported.has(externalId)) {
      alreadyImported++;
      continue;
    }
    const dup = manual.find((m) => !usedManual.has(m.id) && toIsoDate(m.date) === t.date && D(m.amount).equals(amount));
    if (dup) {
      usedManual.add(dup.id);
      manualDuplicates++;
      continue;
    }
    const row = await tx.transaction.create({
      data: {
        userId,
        accountId: account.id,
        kind: t.kind,
        amount: dec(amount),
        date: dateOnly(t.date),
        description: t.description,
        categoryId: resolveCategory(t.category, t.kind),
        notes: t.notes ?? null,
        source: "IMPORT",
        externalId,
      },
    });
    created_++;

    if (t.link) {
      const card = await cardFor(t.link.card, t.link.last4);
      // Um pagamento no banco pode ter sido dividido entre faturas na importação do cartão: liga todos do mesmo dia.
      const sameDay = card?.payments.filter((p) => p.date === t.date && !p.accountId) ?? [];
      const total = sameDay.reduce((a, p) => a.plus(p.amount), new Decimal(0));
      const exact = sameDay.find((p) => p.amount.equals(amount.abs()));
      const group = exact ? [exact] : total.equals(amount.abs()) ? sameDay : [];
      if (group.length) {
        for (const [i, p] of group.entries()) {
          await tx.invoicePayment.update({ where: { id: p.id }, data: { accountId: account.id, ...(i === 0 && !p.cashTransactionId ? { cashTransactionId: row.id } : {}) } });
          p.accountId = account.id;
        }
        linked++;
      } else {
        unlinked.push({ date: t.date, amount: amount.abs().toFixed(2) });
      }
    }
  }

  const agg = await tx.transaction.aggregate({ where: { accountId: account.id, deletedAt: null }, _sum: { amount: true } });
  const final = D(account.openingBalance).plus(D(agg._sum.amount ?? 0));
  return {
    applied: false,
    account: { id: account.id, name: account.name, created, previousOpening },
    created: created_,
    alreadyImported,
    manualDuplicates,
    cardPaymentsLinked: linked,
    cardPaymentsUnlinked: unlinked,
    uncategorizedPaths: [...missing],
    finalBalance: final.toFixed(2),
    currency: account.currency,
    expectedFinalBalance: file.expectedFinalBalance,
    ok: !file.expectedFinalBalance || D(file.expectedFinalBalance).equals(final),
  };
}
