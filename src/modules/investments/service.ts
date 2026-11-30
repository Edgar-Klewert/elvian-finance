import type { Db } from "@/lib/db";
import { getCredentials } from "@/modules/integrations/credentials";
import { AppError } from "@/lib/errors";
import {
  addMonths,
  currentMonth,
  dateOnly,
  toIsoDate,
  todayIso,
} from "@/lib/dates";
import { D, Decimal, parseMoneyInput } from "@/lib/money";
import { logger } from "@/lib/logger";
import { Prisma } from "@/generated/prisma/client";
import {
  quoteProviderFor,
  fxProviderFor,
  QUOTE_PROVIDERS,
} from "@/integrations/registry";
import type { AssetRef, QuoteResult } from "@/integrations/contracts/quotes";
import {
  ASSET_CATEGORIES,
  BROKER_SUGGESTIONS,
  INCOME_TYPES,
  isValuedByTotal,
  OPERATION_LABEL,
  type AssetCategoryValue,
  type OperationTypeValue,
} from "./domain/catalog";
import {
  computePosition,
  PositionError,
  valuePosition,
  yieldOnCost,
  type OperationInput as CalcOp,
  type PositionState,
} from "./domain/position";
import { isStale, type QuoteKindValue } from "./domain/quote-freshness";
import {
  brokerSchema,
  manualPriceSchema,
  noteSchema,
  operationInputSchema,
} from "./schemas";

const dec = (v: Decimal, places = 4) => new Prisma.Decimal(v.toFixed(places));
const num = (v: string | null) => (v === null ? null : parseMoneyInput(v)!);

// ---------------------------------------------------------------------------
// Corretoras (instituições do tipo corretora)
// ---------------------------------------------------------------------------

/** Somente corretoras. Bancos ficam em Contas, mesmo que sejam do mesmo grupo. */
export async function listBrokers(db: Db, userId: string) {
  return db.institution.findMany({
    where: { userId, kind: "BROKER" },
    orderBy: { name: "asc" },
  });
}

async function findOrCreateBroker(
  tx: Prisma.TransactionClient,
  userId: string,
  name: string,
) {
  const existing = await tx.institution.findFirst({
    where: {
      userId,
      kind: "BROKER",
      name: { equals: name, mode: "insensitive" },
    },
  });
  if (existing) return existing;
  const suggestion = BROKER_SUGGESTIONS.find(
    (b) => b.name.toLowerCase() === name.toLowerCase(),
  );
  return tx.institution.create({
    data: {
      userId,
      name: suggestion?.name ?? name,
      kind: "BROKER",
      color: suggestion?.color ?? "#5a6f74",
    },
  });
}

export async function renameBroker(
  db: Db,
  userId: string,
  id: string,
  raw: unknown,
) {
  const { name } = brokerSchema.parse(raw);
  const broker = await db.institution.findFirst({
    where: { id, userId, kind: "BROKER" },
  });
  if (!broker)
    throw new AppError("NOT_FOUND", "Corretora não encontrada.", 404);
  const dup = await db.institution.findFirst({
    where: {
      userId,
      kind: "BROKER",
      name: { equals: name, mode: "insensitive" },
      NOT: { id },
    },
  });
  if (dup)
    throw new AppError("DUPLICATE", "Já existe uma corretora com esse nome.");
  const suggestion = BROKER_SUGGESTIONS.find(
    (b) => b.name.toLowerCase() === name.toLowerCase(),
  );
  await db.institution.update({
    where: { id },
    data: {
      name: suggestion?.name ?? name,
      ...(suggestion ? { color: suggestion.color } : {}),
    },
  });
}

export async function createBroker(db: Db, userId: string, raw: unknown) {
  const { name } = brokerSchema.parse(raw);
  return db.$transaction((tx) => findOrCreateBroker(tx, userId, name));
}

// ---------------------------------------------------------------------------
// Câmbio
// ---------------------------------------------------------------------------

export interface FxInfo {
  rate: Decimal;
  date: string;
  source: string;
}

/** Câmbio de uma data: banco local primeiro; senão, provedor (e grava). Nunca inventa. */
export async function getFxForDate(
  db: Db,
  base: string,
  date: string,
): Promise<FxInfo | null> {
  if (base === "BRL") return { rate: new Decimal(1), date, source: "—" };
  const cached = await db.fxRate.findFirst({
    where: {
      base,
      quote: "BRL",
      date: { lte: dateOnly(date), gte: dateOnly(addDays(date, -6)) },
    },
    orderBy: { date: "desc" },
  });
  if (cached && toIsoDate(cached.date) === date)
    return { rate: D(cached.rate), date, source: cached.source };
  const provider = fxProviderFor(base);
  if (provider) {
    const r = await provider.getRate(base, date);
    if (r.ok) {
      // Várias telas pedem o câmbio ao mesmo tempo: "ON CONFLICT DO NOTHING" evita erro de duplicidade.
      await db.fxRate.createMany({
        data: [{ base, quote: "BRL", date: dateOnly(r.date), source: r.source, rate: dec(r.rate, 10) }],
        skipDuplicates: true,
      });
      return { rate: r.rate, date: r.date, source: r.source };
    }
  }
  return cached
    ? {
        rate: D(cached.rate),
        date: toIsoDate(cached.date),
        source: cached.source,
      }
    : null;
}

