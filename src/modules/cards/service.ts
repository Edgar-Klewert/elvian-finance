import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { addMonths, dateOnly, toIsoDate, todayIso } from "@/lib/dates";
import { D, Decimal, parseMoneyInput } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { BANK_SUGGESTIONS } from "@/modules/accounts/domain/catalog";
import { assertCategoryUsable } from "@/modules/categories/service";
import { closingDate, dueDate, invoiceLabel, invoiceMonthFor, invoiceStatus, splitInstallments, type InvoiceStatus } from "./domain/cycle";
import { cardInputSchema, cardUpdateSchema, invoicePaymentSchema, purchaseInputSchema } from "./schemas";

const dec = (v: Decimal) => new Prisma.Decimal(v.toFixed(4));
const ZERO = new Decimal(0);

async function ownedCard(db: Db | Prisma.TransactionClient, userId: string, cardId: string) {
  const c = await db.creditCard.findFirst({ where: { id: cardId, userId } });
  if (!c) throw new AppError("NOT_FOUND", "Cartão não encontrado.", 404);
  return c;
}

export async function createCard(db: Db, userId: string, raw: unknown) {
  const input = cardInputSchema.parse(raw);
  return db.$transaction(async (tx) => {
    let issuerId = input.issuerId;
    if (issuerId) {
      if (!(await tx.institution.findFirst({ where: { id: issuerId, userId, kind: { not: "BROKER" } } }))) throw new AppError("NOT_FOUND", "Banco não encontrado.", 404);
    } else {
      const name = input.newIssuerName;
      const existing = await tx.institution.findFirst({ where: { userId, kind: { not: "BROKER" }, name: { equals: name, mode: "insensitive" } } });
      const s = BANK_SUGGESTIONS.find((b) => b.name.toLowerCase() === name.toLowerCase());
      issuerId = (existing ?? (await tx.institution.create({ data: { userId, kind: "BANK", name: s?.name ?? name, color: s?.color ?? "#5a6f74" } }))).id;
    }
    const card = await tx.creditCard.create({
      data: { userId, issuerId, name: input.name, brand: input.brand, last4: input.last4, limit: dec(parseMoneyInput(input.limit)!), closingDay: input.closingDay, dueDay: input.dueDay },
    });
    await tx.auditLog.create({ data: { userId, action: "card.create", entity: "CreditCard", entityId: card.id } });
    return card;
  });
}

/** Mudar o dia de fechamento vale para compras novas; as já lançadas ficam nas faturas originais. */
export async function updateCard(db: Db, userId: string, raw: unknown) {
  const input = cardUpdateSchema.parse(raw);
  await ownedCard(db, userId, input.id);
  const { id, limit, ...data } = input;
  await db.creditCard.update({ where: { id }, data: { ...data, limit: dec(parseMoneyInput(limit)!) } });
}

export async function setCardArchived(db: Db, userId: string, id: string, archived: boolean) {
  await ownedCard(db, userId, id);
  await db.creditCard.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
}

export async function deleteCard(db: Db, userId: string, id: string) {
  await ownedCard(db, userId, id);
  if ((await db.cardPurchase.count({ where: { cardId: id } })) || (await db.invoicePayment.count({ where: { cardId: id } }))) {
    throw new AppError("HAS_DATA", "O cartão tem compras ou pagamentos. Arquive-o para manter o histórico.");
  }
  await db.creditCard.delete({ where: { id } });
}

/**
 * Compra: a despesa inteira é registrada na data da compra (competência).
 * As parcelas só distribuem o valor pelas faturas. Pagar a fatura não gera nova despesa.
 */
export async function addPurchase(db: Db, userId: string, raw: unknown) {
  const input = purchaseInputSchema.parse(raw);
  const card = await ownedCard(db, userId, input.cardId);
  if (card.archivedAt) throw new AppError("ARCHIVED", "Este cartão está arquivado.");
  if (input.categoryId) await assertCategoryUsable(db, userId, input.categoryId, "EXPENSE");
  const value = parseMoneyInput(input.amount)!;
  const total = input.amountMode === "INSTALLMENT" ? value.times(input.installments) : value;
  const parts = input.amountMode === "INSTALLMENT" ? Array.from({ length: input.installments }, () => value) : splitInstallments(total, input.installments);
  const firstMonth = invoiceMonthFor(input.date, card.closingDay);

  const before = await cardLimitUsage(db, userId, card.id);
  const purchase = await db.cardPurchase.create({
    data: {
      userId,
      cardId: card.id,
      description: input.description,
      totalAmount: dec(total),
      date: dateOnly(input.date),
      categoryId: input.categoryId,
      installments: input.installments,
      notes: input.notes,
      parts: { create: parts.map((amount, i) => ({ cardId: card.id, number: i + 1, amount: dec(amount), invoiceMonth: addMonths(firstMonth, i) })) },
    },
  });
  await db.auditLog.create({ data: { userId, action: "card.purchase.create", entity: "CardPurchase", entityId: purchase.id } });
  const overLimit = before.available.minus(total).isNegative();
  return { id: purchase.id, firstInvoice: firstMonth, overLimit };
}

