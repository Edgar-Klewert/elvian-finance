/**
 * Importação de histórico de investimentos a partir de um arquivo JSON (compras, vendas, aplicações, proventos e
 * cotações informadas pelo app da corretora).
 *
 * - Idempotente: cada operação recebe um externalId estável (prefixo:data:sequência no dia).
 * - Não mexe em posições que já têm operações lançadas à mão: elas são listadas e puladas, a não ser que
 *   `replaceManual` esteja ligado (aí as operações manuais dessas posições são apagadas e substituídas).
 * - Valida cada posição com as mesmas regras do cadastro manual (preço médio, quantidade nunca negativa).
 * - Tudo numa transação. Sem `apply`, é desfeita no final (simulação).
 *
 * O arquivo com valores reais fica fora do Git (pasta private/).
 */
import { z } from "zod";
import type { Db } from "@/lib/db";
import { dateOnly, isIsoDate, toIsoDate } from "@/lib/dates";
import { D, Decimal } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { ASSET_CATEGORIES, BROKER_SUGGESTIONS, type AssetCategoryValue } from "./domain/catalog";
import { computePosition, PositionError } from "./domain/position";
import { bcbPtaxProvider } from "@/integrations/fx/bcb-ptax";

const num = z.string().regex(/^\d+(\.\d{1,10})?$/, "Use números como 123.45");
const isoDate = z.string().refine(isIsoDate, "Data inválida (AAAA-MM-DD)");

const assetSchema = z.object({
  market: z.enum(["BR", "INTL"]),
  category: z.string().refine((c) => c in ASSET_CATEGORIES, "Categoria desconhecida"),
  ticker: z.string().min(1).max(20).nullable(),
  name: z.string().min(1).max(120),
  currency: z.string().length(3).default("BRL"),
  /** Acompanhar pelo valor (aplicado e atual), sem quantidade de cotas. */
  trackByValue: z.boolean().optional(),
});

export const investmentHistorySchema = z.object({
  version: z.literal(1),
  source: z.string().optional(),
  keyPrefix: z.string().regex(/^[a-z0-9-]+$/),
  positions: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z0-9-]+$/),
        broker: z.string().min(1).max(60),
        /** Corretoras onde esta posição já foi importada antes: ela é movida para `broker`. */
        previousBrokers: z.array(z.string().min(1).max(60)).optional(),
        asset: assetSchema,
        operations: z
          .array(
            z.object({
              type: z.enum(["BUY", "SELL", "DIVIDEND", "JCP", "INTEREST", "AMORTIZATION", "FEE"]),
              date: isoDate,
              quantity: num.optional(),
              unitPrice: num.optional(),
              amount: num.optional(),
              fees: num.optional(),
              taxes: num.optional(),
              /** R$ por 1 unidade da moeda do ativo. Sem isto, busca a PTAX do dia (Banco Central). */
              fxRate: num.optional(),
              notes: z.string().max(500).optional(),
            }),
          )
          .min(1),
        /** Cotação mostrada pelo app (preço por unidade) ou valor total atual (renda fixa). */
        quote: z.object({ price: num.optional(), totalValue: num.optional(), asOf: z.string(), source: z.string().min(1).max(80) }).optional(),
        expected: z.object({ quantity: num.optional(), invested: num.optional() }).optional(),
      }),
    )
    .max(500),
});
export type InvestmentHistory = z.infer<typeof investmentHistorySchema>;

export type InvestmentImportReport = {
  applied: boolean;
  created: number;
  alreadyImported: number;
  manualConflicts: { position: string; operations: number; replaced: boolean }[];
  fxMissing: string[];
  moved: { position: string; from: string; to: string }[];
  positions: { label: string; broker: string; currency: string; byValue: boolean; quantity: string; avgPrice: string | null; invested: string; value: string | null; ok: boolean; expected?: string }[];
};

const fxCache = new Map<string, { rate: Decimal; source: string } | null>();
/** PTAX de venda do Banco Central na data (ou último dia útil anterior). Sem internet, devolve null. */
async function fxFor(currency: string, date: string) {
  const key = `${currency}:${date}`;
  if (!fxCache.has(key)) {
    try {
      const r = await bcbPtaxProvider.getRate(currency, date);
      fxCache.set(key, r.ok ? { rate: r.rate, source: r.source } : null);
    } catch {
      fxCache.set(key, null);
    }
  }
  return fxCache.get(key)!;
}

class Rollback extends Error {
  constructor(public report: InvestmentImportReport) {
    super("rollback");
  }
}

const dec = (v: Decimal, places = 4) => new Prisma.Decimal(v.toFixed(places));