/** Evita repetir chamadas ao provedor a cada página quando ele está fora do ar. */
const fxFailures = new Map<string, number>();

/** Consultas de câmbio em andamento: pedidos simultâneos (várias partes da mesma página) reaproveitam a mesma. */
const fxInFlight = new Map<string, Promise<FxInfo | null>>();

/** Câmbio mais recente disponível (para avaliar a carteira hoje). */
export function getFxNow(db: Db, base: string): Promise<FxInfo | null> {
  const running = fxInFlight.get(base);
  if (running) return running;
  const p = fetchFxNow(db, base).finally(() => fxInFlight.delete(base));
  fxInFlight.set(base, p);
  return p;
}

async function fetchFxNow(db: Db, base: string): Promise<FxInfo | null> {
  if (base === "BRL")
    return { rate: new Decimal(1), date: todayIso(), source: "—" };
  const latest = await db.fxRate.findFirst({
    where: { base, quote: "BRL" },
    orderBy: { date: "desc" },
  });
  const today = todayIso();
  if (latest && daysBetween(toIsoDate(latest.date), today) <= 1)
    return {
      rate: D(latest.rate),
      date: toIsoDate(latest.date),
      source: latest.source,
    };
  const lastFail = fxFailures.get(base);
  if (lastFail && Date.now() - lastFail < 10 * 60_000)
    return latest
      ? {
          rate: D(latest.rate),
          date: toIsoDate(latest.date),
          source: latest.source,
        }
      : null;
  try {
    const fresh = await getFxForDate(db, base, today);
    if (!fresh) fxFailures.set(base, Date.now());
    return (
      fresh ??
      (latest
        ? {
            rate: D(latest.rate),
            date: toIsoDate(latest.date),
            source: latest.source,
          }
        : null)
    );
  } catch (e) {
    fxFailures.set(base, Date.now());
    logger.warn(
      { base, err: e instanceof Error ? e.message : "unknown" },
      "fx lookup failed",
    );
    return latest
      ? {
          rate: D(latest.rate),
          date: toIsoDate(latest.date),
          source: latest.source,
        }
      : null;
  }
}

export async function saveManualFx(
  db: Db,
  base: string,
  date: string,
  rate: Decimal,
) {
  await db.fxRate.upsert({
    where: {
      base_quote_date_source: {
        base,
        quote: "BRL",
        date: dateOnly(date),
        source: "Manual",
      },
    },
    create: {
      base,
      quote: "BRL",
      date: dateOnly(date),
      source: "Manual",
      rate: dec(rate, 10),
    },
    update: { rate: dec(rate, 10) },
  });
}

// ---------------------------------------------------------------------------
// Operações
// ---------------------------------------------------------------------------

function toCalc(o: {
  type: string;
  date: Date;
  quantity: Prisma.Decimal | null;
  unitPrice: Prisma.Decimal | null;
  amount: Prisma.Decimal | null;
  fees: Prisma.Decimal;
  taxes: Prisma.Decimal;
  factor: Prisma.Decimal | null;
  fxRate: Prisma.Decimal | null;
}): CalcOp {
  return {
    type: o.type as OperationTypeValue,
    date: toIsoDate(o.date),
    quantity: o.quantity?.toString() ?? null,
    unitPrice: o.unitPrice?.toString() ?? null,
    amount: o.amount?.toString() ?? null,
    fees: o.fees.toString(),
    taxes: o.taxes.toString(),
    factor: o.factor?.toString() ?? null,
    fxRate: o.fxRate?.toString() ?? null,
  };
}

/** Valor de caixa (moeda do ativo, com sinal) que a operação movimenta na conta. */
function cashEffect(
  type: OperationTypeValue,
  q: Decimal | null,
  p: Decimal | null,
  amount: Decimal | null,
  fees: Decimal,
  taxes: Decimal,
): {
  kind: "INVESTMENT_OUT" | "INVESTMENT_IN" | "INVESTMENT_INCOME" | "EXPENSE";
  value: Decimal;
} | null {
  switch (type) {
    case "BUY":
      return {
        kind: "INVESTMENT_OUT",
        value: q!.times(p!).plus(fees).negated(),
      };
    case "SELL":
      return { kind: "INVESTMENT_IN", value: q!.times(p!).minus(fees) };
    case "AMORTIZATION":
      return { kind: "INVESTMENT_IN", value: amount!.minus(taxes).minus(fees) };
    case "DIVIDEND":
    case "JCP":
    case "INTEREST":
      return {
        kind: "INVESTMENT_INCOME",
        value: amount!.minus(taxes).minus(fees),
      };
    case "FEE":
      return { kind: "EXPENSE", value: amount!.negated() };
    default:
      return null;
  }
}

