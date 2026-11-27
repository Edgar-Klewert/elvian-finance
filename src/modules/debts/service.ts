import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { dateOnly, isIsoDate, toIsoDate, todayIso } from "@/lib/dates";
import { D, Decimal, parseMoneyInput } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import {
  debtBalance,
  installmentSchedule,
  nextDueDate,
  suggestSplit,
} from "./domain/debt";
import {
  debtAdjustSchema,
  debtInputSchema,
  debtPaymentSchema,
  debtUpdateSchema,
} from "./schemas";

const dec = (v: Decimal) => new Prisma.Decimal(v.toFixed(4));
const m = (v: string | null) => (v === null ? null : parseMoneyInput(v)!);

async function ownedDebt(
  db: Db | Prisma.TransactionClient,
  userId: string,
  id: string,
) {
  const d = await db.debt.findFirst({
    where: { id, userId },
    include: { entries: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] } },
  });
  if (!d) throw new AppError("NOT_FOUND", "Dívida não encontrada.", 404);
  return d;
}

export async function createDebt(db: Db, userId: string, raw: unknown) {
  const i = debtInputSchema.parse(raw);
  if (i.firstDueDate && !isIsoDate(i.firstDueDate))
    throw new AppError("VALIDATION", "Data da 1ª parcela inválida.");
  const original = m(i.originalAmount)!;
  let current = i.currentBalance ? m(i.currentBalance) : null;
  if (i.currentBalance && (current === null || current.isNegative()))
    throw new AppError("VALIDATION", "Saldo devedor inválido.");
  if (current === null) {
    // Sem saldo informado: valor total menos o que já foi pago em parcelas.
    const paid = i.paidInstallments ?? 0;
    const per = i.installmentAmount
      ? m(i.installmentAmount)!
      : i.totalInstallments
        ? original.div(i.totalInstallments)
        : new Decimal(0);
    current = Decimal.max(original.minus(per.times(paid)), 0).toDecimalPlaces(
      2,
    );
  }
  const dueDay =
    i.dueDay ?? (i.firstDueDate ? Number(i.firstDueDate.slice(8, 10)) : null);
  const debt = await db.debt.create({
    data: {
      userId,
      name: i.name,
      creditor: i.creditor,
      type: i.type,
      originalAmount: dec(m(i.originalAmount)!),
      startBalance: dec(current),
      startDate: dateOnly(i.balanceDate),
      monthlyRate: i.monthlyRate
        ? new Prisma.Decimal(m(i.monthlyRate)!.toFixed(6))
        : null,
      totalInstallments: i.totalInstallments,
      paidInstallmentsStart: i.paidInstallments ?? 0,
      installmentAmount: i.installmentAmount
        ? dec(m(i.installmentAmount)!)
        : null,
      dueDay,
      firstDueDate: i.firstDueDate ? dateOnly(i.firstDueDate) : null,
      contractDate: i.contractDate ? dateOnly(i.contractDate) : null,
      notes: i.notes,
    },
  });
  await db.auditLog.create({
    data: { userId, action: "debt.create", entity: "Debt", entityId: debt.id },
  });
  return debt;
}

export async function updateDebt(db: Db, userId: string, raw: unknown) {
  const i = debtUpdateSchema.parse(raw);
  await ownedDebt(db, userId, i.id);
  await db.debt.update({
    where: { id: i.id },
    data: {
      name: i.name,
      creditor: i.creditor,
      monthlyRate: i.monthlyRate
        ? new Prisma.Decimal(m(i.monthlyRate)!.toFixed(6))
        : null,
      totalInstallments: i.totalInstallments,
      installmentAmount: i.installmentAmount
        ? dec(m(i.installmentAmount)!)
        : null,
      dueDay:
        i.firstDueDate && isIsoDate(i.firstDueDate)
          ? Number(i.firstDueDate.slice(8, 10))
          : i.dueDay,
      firstDueDate:
        i.firstDueDate && isIsoDate(i.firstDueDate)
          ? dateOnly(i.firstDueDate)
          : null,
      notes: i.notes,
    },
  });
}

export async function setDebtArchived(
  db: Db,
  userId: string,
  id: string,
  archived: boolean,
) {
  await ownedDebt(db, userId, id);
  await db.debt.update({
    where: { id },
    data: { archivedAt: archived ? new Date() : null },
  });
}

export async function deleteDebt(db: Db, userId: string, id: string) {
  const d = await ownedDebt(db, userId, id);
  if (d.entries.length)
    throw new AppError(
      "HAS_DATA",
      "A dívida tem pagamentos registrados. Arquive-a para manter o histórico.",
    );
  await db.debt.delete({ where: { id } });
}

/**
 * Pagamento: divide em juros (despesa) e amortização (reduz o saldo).
 * Se a conta for informada, sai dela o valor total como DEBT_PAYMENT — só os juros contam como despesa.
 */