export async function deletePurchase(db: Db, userId: string, id: string) {
  const p = await db.cardPurchase.findFirst({ where: { id, userId, deletedAt: null } });
  if (!p) throw new AppError("NOT_FOUND", "Compra não encontrada.", 404);
  await db.cardPurchase.update({ where: { id }, data: { deletedAt: new Date() } });
  await db.auditLog.create({ data: { userId, action: "card.purchase.delete", entity: "CardPurchase", entityId: id } });
}

/** Pagamento de fatura. Com conta escolhida, gera um lançamento CARD_PAYMENT (não é despesa). */
export async function payInvoice(db: Db, userId: string, raw: unknown) {
  const input = invoicePaymentSchema.parse(raw);
  const card = await ownedCard(db, userId, input.cardId);
  const amount = parseMoneyInput(input.amount)!;
  return db.$transaction(async (tx) => {
    let cashTransactionId: string | null = null;
    if (input.accountId) {
      const acc = await tx.account.findFirst({ where: { id: input.accountId, userId } });
      if (!acc) throw new AppError("NOT_FOUND", "Conta não encontrada.", 404);
      if (acc.archivedAt) throw new AppError("ARCHIVED", "A conta está arquivada.");
      if (acc.currency !== "BRL") throw new AppError("CURRENCY", "Pague a fatura com uma conta em reais.");
      if (input.date < toIsoDate(acc.openingDate)) throw new AppError("BEFORE_OPENING", "A data é anterior ao saldo inicial da conta.");
      const t = await tx.transaction.create({
        data: { userId, accountId: acc.id, kind: "CARD_PAYMENT", amount: dec(amount.negated()), date: dateOnly(input.date), description: `Fatura ${card.name} · ${invoiceLabel(input.invoiceMonth, card.closingDay, card.dueDay)}` },
      });
      cashTransactionId = t.id;
    }
    const pay = await tx.invoicePayment.create({
      data: { userId, cardId: card.id, invoiceMonth: input.invoiceMonth, amount: dec(amount), date: dateOnly(input.date), accountId: input.accountId, cashTransactionId },
    });
    await tx.auditLog.create({ data: { userId, action: "card.invoice.pay", entity: "InvoicePayment", entityId: pay.id } });
    return pay.id;
  });
}