/**
 * Registra uma operação. Cria ativo, corretora e posição quando necessário, valida a
 * posição resultante (ex.: não vender mais do que tem) e, se escolhida uma conta,
 * gera o lançamento de caixa vinculado — sem contar aporte como despesa.
 */
export async function recordOperation(db: Db, userId: string, raw: unknown) {
  const input = operationInputSchema.parse(raw);
  const today = todayIso();
  const future = input.date > today;
  if (future && !INCOME_TYPES.has(input.type))
    throw new AppError(
      "FUTURE",
      "Só proventos anunciados podem ter data futura.",
    );
  if (future && input.accountId)
    throw new AppError(
      "FUTURE_CASH",
      "Provento futuro não pode ser creditado em conta ainda. Registre o crédito quando for pago.",
    );

  return db.$transaction(async (tx) => {
    // 1) Posição
    let positionId = input.positionId;
    if (positionId) {
      const p = await tx.position.findFirst({
        where: { id: positionId, userId },
      });
      if (!p) throw new AppError("NOT_FOUND", "Posição não encontrada.", 404);
    } else {
      let assetId = input.assetId;
      if (assetId) {
        if (!(await tx.asset.findFirst({ where: { id: assetId, userId } })))
          throw new AppError("NOT_FOUND", "Ativo não encontrado.", 404);
      } else {
        const a = input.newAsset!;
        const cat = ASSET_CATEGORIES[a.category as AssetCategoryValue];
        if (cat.market !== a.market)
          throw new AppError(
            "CATEGORY",
            "Categoria incompatível com o mercado.",
          );
        if (a.market === "BR" && a.currency !== "BRL")
          throw new AppError("CURRENCY", "Ativos no Brasil são em reais.");
        if (!cat.unitBased || a.ticker === null) {
          // renda fixa sem código: cada cadastro é um título distinto
        } else {
          const dup = await tx.asset.findFirst({
            where: { userId, market: a.market, ticker: a.ticker },
          });
          if (dup) assetId = dup.id;
        }
        assetId ??= (
          await tx.asset.create({
            data: {
              userId,
              market: a.market,
              category: a.category as AssetCategoryValue,
              ticker: a.ticker,
              name: a.name,
              currency: a.currency,
              country: a.country,
              exchange: a.exchange,
              sector: a.sector,
            },
          })
        ).id;
      }
      let brokerId = input.brokerId;
      if (brokerId) {
        if (
          !(await tx.institution.findFirst({
            where: { id: brokerId, userId, kind: "BROKER" },
          }))
        )
          throw new AppError("NOT_FOUND", "Corretora não encontrada.", 404);
      } else {
        brokerId = (await findOrCreateBroker(tx, userId, input.newBrokerName!))
          .id;
      }
      const pos = await tx.position.upsert({
        where: { assetId_brokerId: { assetId, brokerId } },
        create: { userId, assetId, brokerId },
        update: {},
      });
      positionId = pos.id;
    }

    const position = await tx.position.findFirstOrThrow({
      where: { id: positionId, userId },
      include: { asset: true, broker: true, operations: true },
    });
    const isBRL = position.asset.currency === "BRL";
    let fxRate = num(input.fxRate);
    if (isBRL) fxRate = null;
    if (
      !isBRL &&
      !fxRate &&
      ["BUY", "SELL", "BONUS", "AMORTIZATION"].includes(input.type)
    ) {
      throw new AppError(
        "FX_REQUIRED",
        `Informe o câmbio (R$ por 1 ${position.asset.currency}) da data da operação.`,
      );
    }

    // 2) Valida a posição resultante
    const newOp: CalcOp = {
      type: input.type,
      date: input.date,
      quantity: input.quantity && num(input.quantity),
      unitPrice: input.unitPrice && num(input.unitPrice),
      amount: input.amount && num(input.amount),
      fees: num(input.fees),
      taxes: num(input.taxes),
      factor: input.factor && num(input.factor),
      fxRate,
    };
    try {
      computePosition([...position.operations.map(toCalc), newOp], isBRL);
    } catch (e) {
      if (e instanceof PositionError) throw new AppError(e.code, e.message);
      throw e;
    }

    // 3) Lançamento de caixa vinculado
    let cashTransactionId: string | null = null;
    if (input.accountId) {
      const account = await tx.account.findFirst({
        where: { id: input.accountId, userId },
      });
      if (!account)
        throw new AppError("NOT_FOUND", "Conta não encontrada.", 404);
      if (account.archivedAt)
        throw new AppError("ARCHIVED", "A conta escolhida está arquivada.");
      if (input.date < toIsoDate(account.openingDate))
        throw new AppError(
          "BEFORE_OPENING",
          "A data é anterior ao saldo inicial da conta.",
        );
      const effect = cashEffect(
        input.type,
        num(input.quantity),
        num(input.unitPrice),
        num(input.amount),
        num(input.fees) ?? new Decimal(0),
        num(input.taxes) ?? new Decimal(0),
      );
      if (effect && !effect.value.isZero()) {
        let value = effect.value;
        if (account.currency !== position.asset.currency) {
          if (account.currency !== "BRL" || !fxRate)
            throw new AppError(
              "CURRENCY",
              `A conta está em ${account.currency} e o ativo em ${position.asset.currency}. Informe o câmbio ou use uma conta na mesma moeda.`,
            );
          value = value.times(fxRate);
        }
        const label = `${OPERATION_LABEL[input.type]} ${position.asset.ticker ?? position.asset.name}`;
        let categoryId: string | null = null;
        if (effect.kind === "INVESTMENT_INCOME") {
          const catName =
            input.type === "INTEREST" ? "Rendimentos" : "Dividendos";
          categoryId =
            (
              await tx.category.findFirst({
                where: {
                  userId,
                  kind: "INCOME",
                  name: catName,
                  archivedAt: null,
                },
              })
            )?.id ?? null;
        }
        const t = await tx.transaction.create({
          data: {
            userId,
            accountId: account.id,
            kind: effect.kind,
            amount: dec(value.toDecimalPlaces(2)),
            date: dateOnly(input.date),
            description: `${label} · ${position.broker.name}`,
            categoryId,
          },
        });
        cashTransactionId = t.id;
      }
    }

    const op = await tx.investmentOperation.create({
      data: {
        userId,
        positionId: position.id,
        type: input.type,
        date: dateOnly(input.date),
        quantity: input.quantity ? dec(num(input.quantity)!, 10) : null,
        unitPrice: input.unitPrice ? dec(num(input.unitPrice)!, 10) : null,
        amount: input.amount ? dec(num(input.amount)!) : null,
        fees: dec(num(input.fees) ?? new Decimal(0)),
        taxes: dec(num(input.taxes) ?? new Decimal(0)),
        factor: input.factor ? dec(num(input.factor)!, 10) : null,
        fxRate: fxRate ? dec(fxRate, 10) : null,
        fxSource: fxRate ? (input.fxSource ?? "Manual") : null,
        notes: input.notes,
        cashTransactionId,
      },
    });
    if (fxRate && input.fxSource === "Manual")
      await tx.fxRate.upsert({
        where: {
          base_quote_date_source: {
            base: position.asset.currency,
            quote: "BRL",
            date: dateOnly(input.date),
            source: "Manual",
          },
        },
        create: {
          base: position.asset.currency,
          quote: "BRL",
          date: dateOnly(input.date),
          source: "Manual",
          rate: dec(fxRate, 10),
        },
        update: { rate: dec(fxRate, 10) },
      });
    await tx.auditLog.create({
      data: {
        userId,
        action: "investment.operation.create",
        entity: "InvestmentOperation",
        entityId: op.id,
      },
    });
    return { operationId: op.id, positionId: position.id };
  });
}

