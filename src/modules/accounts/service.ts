import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { dateOnly, toIsoDate, todayIso } from "@/lib/dates";
import { D, Decimal, parseMoneyInput } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { adjustmentDelta } from "@/modules/transactions/domain/rules";
import { BANK_SUGGESTIONS } from "./domain/catalog";
import { accountInputSchema, accountUpdateSchema, adjustBalanceSchema, institutionInputSchema } from "./schemas";
import type { z } from "zod";

/**
 * Regras de contas. Toda consulta é filtrada por userId: é aqui que se garante
 * que um registro só é lido ou alterado pelo seu dono.
 */

export async function assertAccountOwned(db: Db, userId: string, accountId: string) {
  const acc = await db.account.findFirst({ where: { id: accountId, userId } });
  if (!acc) throw new AppError("NOT_FOUND", "Conta não encontrada.", 404);
  return acc;
}

/** Bancos e instituições de conta. Corretoras ficam em Investimentos → Corretoras. */
export async function listInstitutions(db: Db, userId: string) {
  return db.institution.findMany({ where: { userId, kind: { not: "BROKER" } }, orderBy: { name: "asc" } });
}

export async function createInstitution(db: Db, userId: string, raw: z.input<typeof institutionInputSchema>) {
  const input = institutionInputSchema.parse(raw);
  const existing = await db.institution.findFirst({ where: { userId, kind: input.kind, name: { equals: input.name, mode: "insensitive" } } });
  if (existing) return existing;
  return db.institution.create({ data: { userId, ...input } });
}

export interface AccountWithBalance {
  id: string;
  name: string;
  type: string;
  currency: string;
  agency: string | null;
  accountNumber: string | null;
  notes: string | null;
  openingBalance: Decimal;
  openingDate: string;
  balance: Decimal;
  archived: boolean;
  transactionCount: number;
  lastTransactionDate: string | null;
  institution: { id: string; name: string; color: string; kind: string };
}

/** Saldos calculados no banco: saldo inicial + soma dos lançamentos não excluídos. */
export async function listAccountsWithBalances(db: Db, userId: string, opts: { includeArchived?: boolean; asOf?: string } = {}): Promise<AccountWithBalance[]> {
  const accounts = await db.account.findMany({
    where: { userId, ...(opts.includeArchived ? {} : { archivedAt: null }) },
    include: { institution: true },
    orderBy: [{ institution: { name: "asc" } }, { name: "asc" }],
  });
  if (!accounts.length) return [];
  const sums = await db.transaction.groupBy({
    by: ["accountId"],
    where: { userId, deletedAt: null, accountId: { in: accounts.map((a) => a.id) }, ...(opts.asOf ? { date: { lte: dateOnly(opts.asOf) } } : {}) },
    _sum: { amount: true },
    _count: { _all: true },
    _max: { date: true },
  });
  const byId = new Map(sums.map((s) => [s.accountId, s]));
  return accounts.map((a) => {
    const s = byId.get(a.id);
    return {
      id: a.id,
      name: a.name,
      type: a.type,
      currency: a.currency,
      agency: a.agency,
      accountNumber: a.accountNumber,
      notes: a.notes,
      openingBalance: D(a.openingBalance),
      openingDate: toIsoDate(a.openingDate),
      balance: D(a.openingBalance).plus(D(s?._sum.amount ?? 0)),
      archived: !!a.archivedAt,
      transactionCount: s?._count._all ?? 0,
      lastTransactionDate: s?._max.date ? toIsoDate(s._max.date) : null,
      institution: { id: a.institution.id, name: a.institution.name, color: a.institution.color, kind: a.institution.kind },
    };
  });
}

export async function getAccountWithBalance(db: Db, userId: string, accountId: string) {
  await assertAccountOwned(db, userId, accountId);
  const all = await listAccountsWithBalances(db, userId, { includeArchived: true });
  return all.find((a) => a.id === accountId)!;
}

/** Totais por moeda. Moedas diferentes nunca são somadas sem conversão explícita. */
export function totalsByCurrency(accounts: Pick<AccountWithBalance, "currency" | "balance" | "archived">[]) {
  const totals = new Map<string, Decimal>();
  for (const a of accounts) {
    if (a.archived) continue;
    totals.set(a.currency, (totals.get(a.currency) ?? new Decimal(0)).plus(a.balance));
  }
  return [...totals.entries()].map(([currency, total]) => ({ currency, total })).sort((a, b) => (a.currency === "BRL" ? -1 : b.currency === "BRL" ? 1 : a.currency.localeCompare(b.currency)));
}