export async function deleteInvoicePayment(db: Db, userId: string, id: string) {
  const p = await db.invoicePayment.findFirst({ where: { id, userId } });
  if (!p) throw new AppError("NOT_FOUND", "Pagamento não encontrado.", 404);
  await db.$transaction(async (tx) => {
    await tx.invoicePayment.delete({ where: { id } });
    if (p.cashTransactionId) await tx.transaction.update({ where: { id: p.cashTransactionId }, data: { deletedAt: new Date() } });
  });
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

export interface InvoiceSummary {
  month: string;
  total: Decimal;
  paid: Decimal;
  /** Pagamentos feitos antes do fechamento (antecipações): abatem o valor da fatura, como nos bancos. */
  advanced: Decimal;
  /** Valor da fatura = compras − antecipações (é o número que o banco mostra). */
  amountDue: Decimal;
  remaining: Decimal;
  status: InvoiceStatus;
  closing: string;
  due: string;
}

async function invoiceTotals(db: Db, userId: string, cardId: string) {
  const parts = await db.cardInstallment.groupBy({ by: ["invoiceMonth"], where: { cardId, purchase: { userId, deletedAt: null } }, _sum: { amount: true } });
  const pays = await db.invoicePayment.groupBy({ by: ["invoiceMonth"], where: { cardId, userId }, _sum: { amount: true } });
  return { parts, pays };
}

/** Limite usado = parcelas ainda não pagas (inclui as futuras). Pagamentos liberam limite. */
export async function cardLimitUsage(db: Db, userId: string, cardId: string) {
  const card = await ownedCard(db, userId, cardId);
  const { parts, pays } = await invoiceTotals(db, userId, cardId);
  const charged = parts.reduce((a, p) => a.plus(D(p._sum.amount ?? 0)), ZERO);
  const paid = pays.reduce((a, p) => a.plus(D(p._sum.amount ?? 0)), ZERO);
  const used = Decimal.max(charged.minus(paid), 0);
  return { limit: D(card.limit), used, available: D(card.limit).minus(used) };
}

export async function listInvoices(db: Db, userId: string, cardId: string, today = todayIso()): Promise<InvoiceSummary[]> {
  const card = await ownedCard(db, userId, cardId);
  const { parts, pays } = await invoiceTotals(db, userId, cardId);
  const current = invoiceMonthFor(today, card.closingDay);
  const payRows = await db.invoicePayment.findMany({ where: { cardId, userId }, select: { invoiceMonth: true, amount: true, date: true, isAdvance: true } });
  const months = new Set<string>([current, ...parts.map((p) => p.invoiceMonth), ...pays.map((p) => p.invoiceMonth)]);
  return [...months]
    .sort()
    .map((month) => {
      const total = D(parts.find((p) => p.invoiceMonth === month)?._sum.amount ?? 0);
      const paid = D(pays.find((p) => p.invoiceMonth === month)?._sum.amount ?? 0);
      const closing = closingDate(month, card.closingDay);
      const advanced = payRows.filter((p) => p.invoiceMonth === month && (p.isAdvance ?? toIsoDate(p.date) < closing)).reduce((a, p) => a.plus(D(p.amount)), ZERO);
      return {
        month,
        total,
        paid,
        advanced,
        amountDue: Decimal.max(total.minus(advanced), 0),
        remaining: Decimal.max(total.minus(paid), 0),
        status: invoiceStatus({ total, paid, month, closingDay: card.closingDay, dueDay: card.dueDay, today }),
        closing: closingDate(month, card.closingDay),
        due: dueDate(month, card.closingDay, card.dueDay),
      };
    });
}

export async function listCards(db: Db, userId: string, opts: { includeArchived?: boolean } = {}) {
  const cards = await db.creditCard.findMany({ where: { userId, ...(opts.includeArchived ? {} : { archivedAt: null }) }, include: { issuer: true }, orderBy: { name: "asc" } });
  const today = todayIso();
  return Promise.all(
    cards.map(async (c) => {
      const [usage, invoices] = await Promise.all([cardLimitUsage(db, userId, c.id), listInvoices(db, userId, c.id, today)]);
      const currentMonth = invoiceMonthFor(today, c.closingDay);
      const current = invoices.find((i) => i.month === currentMonth)!;
      const pending = invoices.filter((i) => i.month <= currentMonth && i.remaining.gt(0) && i.status !== "OPEN");
      const toPay = invoices.filter((i) => i.month <= currentMonth).reduce((a, i) => a.plus(i.remaining), ZERO);
      return { card: c, usage, current, pending, toPay, invoices };
    }),
  );
}

export async function getInvoiceDetail(db: Db, userId: string, cardId: string, month: string) {
  await ownedCard(db, userId, cardId);
  const [items, payments] = await Promise.all([
    db.cardInstallment.findMany({
      where: { cardId, invoiceMonth: month, purchase: { userId, deletedAt: null } },
      include: { purchase: { include: { category: { include: { parent: true } } } } },
      orderBy: [{ purchase: { date: "asc" } }, { number: "asc" }],
    }),
    db.invoicePayment.findMany({ where: { cardId, userId, invoiceMonth: month }, include: { account: { select: { name: true } } }, orderBy: { date: "asc" } }),
  ]);
  return { items, payments };
}

/** Passivo dos cartões para o patrimônio: tudo o que foi comprado e ainda não foi pago (inclui parcelas futuras). */
export async function cardsLiability(db: Db, userId: string) {
  const charged = await db.cardInstallment.aggregate({ where: { purchase: { userId, deletedAt: null } }, _sum: { amount: true } });
  const paid = await db.invoicePayment.aggregate({ where: { userId }, _sum: { amount: true } });
  return Decimal.max(D(charged._sum.amount ?? 0).minus(D(paid._sum.amount ?? 0)), 0);
}

export async function cardAlerts(db: Db, userId: string, today = todayIso()) {
  const cards = await listCards(db, userId);
  const soon = addDaysIso(today, 7);
  const alerts: { kind: "OVERDUE" | "DUE_SOON"; cardId: string; cardName: string; month: string; due: string; remaining: Decimal }[] = [];
  for (const c of cards) {
    for (const inv of c.invoices) {
      if (inv.status === "OVERDUE") alerts.push({ kind: "OVERDUE", cardId: c.card.id, cardName: c.card.name, month: inv.month, due: inv.due, remaining: inv.remaining });
      else if (inv.status === "CLOSED" && inv.due <= soon) alerts.push({ kind: "DUE_SOON", cardId: c.card.id, cardName: c.card.name, month: inv.month, due: inv.due, remaining: inv.remaining });
    }
  }
  return alerts;
}

function addDaysIso(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