/** Exclui a operação (e o lançamento de caixa vinculado), desde que a posição continue válida. */
export async function deleteOperation(
  db: Db,
  userId: string,
  operationId: string,
) {
  const op = await db.investmentOperation.findFirst({
    where: { id: operationId, userId },
    include: { position: { include: { asset: true, operations: true } } },
  });
  if (!op) throw new AppError("NOT_FOUND", "Operação não encontrada.", 404);
  try {
    computePosition(
      op.position.operations.filter((o) => o.id !== op.id).map(toCalc),
      op.position.asset.currency === "BRL",
    );
  } catch (e) {
    if (e instanceof PositionError)
      throw new AppError(
        "WOULD_BREAK",
        `Sem esta operação a posição ficaria inválida: ${e.message} Exclua antes as operações posteriores.`,
      );
    throw e;
  }
  await db.$transaction(async (tx) => {
    await tx.investmentOperation.delete({ where: { id: op.id } });
    if (op.cashTransactionId)
      await tx.transaction.update({
        where: { id: op.cashTransactionId },
        data: { deletedAt: new Date() },
      });
    const remaining = await tx.investmentOperation.count({
      where: { positionId: op.positionId },
    });
    if (remaining === 0)
      await tx.position.delete({ where: { id: op.positionId } });
    await tx.auditLog.create({
      data: {
        userId,
        action: "investment.operation.delete",
        entity: "InvestmentOperation",
        entityId: op.id,
      },
    });
  });
  return {
    positionRemoved:
      (await db.position.count({ where: { id: op.positionId } })) === 0,
  };
}

// ---------------------------------------------------------------------------
// Cotações
// ---------------------------------------------------------------------------

