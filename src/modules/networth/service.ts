import type { Db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { currentMonth, dateOnly, toIsoDate, todayIso } from "@/lib/dates";
import { D, Decimal } from "@/lib/money";
import { listAccountsWithBalances } from "@/modules/accounts/service";
import { isTrackingOnly } from "@/modules/accounts/domain/catalog";
import { cardsLiability } from "@/modules/cards/service";
import { debtsLiability } from "@/modules/debts/service";
import { getFxForDate, getFxNow, getPortfolio } from "@/modules/investments/service";
import { computePosition } from "@/modules/investments/domain/position";
import { composeNetWorth, monthEnds, NET_WORTH_PARTS, type NetWorth, type NetWorthKey } from "./domain/networth";

const dec = (v: Decimal) => new Prisma.Decimal(v.toFixed(4));

export interface CurrentNetWorth extends NetWorth {
  /** Moedas de contas sem câmbio disponível (ficam fora do total). */
  missingFx: string[];
  /** Posições sem cotação, somadas pelo custo. */
  positionsAtCost: number;
  foreign: { currency: string; amount: Decimal; rate: Decimal | null }[];
}

/** Patrimônio agora: contas pelo saldo, investimentos a mercado, cartões e dívidas pelo que falta pagar. */
export async function getNetWorth(db: Db, userId: string): Promise<CurrentNetWorth> {
  const [accounts, br, intl, cards, debts] = await Promise.all([
    listAccountsWithBalances(db, userId),
    getPortfolio(db, userId, { market: "BR" }),
    getPortfolio(db, userId, { market: "INTL" }),
    cardsLiability(db, userId),
    debtsLiability(db, userId),
  ]);
  const own = accounts.filter((a) => !a.archived && !isTrackingOnly(a.type));
  const accountsBRL = own.filter((a) => a.currency === "BRL").reduce((s, a) => s.plus(a.balance), new Decimal(0));
  const byCcy = new Map<string, Decimal>();
  for (const a of own.filter((a) => a.currency !== "BRL")) byCcy.set(a.currency, (byCcy.get(a.currency) ?? new Decimal(0)).plus(a.balance));
  const foreign: CurrentNetWorth["foreign"] = [];
  const missingFx: string[] = [];
  let accountsForeign = new Decimal(0);
  for (const [currency, amount] of byCcy) {
    const fx = amount.isZero() ? null : await getFxNow(db, currency);
    foreign.push({ currency, amount, rate: fx?.rate ?? null });
    if (amount.isZero()) continue;
    if (fx) accountsForeign = accountsForeign.plus(amount.times(fx.rate));
    else missingFx.push(currency);
  }
  const nw = composeNetWorth({
    accountsBRL,
    accountsForeign,
    investmentsBR: br.totals.valueBRL,
    investmentsINTL: intl.totals.valueBRL,
    cards,
    debts,
  });
  return { ...nw, missingFx, foreign, positionsAtCost: br.totals.positionsAtCost + intl.totals.positionsAtCost };
}

/** Grava (ou atualiza) a foto do dia. Chamado ao abrir o Patrimônio. */
export async function recordSnapshot(db: Db, userId: string, nw: NetWorth, date = todayIso()) {
  const breakdown = Object.fromEntries(NET_WORTH_PARTS.map((p) => [p.key, nw.parts[p.key].toFixed(2)]));
  await db.netWorthSnapshot.upsert({
    where: { userId_date: { userId, date: dateOnly(date) } },
    create: { userId, date: dateOnly(date), assets: dec(nw.assets), liabilities: dec(nw.liabilities), breakdown },
    update: { assets: dec(nw.assets), liabilities: dec(nw.liabilities), breakdown },
  });
}

export interface HistoryPoint extends NetWorth {
  month: string;
  date: string;
  /** "snapshot": foto gravada (investimentos a mercado). "estimate": reconstruído do histórico (investimentos pelo custo). */
  basis: "snapshot" | "estimate" | "live";
  missingFx: string[];
}

/**
 * Patrimônio no fim de cada mês. Usa a foto gravada no mês quando existe; senão reconstrói pelo histórico:
 * saldos das contas na data, investimentos pelo valor aplicado (não há cotações antigas), cartões e dívidas em aberto na data.
 */
export async function netWorthHistory(db: Db, userId: string, opts: { months?: number; current?: NetWorth; today?: string } = {}): Promise<HistoryPoint[]> {
  const today = opts.today ?? todayIso();
  const ends = monthEnds(currentMonth(new Date(`${today}T12:00:00Z`)), opts.months ?? 12, today);
  const first = ends[0]!.date.slice(0, 8) + "01";

  const [snapshots, ops, installments, payments, debts] = await Promise.all([
    db.netWorthSnapshot.findMany({ where: { userId, date: { gte: dateOnly(first), lte: dateOnly(today) } }, orderBy: { date: "asc" } }),
    db.investmentOperation.findMany({
      where: { userId },
      select: { positionId: true, type: true, date: true, quantity: true, unitPrice: true, amount: true, fees: true, taxes: true, factor: true, fxRate: true, position: { select: { asset: { select: { currency: true, market: true } } } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
    db.cardInstallment.findMany({ where: { purchase: { userId, deletedAt: null } }, select: { amount: true, purchase: { select: { date: true } } } }),
    db.invoicePayment.findMany({ where: { userId }, select: { amount: true, date: true } }),
    db.debt.findMany({ where: { userId }, select: { startBalance: true, startDate: true, entries: { select: { date: true, principal: true } } } }),
  ]);

  const byPosition = new Map<string, typeof ops>();
  for (const o of ops) byPosition.set(o.positionId, [...(byPosition.get(o.positionId) ?? []), o]);

  const points: HistoryPoint[] = [];
  for (const { month, date } of ends) {
    if (date === today && opts.current) {
      points.push({ ...opts.current, month, date, basis: "live", missingFx: [] });
      continue;
    }
    const snap = [...snapshots].reverse().find((s) => toIsoDate(s.date) <= date && toIsoDate(s.date).startsWith(month));
    if (snap) {
      const b = snap.breakdown as Record<string, string>;
      points.push({ ...composeNetWorth(b as Partial<Record<NetWorthKey, string>>), month, date: toIsoDate(snap.date), basis: "snapshot", missingFx: [] });
      continue;
    }

    // Contas existentes na data (inclui arquivadas: tinham saldo naquela época).
    const accounts = (await listAccountsWithBalances(db, userId, { includeArchived: true, asOf: date })).filter((a) => a.openingDate <= date && !isTrackingOnly(a.type));
    const accountsBRL = accounts.filter((a) => a.currency === "BRL").reduce((s, a) => s.plus(a.balance), new Decimal(0));
    let accountsForeign = new Decimal(0);
    const missingFx: string[] = [];
    const byCcy = new Map<string, Decimal>();
    for (const a of accounts.filter((a) => a.currency !== "BRL")) byCcy.set(a.currency, (byCcy.get(a.currency) ?? new Decimal(0)).plus(a.balance));
    for (const [ccy, amount] of byCcy) {
      if (amount.isZero()) continue;
      const fx = await getFxForDate(db, ccy, date);
      if (fx) accountsForeign = accountsForeign.plus(amount.times(fx.rate));
      else missingFx.push(ccy);
    }

    let investmentsBR = new Decimal(0);
    let investmentsINTL = new Decimal(0);
    for (const list of byPosition.values()) {
      const upTo = list.filter((o) => toIsoDate(o.date) <= date);
      if (!upTo.length) continue;
      const asset = list[0]!.position.asset;
      const state = computePosition(
        upTo.map((o) => ({ type: o.type, date: toIsoDate(o.date), quantity: o.quantity?.toString() ?? null, unitPrice: o.unitPrice?.toString() ?? null, amount: o.amount?.toString() ?? null, fees: o.fees.toString(), taxes: o.taxes.toString(), factor: o.factor?.toString() ?? null, fxRate: o.fxRate?.toString() ?? null })),
        asset.currency === "BRL",
      );
      if (asset.market === "BR") investmentsBR = investmentsBR.plus(state.costBRL);
      else investmentsINTL = investmentsINTL.plus(state.costBRL);
    }

    const charged = installments.filter((i) => toIsoDate(i.purchase.date) <= date).reduce((s, i) => s.plus(D(i.amount)), new Decimal(0));
    const paid = payments.filter((p) => toIsoDate(p.date) <= date).reduce((s, p) => s.plus(D(p.amount)), new Decimal(0));
    const cards = Decimal.max(charged.minus(paid), 0);
    const debtTotal = debts
      .filter((d) => toIsoDate(d.startDate) <= date)
      .reduce((s, d) => s.plus(Decimal.max(D(d.startBalance).minus(d.entries.filter((e) => toIsoDate(e.date) <= date).reduce((a, e) => a.plus(D(e.principal)), new Decimal(0))), 0)), new Decimal(0));

    points.push({ ...composeNetWorth({ accountsBRL, accountsForeign, investmentsBR, investmentsINTL, cards, debts: debtTotal }), month, date, basis: "estimate", missingFx });
  }
  return points;
}