export async function importInvestmentHistory(db: Db, userId: string, raw: unknown, opts: { apply: boolean; replaceManual?: boolean }): Promise<InvestmentImportReport> {
  const file = investmentHistorySchema.parse(raw);
  try {
    return await db.$transaction(
      async (tx) => {
        const report = await run(tx, userId, file, !!opts.replaceManual);
        if (!opts.apply) throw new Rollback(report);
        await tx.auditLog.create({ data: { userId, action: "investment.history.import", entity: "InvestmentOperation", metadata: { created: report.created } } });
        return { ...report, applied: true };
      },
      { maxWait: 15_000, timeout: 120_000 },
    );
  } catch (e) {
    if (e instanceof Rollback) return e.report;
    throw e;
  }
}

async function run(tx: Prisma.TransactionClient, userId: string, file: InvestmentHistory, replaceManual: boolean): Promise<InvestmentImportReport> {
  const report: InvestmentImportReport = { applied: false, created: 0, alreadyImported: 0, manualConflicts: [], fxMissing: [], moved: [], positions: [] };

  for (const spec of file.positions) {
    const cat = ASSET_CATEGORIES[spec.asset.category as AssetCategoryValue];
    if (cat.market !== spec.asset.market) throw new Error(`${spec.asset.name}: categoria incompatível com o mercado.`);

    // Corretora
    let broker = await tx.institution.findFirst({ where: { userId, kind: "BROKER", name: { equals: spec.broker, mode: "insensitive" } } });
    if (!broker) {
      const s = BROKER_SUGGESTIONS.find((b) => b.name.toLowerCase() === spec.broker.toLowerCase());
      broker = await tx.institution.create({ data: { userId, kind: "BROKER", name: s?.name ?? spec.broker, color: s?.color ?? "#5a6f74" } });
    }

    // Posição importada antes em outra corretora: muda de corretora (as operações vão junto).
    for (const prevName of spec.previousBrokers ?? []) {
      const prev = await tx.institution.findFirst({ where: { userId, kind: "BROKER", name: { equals: prevName, mode: "insensitive" } } });
      if (!prev) continue;
      const old = await tx.position.findFirst({
        where: { userId, brokerId: prev.id, asset: { market: spec.asset.market, ...(spec.asset.ticker ? { ticker: { equals: spec.asset.ticker, mode: "insensitive" } } : { ticker: null, name: { equals: spec.asset.name, mode: "insensitive" } }) } },
      });
      if (!old) continue;
      const clash = await tx.position.findFirst({ where: { assetId: old.assetId, brokerId: broker.id } });
      if (clash) throw new Error(`${spec.asset.name}: já existe a mesma posição em ${broker.name} e em ${prev.name}. Exclua uma delas antes.`);
      await tx.position.update({ where: { id: old.id }, data: { brokerId: broker.id } });
      report.moved.push({ position: spec.asset.ticker ?? spec.asset.name, from: prev.name, to: broker.name });
      if ((await tx.position.count({ where: { brokerId: prev.id } })) === 0 && (await tx.account.count({ where: { institutionId: prev.id } })) === 0 && (await tx.creditCard.count({ where: { issuerId: prev.id } })) === 0) {
        await tx.institution.delete({ where: { id: prev.id } });
      }
    }

    // Ativo: por código quando há; renda fixa sem código, pelo nome na mesma corretora.
    let asset = spec.asset.ticker
      ? await tx.asset.findFirst({ where: { userId, market: spec.asset.market, ticker: { equals: spec.asset.ticker, mode: "insensitive" } } })
      : await tx.asset.findFirst({ where: { userId, market: spec.asset.market, ticker: null, name: { equals: spec.asset.name, mode: "insensitive" }, positions: { some: { brokerId: broker.id } } } });
    asset ??= await tx.asset.create({
      data: {
        userId,
        market: spec.asset.market,
        category: spec.asset.category as AssetCategoryValue,
        ticker: spec.asset.ticker,
        name: spec.asset.name,
        currency: spec.asset.currency,
        country: spec.asset.market === "BR" ? "BR" : "US",
        trackByValue: spec.asset.trackByValue ?? false,
      },
    });
    if (spec.asset.trackByValue !== undefined && asset.trackByValue !== spec.asset.trackByValue) {
      asset = await tx.asset.update({ where: { id: asset.id }, data: { trackByValue: spec.asset.trackByValue } });
    }
    const position = await tx.position.upsert({ where: { assetId_brokerId: { assetId: asset.id, brokerId: broker.id } }, create: { userId, assetId: asset.id, brokerId: broker.id }, update: {} });
    const label = asset.ticker ?? asset.name;

    // Operações manuais na mesma posição
    const existing = await tx.investmentOperation.findMany({ where: { positionId: position.id } });
    const manual = existing.filter((o) => !o.externalId);
    if (manual.length) {
      report.manualConflicts.push({ position: `${label} · ${broker.name}`, operations: manual.length, replaced: replaceManual });
      if (!replaceManual) continue;
      await tx.investmentOperation.deleteMany({ where: { id: { in: manual.map((o) => o.id) } } });
      const txIds = manual.map((o) => o.cashTransactionId).filter((x): x is string => !!x);
      if (txIds.length) await tx.transaction.updateMany({ where: { id: { in: txIds } }, data: { deletedAt: new Date() } });
    }

    const imported = new Set(existing.map((o) => o.externalId).filter(Boolean));
    const seq = new Map<string, number>();
    for (const op of spec.operations) {
      const n = (seq.get(op.date) ?? 0) + 1;
      seq.set(op.date, n);
      const externalId = `${file.keyPrefix}:${spec.key}:${op.date}:${n}`;
      if (imported.has(externalId)) {
        report.alreadyImported++;
        const prev = existing.find((o) => o.externalId === externalId);
        if (prev && !prev.fxRate && asset.currency !== "BRL") {
          const fx = op.fxRate ? { rate: D(op.fxRate), source: "Informado" } : await fxFor(asset.currency, op.date);
          if (fx) await tx.investmentOperation.update({ where: { id: prev.id }, data: { fxRate: dec(fx.rate, 10), fxSource: fx.source } });
          else report.fxMissing.push(`${label} ${op.date}`);
        }
        continue;
      }
      let fxRate: Decimal | null = op.fxRate ? D(op.fxRate) : null;
      let fxSource: string | null = op.fxRate ? "Informado" : null;
      if (!fxRate && asset.currency !== "BRL") {
        const fx = await fxFor(asset.currency, op.date);
        if (fx) {
          fxRate = fx.rate;
          fxSource = fx.source;
        } else {
          report.fxMissing.push(`${label} ${op.date}`);
        }
      }
      await tx.investmentOperation.create({
        data: {
          fxRate: fxRate ? dec(fxRate, 10) : null,
          fxSource,
          userId,
          positionId: position.id,
          type: op.type,
          date: dateOnly(op.date),
          quantity: op.quantity ? dec(D(op.quantity), 10) : null,
          unitPrice: op.unitPrice ? dec(D(op.unitPrice), 10) : null,
          amount: op.amount ? dec(D(op.amount)) : null,
          fees: dec(D(op.fees ?? "0")),
          taxes: dec(D(op.taxes ?? "0")),
          notes: op.notes ?? "Importado do histórico da corretora.",
          source: "IMPORT",
          externalId,
        },
      });
      report.created++;
    }

    // Valida a posição completa
    const ops = await tx.investmentOperation.findMany({ where: { positionId: position.id } });
    let state;
    try {
      state = computePosition(
        ops.map((o) => ({
          type: o.type,
          date: toIsoDate(o.date),
          quantity: o.quantity?.toString() ?? null,
          unitPrice: o.unitPrice?.toString() ?? null,
          amount: o.amount?.toString() ?? null,
          fees: o.fees.toString(),
          taxes: o.taxes.toString(),
          factor: o.factor?.toString() ?? null,
          fxRate: o.fxRate?.toString() ?? null,
        })),
        asset.currency === "BRL",
      );
    } catch (e) {
      if (e instanceof PositionError) throw new Error(`${label}: ${e.message}`);
      throw e;
    }

    // Cotação do app
    let value: Decimal | null = null;
    if (spec.quote && state.quantity.gt(0)) {
      const unit = spec.quote.price ? D(spec.quote.price) : D(spec.quote.totalValue!).div(state.quantity);
      const asOf = new Date(spec.quote.asOf);
      const same = await tx.priceQuote.findFirst({ where: { assetId: asset.id, asOf, source: spec.quote.source } });
      if (!same) await tx.priceQuote.create({ data: { assetId: asset.id, price: dec(unit, 10), currency: asset.currency, asOf, kind: "MANUAL", source: spec.quote.source } });
      value = unit.times(state.quantity);
    }

    const exp = spec.expected;
    const ok = (!exp?.quantity || D(exp.quantity).equals(state.quantity)) && (!exp?.invested || D(exp.invested).minus(state.cost).abs().lte(0.05));
    report.positions.push({
      label,
      broker: broker.name,
      currency: asset.currency,
      byValue: asset.trackByValue || !cat.unitBased,
      quantity: state.quantity.toString(),
      avgPrice: state.avgPrice ? state.avgPrice.toFixed(2) : null,
      invested: state.cost.toFixed(2),
      value: value ? value.toFixed(2) : null,
      ok,
      expected: exp ? [exp.quantity && `qtd ${exp.quantity}`, exp.invested && `custo ${exp.invested}`].filter(Boolean).join(", ") : undefined,
    });
  }
  return report;
}