/** Preço manual. Em renda fixa, o usuário informa o valor total da posição; guardamos por unidade. */
export async function setManualPrice(db: Db, userId: string, raw: unknown) {
  const input = manualPriceSchema.parse(raw);
  const pos = await db.position.findFirst({
    where: { id: input.positionId, userId },
    include: { asset: true, operations: true },
  });
  if (!pos) throw new AppError("NOT_FOUND", "Posição não encontrada.", 404);
  const value = parseMoneyInput(input.value)!;
  let unit = value;
  if (input.mode === "TOTAL") {
    const state = computePosition(
      pos.operations.filter((o) => toIsoDate(o.date) <= todayIso()).map(toCalc),
      pos.asset.currency === "BRL",
    );
    if (state.quantity.lte(0))
      throw new AppError("EMPTY", "A posição está zerada.");
    unit = value.div(state.quantity);
  }
  // Ativo acompanhado pelo valor: guarda o preço de mercado de agora, base para corrigir o valor depois.
  let refPrice: Prisma.Decimal | null = null;
  if (pos.asset.trackByValue && pos.asset.ticker) {
    const ref = {
      id: pos.assetId,
      ticker: pos.asset.ticker,
      market: pos.asset.market,
      category: pos.asset.category,
      currency: pos.asset.currency,
    };
    const provider = quoteProviderFor(ref);
    const creds = provider ? await getCredentials(db, userId) : {};
    if (provider?.configured(creds)) {
      try {
        const [r] = await provider.getQuotes([ref], creds);
        if (r?.ok) refPrice = dec(r.price, 10);
      } catch {
        /* sem preço de referência: a próxima atualização usa o preço de então */
      }
    }
  }
  await db.priceQuote.create({
    data: {
      assetId: pos.assetId,
      price: dec(unit, 10),
      currency: pos.asset.currency,
      asOf: new Date(),
      kind: "MANUAL",
      source: "Manual",
      refPrice,
    },
  });
}

export interface RefreshSummary {
  updated: number;
  skippedFresh: number;
  notConfigured: string[];
  noProvider: number;
  failed: { ticker: string; reason: string }[];
}

/**
 * Valor de um ativo acompanhado pelo valor, corrigido pela variação do preço desde o último valor informado:
 * valor atual = valor informado × (preço agora ÷ preço quando foi informado) + aplicações − resgates feitos depois.
 * O último valor informado (cotação MANUAL) é a âncora. Se ela ainda não tem o preço de mercado da época,
 * o preço de agora vira a referência e o valor não muda nesta rodada.
 */
async function scaleByValue(
  db: Db,
  assetId: string,
  pos: { ops: CalcOp[]; quantity: Decimal },
  r: Extract<QuoteResult, { ok: true }>,
): Promise<"UPDATED" | "ANCHORED" | "NO_ANCHOR"> {
  const anchor = await db.priceQuote.findFirst({
    where: { assetId, kind: "MANUAL" },
    orderBy: { createdAt: "desc" },
  });
  if (!anchor) return "NO_ANCHOR";
  if (!anchor.refPrice || D(anchor.refPrice).lte(0)) {
    await db.priceQuote.update({
      where: { id: anchor.id },
      data: { refPrice: dec(r.price, 10) },
    });
    return "ANCHORED";
  }
  const anchorDay = toIsoDate(anchor.asOf);
  const qtyAtAnchor = computePosition(
    pos.ops.filter((o) => o.date <= anchorDay),
    true,
  ).quantity;
  const ratio = r.price.div(D(anchor.refPrice));
  let total = D(anchor.price).times(qtyAtAnchor).times(ratio);
  for (const o of pos.ops.filter((x) => x.date > anchorDay)) {
    const v = D(o.quantity ?? 0).times(D(o.unitPrice ?? 0));
    if (o.type === "BUY") total = total.plus(v);
    else if (o.type === "SELL") total = total.minus(v);
  }
  if (pos.quantity.lte(0)) return "NO_ANCHOR";
  await db.priceQuote.create({
    data: {
      assetId,
      price: dec(total.div(pos.quantity), 10),
      currency: r.currency,
      asOf: r.asOf,
      kind: r.kind,
      source: `${r.source} · variação do preço`,
      dailyChangePct: r.dailyChangePct ? dec(r.dailyChangePct, 6) : null,
      refPrice: dec(r.price, 10),
    },
  });
  return "UPDATED";
}