export async function createAccount(db: Db, userId: string, raw: unknown) {
  const input = accountInputSchema.parse(raw);
  return db.$transaction(async (tx) => {
    let institutionId = input.institutionId;
    if (institutionId) {
      const inst = await tx.institution.findFirst({ where: { id: institutionId, userId, kind: { not: "BROKER" } } });
      if (!inst) throw new AppError("NOT_FOUND", "Banco não encontrado.", 404);
    } else {
      const name = input.newInstitutionName.trim();
      const existing = await tx.institution.findFirst({ where: { userId, kind: { not: "BROKER" }, name: { equals: name, mode: "insensitive" } } });
      const suggestion = BANK_SUGGESTIONS.find((s) => s.name.toLowerCase() === name.toLowerCase());
      const inst =
        existing ??
        (await tx.institution.create({
          data: {
            userId,
            name: suggestion?.name ?? name,
            kind: "BANK",
            color: input.newInstitutionColor ?? suggestion?.color ?? "#5a6f74",
          },
        }));
      institutionId = inst.id;
    }
    const account = await tx.account.create({
      data: {
        userId,
        institutionId,
        name: input.name,
        type: input.type,
        currency: input.currency,
        agency: input.agency,
        accountNumber: input.accountNumber,
        openingBalance: new Prisma.Decimal(parseMoneyInput(input.openingBalance)!.toFixed(4)),
        openingDate: dateOnly(input.openingDate),
        notes: input.notes,
      },
    });
    await tx.auditLog.create({ data: { userId, action: "account.create", entity: "Account", entityId: account.id } });
    return account;
  });
}

export async function updateAccount(db: Db, userId: string, raw: unknown) {
  const input = accountUpdateSchema.parse(raw);
  await assertAccountOwned(db, userId, input.id);
  const { id, ...data } = input;
  await db.account.update({ where: { id }, data });
  await db.auditLog.create({ data: { userId, action: "account.update", entity: "Account", entityId: id } });
}

export async function setAccountArchived(db: Db, userId: string, accountId: string, archived: boolean) {
  await assertAccountOwned(db, userId, accountId);
  await db.account.update({ where: { id: accountId }, data: { archivedAt: archived ? new Date() : null } });
  await db.auditLog.create({ data: { userId, action: archived ? "account.archive" : "account.unarchive", entity: "Account", entityId: accountId } });
}

/**
 * "Saldo atual" informado pelo usuário: nunca sobrescreve dados.
 * Lança um ajuste com a diferença entre o saldo calculado na data e o saldo informado.
 */
export async function adjustBalance(db: Db, userId: string, raw: unknown) {
  const input = adjustBalanceSchema.parse(raw);
  const account = await assertAccountOwned(db, userId, input.accountId);
  if (input.date < toIsoDate(account.openingDate)) {
    throw new AppError("INVALID_DATE", "A data do ajuste não pode ser anterior à data do saldo inicial.");
  }
  const agg = await db.transaction.aggregate({
    where: { userId, accountId: account.id, deletedAt: null, date: { lte: dateOnly(input.date) } },
    _sum: { amount: true },
  });
  const computed = D(account.openingBalance).plus(D(agg._sum.amount ?? 0));
  const delta = adjustmentDelta(computed, parseMoneyInput(input.informedBalance)!);
  if (delta.isZero()) return { created: false as const, delta };
  const tx = await db.transaction.create({
    data: {
      userId,
      accountId: account.id,
      kind: "ADJUSTMENT",
      amount: new Prisma.Decimal(delta.toFixed(4)),
      date: dateOnly(input.date),
      description: "Ajuste de saldo",
    },
  });
  await db.auditLog.create({ data: { userId, action: "transaction.adjust", entity: "Transaction", entityId: tx.id } });
  return { created: true as const, delta };
}

export const defaultOpeningDate = () => todayIso();

/** Exclusão definitiva só para contas sem lançamentos; com histórico, use arquivar. */
export async function deleteEmptyAccount(db: Db, userId: string, accountId: string) {
  await assertAccountOwned(db, userId, accountId);
  const count = await db.transaction.count({ where: { accountId } });
  if (count > 0) throw new AppError("HAS_TRANSACTIONS", "Esta conta tem lançamentos. Arquive-a para preservar o histórico.");
  await db.$transaction([
    db.importBatch.deleteMany({ where: { accountId, userId } }),
    db.account.delete({ where: { id: accountId } }),
    db.auditLog.create({ data: { userId, action: "account.delete", entity: "Account", entityId: accountId } }),
  ]);
}