export async function addDebtPayment(db: Db, userId: string, raw: unknown) {
  const i = debtPaymentSchema.parse(raw);
  const debt = await ownedDebt(db, userId, i.debtId);
  if (i.date < toIsoDate(debt.startDate))
    throw new AppError(
      "BEFORE_START",
      "A data é anterior à data de referência do saldo devedor.",
    );
  const amount = m(i.amount)!;
  const balance = balanceAt(debt, i.date);
  const split =
    i.interest !== null
      ? { interest: m(i.interest)!, principal: amount.minus(m(i.interest)!) }
      : suggestSplit(balance, debt.monthlyRate?.toString() ?? null, amount);
  if (split.interest.gt(amount))
    throw new AppError(
      "SPLIT",
      "Os juros não podem ser maiores que o pagamento.",
    );
  if (split.principal.gt(balance.plus("0.01")))
    throw new AppError(
      "OVERPAY",
      `A amortização (${split.principal.toFixed(2).replace(".", ",")}) é maior que o saldo devedor (${balance.toFixed(2).replace(".", ",")}).`,
    );

  return db.$transaction(async (tx) => {
    let cashTransactionId: string | null = null;
    if (i.accountId) {
      const acc = await tx.account.findFirst({
        where: { id: i.accountId, userId },
      });
      if (!acc) throw new AppError("NOT_FOUND", "Conta não encontrada.", 404);
      if (acc.currency !== "BRL")
        throw new AppError("CURRENCY", "Use uma conta em reais.");
      if (i.date < toIsoDate(acc.openingDate))
        throw new AppError(
          "BEFORE_OPENING",
          "A data é anterior ao saldo inicial da conta.",
        );
      const t = await tx.transaction.create({
        data: {
          userId,
          accountId: acc.id,
          kind: "DEBT_PAYMENT",
          amount: dec(amount.negated()),
          date: dateOnly(i.date),
          description: `Pagamento ${debt.name}`,
        },
      });
      cashTransactionId = t.id;
    }
    const e = await tx.debtEntry.create({
      data: {
        userId,
        debtId: debt.id,
        kind: "PAYMENT",
        date: dateOnly(i.date),
        principal: dec(split.principal),
        interest: dec(split.interest),
        countsInstallment: i.countsInstallment,
        accountId: i.accountId,
        cashTransactionId,
        notes: i.notes,
      },
    });
    await tx.auditLog.create({
      data: {
        userId,
        action: "debt.payment",
        entity: "DebtEntry",
        entityId: e.id,
      },
    });
    return {
      id: e.id,
      interest: split.interest.toFixed(2),
      principal: split.principal.toFixed(2),
    };
  });
}

/** Saldo informado (ex.: extrato do banco): lança um ajuste com a diferença. */
export async function adjustDebtBalance(db: Db, userId: string, raw: unknown) {
  const i = debtAdjustSchema.parse(raw);
  const debt = await ownedDebt(db, userId, i.debtId);
  if (i.date < toIsoDate(debt.startDate))
    throw new AppError(
      "BEFORE_START",
      "A data é anterior à data de referência do saldo devedor.",
    );
  const current = balanceAt(debt, i.date);
  const delta = current.minus(m(i.informedBalance)!); // positivo reduz o saldo
  if (delta.isZero()) return { created: false };
  await db.debtEntry.create({
    data: {
      userId,
      debtId: debt.id,
      kind: "ADJUSTMENT",
      date: dateOnly(i.date),
      principal: dec(delta),
      interest: dec(new Decimal(0)),
      countsInstallment: false,
    },
  });
  return { created: true };
}

export async function deleteDebtEntry(db: Db, userId: string, id: string) {
  const e = await db.debtEntry.findFirst({ where: { id, userId } });
  if (!e) throw new AppError("NOT_FOUND", "Registro não encontrado.", 404);
  await db.$transaction(async (tx) => {
    await tx.debtEntry.delete({ where: { id } });
    if (e.cashTransactionId)
      await tx.transaction.update({
        where: { id: e.cashTransactionId },
        data: { deletedAt: new Date() },
      });
  });
}

type DebtWithEntries = Awaited<ReturnType<typeof ownedDebt>>;

function balanceAt(debt: DebtWithEntries, date?: string) {
  const entries = date
    ? debt.entries.filter((e) => toIsoDate(e.date) <= date)
    : debt.entries;
  return debtBalance(
    debt.startBalance.toString(),
    entries.map((e) => e.principal.toString()),
  );
}