/** Atualiza cotações das posições abertas, respeitando cache mínimo de 15 min por ativo. */
export async function refreshQuotes(
  db: Db,
  userId: string,
  market?: "BR" | "INTL",
): Promise<RefreshSummary> {
  const positions = await db.position.findMany({
    where: { userId, ...(market ? { asset: { market } } : {}) },
    include: { asset: true, operations: true },
  });
  const open = new Map<string, AssetRef>();
  // Ativos acompanhados pelo valor (ex.: fracionárias na Nomad): o valor informado é corrigido pela variação do preço.
  const scaled = new Map<string, { ops: CalcOp[]; quantity: Decimal }>();
  for (const p of positions) {
    const s = computePosition(
      p.operations.map(toCalc),
      p.asset.currency === "BRL",
    );
    if (s.quantity.lte(0)) continue;
    const ref = {
      id: p.assetId,
      ticker: p.asset.ticker,
      market: p.asset.market,
      category: p.asset.category,
      currency: p.asset.currency,
    };
    if (
      !isValuedByTotal(
        p.asset.category as AssetCategoryValue,
        p.asset.trackByValue,
      )
    )
      open.set(p.assetId, ref);
    else if (p.asset.trackByValue && p.asset.ticker) {
      const cur = scaled.get(p.assetId) ?? {
        ops: [],
        quantity: new Decimal(0),
      };
      scaled.set(p.assetId, {
        ops: [...cur.ops, ...p.operations.map(toCalc)],
        quantity: cur.quantity.plus(s.quantity),
      });
      open.set(p.assetId, ref);
    }
  }
  const summary: RefreshSummary = {
    updated: 0,
    skippedFresh: 0,
    notConfigured: [],
    noProvider: 0,
    failed: [],
  };
  const byProvider = new Map<string, AssetRef[]>();
  const fresh = new Date(Date.now() - 15 * 60_000);
  for (const a of open.values()) {
    const provider = quoteProviderFor(a);
    if (!provider) {
      summary.noProvider++;
      continue;
    }
    const last = await db.priceQuote.findFirst({
      where: { assetId: a.id, kind: { not: "MANUAL" } },
      orderBy: { createdAt: "desc" },
    });
    if (last && last.createdAt > fresh) {
      summary.skippedFresh++;
      continue;
    }
    byProvider.set(provider.id, [...(byProvider.get(provider.id) ?? []), a]);
  }
  const creds = byProvider.size ? await getCredentials(db, userId) : {};
  for (const [id, assets] of byProvider) {
    const provider = QUOTE_PROVIDERS.find((p) => p.id === id)!;
    if (!provider.configured(creds)) {
      summary.notConfigured.push(provider.label);
      continue;
    }
    const results = await provider.getQuotes(assets, creds);
    for (const r of results) {
      const a = open.get(r.assetId)!;
      if (r.ok && scaled.has(r.assetId)) {
        const done = await scaleByValue(
          db,
          r.assetId,
          scaled.get(r.assetId)!,
          r,
        );
        if (done === "UPDATED") summary.updated++;
        else if (done === "ANCHORED") summary.skippedFresh++;
        else
          summary.failed.push({
            ticker: a.ticker ?? a.id,
            reason: "sem valor informado",
          });
      } else if (r.ok) {
        await db.priceQuote.create({
          data: {
            assetId: r.assetId,
            price: dec(r.price, 10),
            currency: r.currency,
            asOf: r.asOf,
            kind: r.kind,
            source: r.source,
            dailyChangePct: r.dailyChangePct ? dec(r.dailyChangePct, 6) : null,
            refPrice: dec(r.price, 10),
          },
        });
        summary.updated++;
      } else {
        summary.failed.push({ ticker: a.ticker ?? a.id, reason: r.reason });
      }
    }
  }
  return summary;
}

// ---------------------------------------------------------------------------
// Carteira
// ---------------------------------------------------------------------------

export interface QuoteInfo {
  price: Decimal;
  asOf: Date;
  kind: QuoteKindValue;
  source: string;
  dailyChangePct: Decimal | null;
  stale: boolean;
}

export interface PortfolioRow {
  positionId: string;
  asset: {
    id: string;
    ticker: string | null;
    name: string;
    category: AssetCategoryValue;
    market: "BR" | "INTL";
    currency: string;
    country: string;
    trackByValue: boolean;
  };
  broker: { id: string; name: string; color: string };
  state: PositionState;
  quote: QuoteInfo | null;
  valuation: ReturnType<typeof valuePosition>;
  /** Valor em reais usado nos totais: mercado se houver cotação, senão custo (sinalizado). */
  valueBRL: Decimal;
  valuedAtCost: boolean;
  income12mNet: Decimal;
  yoc: Decimal | null;
  upcomingIncome: Decimal;
  weight: Decimal | null; // % da carteira
}

export interface PortfolioSummary {
  rows: PortfolioRow[];
  closedRows: PortfolioRow[];
  totals: {
    valueBRL: Decimal;
    costBRL: Decimal;
    unrealizedBRL: Decimal;
    realizedBRL: Decimal;
    incomeBRL: Decimal;
    priceEffectBRL: Decimal;
    fxEffectBRL: Decimal;
    positionsAtCost: number;
  };
  /** Totais na moeda original dos ativos (ex.: carteira em dólar), sem conversão. */
  byCurrency: {
    currency: string;
    value: Decimal;
    cost: Decimal;
    unrealized: Decimal;
    realized: Decimal;
    income: Decimal;
  }[];
  fx: Record<string, FxInfo | null>;
}

export async function getPortfolio(
  db: Db,
  userId: string,
  opts: { market?: "BR" | "INTL"; brokerId?: string } = {},
): Promise<PortfolioSummary> {
  const positions = await db.position.findMany({
    where: {
      userId,
      ...(opts.market ? { asset: { market: opts.market } } : {}),
      ...(opts.brokerId ? { brokerId: opts.brokerId } : {}),
    },
    include: { asset: true, broker: true, operations: true },
  });
  const assetIds = [...new Set(positions.map((p) => p.assetId))];
  const quotes = assetIds.length
    ? await db.$queryRaw<
        {
          assetId: string;
          price: Prisma.Decimal;
          asOf: Date;
          kind: QuoteKindValue;
          source: string;
          dailyChangePct: Prisma.Decimal | null;
        }[]
      >`
        SELECT DISTINCT ON ("assetId") "assetId", "price", "asOf", "kind"::text AS kind, "source", "dailyChangePct"
        FROM "PriceQuote" WHERE "assetId" IN (${Prisma.join(assetIds)})
        ORDER BY "assetId", "createdAt" DESC`
    : [];
  const quoteBy = new Map(quotes.map((q) => [q.assetId, q]));

  const currencies = [
    ...new Set(
      positions.map((p) => p.asset.currency).filter((c) => c !== "BRL"),
    ),
  ];
  const fx: Record<string, FxInfo | null> = {};
  for (const c of currencies) fx[c] = await getFxNow(db, c);

  const today = todayIso();
  const yearAgo = `${addMonths(currentMonth(), -12)}-01`;
  const rows: PortfolioRow[] = [];
  for (const p of positions) {
    const isBRL = p.asset.currency === "BRL";
    const past = p.operations.filter((o) => toIsoDate(o.date) <= today);
    const state = computePosition(past.map(toCalc), isBRL);
    const q = quoteBy.get(p.assetId);
    const category = p.asset.category as AssetCategoryValue;
    const quote: QuoteInfo | null = q
      ? {
          price: D(q.price),
          asOf: q.asOf,
          kind: q.kind,
          source: q.source,
          dailyChangePct: q.dailyChangePct ? D(q.dailyChangePct) : null,
          stale: isStale(
            q.asOf,
            q.kind,
            isValuedByTotal(category, p.asset.trackByValue),
          ),
        }
      : null;
    const fxNow = isBRL ? new Decimal(1) : (fx[p.asset.currency]?.rate ?? null);
    const valuation = valuePosition(state, quote?.price ?? null, fxNow);
    let valueBRL: Decimal;
    let valuedAtCost = false;
    if (valuation.marketValueBRL) valueBRL = valuation.marketValueBRL;
    else {
      valuedAtCost = true;
      valueBRL = fxNow ? state.cost.times(fxNow) : state.costBRL;
    }
    const income12 = computePosition(
      past
        .filter(
          (o) =>
            toIsoDate(o.date) >= yearAgo &&
            INCOME_TYPES.has(o.type as OperationTypeValue),
        )
        .map(toCalc),
      true,
    ).incomeNet;
    const upcoming = p.operations
      .filter(
        (o) =>
          toIsoDate(o.date) > today &&
          INCOME_TYPES.has(o.type as OperationTypeValue),
      )
      .reduce(
        (acc, o) => acc.plus(D(o.amount ?? 0).minus(D(o.taxes))),
        new Decimal(0),
      );
    rows.push({
      positionId: p.id,
      asset: {
        id: p.asset.id,
        ticker: p.asset.ticker,
        name: p.asset.name,
        category,
        market: p.asset.market,
        currency: p.asset.currency,
        country: p.asset.country,
        trackByValue: p.asset.trackByValue,
      },
      broker: { id: p.broker.id, name: p.broker.name, color: p.broker.color },
      state,
      quote,
      valuation,
      valueBRL,
      valuedAtCost,
      income12mNet: income12,
      yoc: yieldOnCost(income12, state.cost),
      upcomingIncome: upcoming,
      weight: null,
    });
  }

  const openRows = rows.filter((r) => r.state.quantity.gt(0));
  const closedRows = rows.filter((r) => r.state.quantity.lte(0));
  const total = openRows.reduce((a, r) => a.plus(r.valueBRL), new Decimal(0));
  for (const r of openRows)
    r.weight = total.gt(0) ? r.valueBRL.div(total) : null;
  openRows.sort((a, b) => b.valueBRL.comparedTo(a.valueBRL));

  const sum = (f: (r: PortfolioRow) => Decimal | null, list = rows) =>
    list.reduce((a, r) => a.plus(f(r) ?? 0), new Decimal(0));
  const rowCurrencies = [...new Set(rows.map((r) => r.asset.currency))].sort();
  const byCurrency = rowCurrencies.map((currency) => {
    const open = openRows.filter((r) => r.asset.currency === currency);
    const all = rows.filter((r) => r.asset.currency === currency);
    return {
      currency,
      value: sum((r) => r.valuation.marketValue ?? r.state.cost, open),
      cost: sum((r) => r.state.cost, open),
      unrealized: sum((r) => r.valuation.unrealized, open),
      realized: sum((r) => r.state.realized, all),
      income: sum((r) => r.state.incomeNet, all),
    };
  });
  return {
    byCurrency,
    rows: openRows,
    closedRows,
    totals: {
      valueBRL: total,
      costBRL: sum((r) => r.state.costBRL, openRows),
      unrealizedBRL: sum(
        (r) => (r.valuedAtCost ? null : r.valuation.unrealizedBRL),
        openRows,
      ),
      realizedBRL: sum((r) => r.state.realizedBRL),
      incomeBRL: sum((r) => r.state.incomeNetBRL),
      priceEffectBRL: sum(
        (r) => (r.valuedAtCost ? null : r.valuation.priceEffectBRL),
        openRows,
      ),
      fxEffectBRL: sum(
        (r) => (r.valuedAtCost ? null : r.valuation.fxEffectBRL),
        openRows,
      ),
      positionsAtCost: openRows.filter((r) => r.valuedAtCost).length,
    },
    fx,
  };
}