function summarizeDebt(d: DebtWithEntries, today = todayIso()) {
  const balance = balanceAt(d);
  const payments = d.entries.filter((e) => e.kind === "PAYMENT");
  const paidInstallments =
    d.paidInstallmentsStart +
    payments.filter((e) => e.countsInstallment).length;
  const pending =
    d.totalInstallments !== null
      ? Math.max(d.totalInstallments - paidInstallments, 0)
      : null;
  const interestPaid = payments.reduce(
    (a, e) => a.plus(D(e.interest)),
    new Decimal(0),
  );
  const principalPaid = payments.reduce(
    (a, e) => a.plus(D(e.principal)),
    new Decimal(0),
  );
  const paidOff = balance.isZero();
  const schedule = d.totalInstallments
    ? installmentSchedule(
        {
          totalInstallments: d.totalInstallments,
          installmentAmount: d.installmentAmount?.toString() ?? null,
          originalAmount: d.originalAmount.toString(),
          firstDueDate: d.firstDueDate ? toIsoDate(d.firstDueDate) : null,
          dueDay: d.dueDay,
          startDate: toIsoDate(d.startDate),
          paidInstallmentsStart: d.paidInstallmentsStart,
        },
        paidOff ? d.totalInstallments : paidInstallments,
        today,
      )
    : [];
  return {
    id: d.id,
    name: d.name,
    creditor: d.creditor,
    type: d.type,
    archived: !!d.archivedAt,
    originalAmount: D(d.originalAmount),
    balance,
    monthlyRate: d.monthlyRate ? D(d.monthlyRate) : null,
    installmentAmount: d.installmentAmount ? D(d.installmentAmount) : null,
    totalInstallments: d.totalInstallments,
    paidInstallments,
    pendingInstallments: pending,
    nextDue:
      !paidOff && pending !== 0
        ? (schedule.find((p) => p.status !== "PAID")?.due ??
          (d.dueDay
            ? nextUnpaidDue(
                today,
                d.dueDay,
                payments
                  .filter((e) => e.countsInstallment)
                  .map((e) => toIsoDate(e.date)),
              )
            : null))
        : null,
    schedule,
    overdueInstallments: schedule.filter((p) => p.status === "OVERDUE").length,
    interestPaid,
    principalPaid,
    paidOff,
    progress: d.originalAmount.gt(0)
      ? Decimal.min(
          D(d.originalAmount).minus(balance).div(D(d.originalAmount)),
          1,
        )
      : null,
  };
}

/** Próximo vencimento ainda não pago: se já houve pagamento de parcela nos 25 dias anteriores, pula para o mês seguinte. */
function nextUnpaidDue(today: string, dueDay: number, paymentDates: string[]) {
  const due = nextDueDate(today, dueDay);
  const windowStart = new Date(`${due}T00:00:00Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - 25);
  const ws = windowStart.toISOString().slice(0, 10);
  if (paymentDates.some((p) => p >= ws && p <= due)) {
    const after = new Date(`${due}T00:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    return nextDueDate(after.toISOString().slice(0, 10), dueDay);
  }
  return due;
}

export type DebtSummary = ReturnType<typeof summarizeDebt>;

export async function listDebts(
  db: Db,
  userId: string,
  opts: { includeArchived?: boolean } = {},
) {
  const debts = await db.debt.findMany({
    where: { userId, ...(opts.includeArchived ? {} : { archivedAt: null }) },
    include: { entries: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] } },
    orderBy: { name: "asc" },
  });
  return debts.map((d) => summarizeDebt(d));
}

export async function getDebtDetail(db: Db, userId: string, id: string) {
  const d = await ownedDebt(db, userId, id);
  const entries = await db.debtEntry.findMany({
    where: { debtId: id, userId },
    include: { account: { select: { name: true } } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  // Evolução: saldo após cada registro, em ordem cronológica
  let running = D(d.startBalance);
  const evolution = [{ date: toIsoDate(d.startDate), balance: running }];
  for (const e of d.entries) {
    running = Decimal.max(running.minus(D(e.principal)), 0);
    evolution.push({ date: toIsoDate(e.date), balance: running });
  }
  return {
    debt: d,
    summary: summarizeDebt(d),
    entries,
    evolution,
    suggestedInterest: d.monthlyRate
      ? suggestSplit(
          balanceAt(d),
          d.monthlyRate.toString(),
          d.installmentAmount?.toString() ?? balanceAt(d).toString(),
        ).interest
      : null,
  };
}

export async function debtsLiability(db: Db, userId: string) {
  return (await listDebts(db, userId)).reduce(
    (a, d) => a.plus(d.balance),
    new Decimal(0),
  );
}

export async function debtAlerts(db: Db, userId: string, today = todayIso()) {
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 7);
  const limit = soon.toISOString().slice(0, 10);
  return (await listDebts(db, userId))
    .filter((d) => d.nextDue && d.nextDue <= limit)
    .map((d) => ({
      id: d.id,
      name: d.name,
      due: d.nextDue!,
      amount: d.installmentAmount,
    }));
}