export async function getPositionDetail(
  db: Db,
  userId: string,
  positionId: string,
) {
  const p = await db.position.findFirst({
    where: { id: positionId, userId },
    include: {
      asset: { include: { notes: { orderBy: { createdAt: "desc" } } } },
      broker: true,
      operations: {
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: {
          cashTransaction: {
            select: {
              id: true,
              accountId: true,
              account: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  if (!p) throw new AppError("NOT_FOUND", "Posição não encontrada.", 404);
  const portfolio = await getPortfolio(db, userId, { market: p.asset.market });
  const row = [...portfolio.rows, ...portfolio.closedRows].find(
    (r) => r.positionId === positionId,
  )!;
  const otherPositions = await db.position.findMany({
    where: { userId, assetId: p.assetId, NOT: { id: p.id } },
    include: { broker: true },
  });
  return { position: p, row, fx: portfolio.fx, otherPositions };
}

// ---------------------------------------------------------------------------
// Proventos
// ---------------------------------------------------------------------------

export async function incomeReport(db: Db, userId: string, months = 12) {
  const ops = await db.investmentOperation.findMany({
    where: { userId, type: { in: ["DIVIDEND", "JCP", "INTEREST"] } },
    include: { position: { include: { asset: true, broker: true } } },
    orderBy: { date: "desc" },
  });
  const today = todayIso();
  const toBRL = (o: (typeof ops)[number]) => {
    const net = D(o.amount ?? 0)
      .minus(D(o.taxes))
      .minus(D(o.fees));
    if (o.position.asset.currency === "BRL") return net;
    return o.fxRate ? net.times(D(o.fxRate)) : null;
  };
  const first = addMonths(currentMonth(), -(months - 1));
  const byMonth = new Map<string, Decimal>();
  for (let i = 0; i < months; i++)
    byMonth.set(addMonths(first, i), new Decimal(0));
  const byYear = new Map<string, Decimal>();
  let missingFx = 0;
  const received = ops.filter((o) => toIsoDate(o.date) <= today);
  for (const o of received) {
    const v = toBRL(o);
    if (!v) {
      missingFx++;
      continue;
    }
    const iso = toIsoDate(o.date);
    const m = iso.slice(0, 7);
    if (byMonth.has(m)) byMonth.set(m, byMonth.get(m)!.plus(v));
    const y = iso.slice(0, 4);
    byYear.set(y, (byYear.get(y) ?? new Decimal(0)).plus(v));
  }
  const row = (o: (typeof ops)[number]) => ({
    id: o.id,
    positionId: o.positionId,
    date: toIsoDate(o.date),
    type: o.type as OperationTypeValue,
    ticker: o.position.asset.ticker ?? o.position.asset.name,
    broker: o.position.broker.name,
    currency: o.position.asset.currency,
    gross: D(o.amount ?? 0),
    net: D(o.amount ?? 0)
      .minus(D(o.taxes))
      .minus(D(o.fees)),
    netBRL: toBRL(o),
  });
  return {
    monthly: [...byMonth.entries()].map(([month, total]) => ({ month, total })),
    yearly: [...byYear.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([year, total]) => ({ year, total })),
    upcoming: ops
      .filter((o) => toIsoDate(o.date) > today)
      .map(row)
      .reverse(),
    recent: received.slice(0, 50).map(row),
    missingFx,
  };
}

// ---------------------------------------------------------------------------
// Notas por ativo
// ---------------------------------------------------------------------------

export async function addNote(db: Db, userId: string, raw: unknown) {
  const input = noteSchema.parse(raw);
  if (!(await db.asset.findFirst({ where: { id: input.assetId, userId } })))
    throw new AppError("NOT_FOUND", "Ativo não encontrado.", 404);
  return db.assetNote.create({
    data: { userId, assetId: input.assetId, body: input.body },
  });
}

export async function deleteNote(db: Db, userId: string, id: string) {
  const { count } = await db.assetNote.deleteMany({ where: { id, userId } });
  if (!count) throw new AppError("NOT_FOUND", "Nota não encontrada.", 404);
}

export async function listAssetsForForm(db: Db, userId: string) {
  return db.asset.findMany({
    where: { userId },
    orderBy: [{ market: "asc" }, { ticker: "asc" }, { name: "asc" }],
    select: {
      id: true,
      ticker: true,
      name: true,
      market: true,
      category: true,
      currency: true,
      trackByValue: true,
    },
  });
}

// ---------------------------------------------------------------------------

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string) {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() -
      new Date(`${a}T00:00:00Z`).getTime()) /
      86_400_000,
  );
}
