import type { Db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { dateOnly, toIsoDate, todayIso } from "@/lib/dates";
import { D, Decimal } from "@/lib/money";
import { logger } from "@/lib/logger";
import { BENCHMARK_PROVIDERS } from "@/integrations/registry";
import type { BenchmarkCode } from "@/integrations/contracts/benchmarks";
import type { ProviderCredentials } from "@/integrations/contracts/credentials";
import { getCredentials } from "@/modules/integrations/credentials";
import { addDaysIso } from "@/integrations/dates";
import { getPortfolio } from "@/modules/investments/service";
import { dailyRateFactor, monthlyRateFactor, operationFlows, priceFactor, simulate, type FactorFn, type Flow, type Point } from "./domain/benchmark";

export interface SeriesStatus {
  code: BenchmarkCode;
  label: string;
  notes: string;
  configured: boolean;
  first: string | null;
  last: string | null;
  /** Motivo da última falha ao buscar, se houver. */
  problem: string | null;
}

const REASON: Record<string, string> = {
  NOT_CONFIGURED: "chave de API não configurada",
  UNAVAILABLE: "serviço indisponível agora",
  RATE_LIMITED: "limite de consultas do provedor atingido",
  NOT_FOUND: "série não encontrada",
};

/** Última tentativa por série: evita chamar o provedor a cada página (e repetir falhas). */
const attempts = new Map<BenchmarkCode, { at: number; problem: string | null }>();
const RETRY_MS = 6 * 3600 * 1000;
const inFlight = new Map<BenchmarkCode, Promise<void>>();

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

/** Garante a série do índice de `from` até hoje no banco, buscando só o que falta. */
export async function ensureSeries(db: Db, code: BenchmarkCode, from: string, creds: ProviderCredentials, today = todayIso()): Promise<void> {
  const running = inFlight.get(code);
  if (running) return running;
  const job = (async () => {
    const provider = BENCHMARK_PROVIDERS[code];
    const agg = await db.benchmarkPoint.aggregate({ where: { code }, _min: { date: true }, _max: { date: true } });
    const first = agg._min.date ? toIsoDate(agg._min.date) : null;
    const last = agg._max.date ? toIsoDate(agg._max.date) : null;
    const want = provider.kind === "MONTHLY_RATE" ? monthStart(addDaysIso(monthStart(from), -1)) : from;
    const needEarlier = !first || (provider.kind === "MONTHLY_RATE" ? first > want : first > addDaysIso(want, 5));
    const staleAfter = provider.kind === "MONTHLY_RATE" ? 35 : 1;
    const stale = !last || last < addDaysIso(today, -staleAfter);
    if (!needEarlier && !stale) return;
    const prev = attempts.get(code);
    if (prev && Date.now() - prev.at < RETRY_MS) return;
    if (!provider.configured(creds)) {
      // Sem chave não há chamada de rede: tenta de novo na próxima página (a chave pode ter acabado de ser cadastrada).
      attempts.set(code, { at: 0, problem: REASON.NOT_CONFIGURED! });
      return;
    }
    // O BCB aceita no máximo 10 anos por consulta.
    const tenYears = addDaysIso(today, -3650);
    const fetchFrom = needEarlier ? (want < tenYears ? tenYears : want) : addDaysIso(last!, 1);
    const r = await provider.fetch(fetchFrom, today, creds);
    if (!r.ok) {
      attempts.set(code, { at: Date.now(), problem: REASON[r.reason] ?? r.reason });
      logger.warn({ code, reason: r.reason }, "benchmark fetch failed");
      return;
    }
    if (r.points.length) {
      await db.benchmarkPoint.createMany({
        data: r.points.map((p) => ({ code, date: dateOnly(p.date), value: new Prisma.Decimal(p.value.toFixed(10)), source: r.source })),
        skipDuplicates: true,
      });
    }
    attempts.set(code, { at: Date.now(), problem: null });
  })().finally(() => inFlight.delete(code));
  inFlight.set(code, job);
  return job;
}

/** Esquece as falhas recentes (ex.: depois de cadastrar uma chave nova). */
export function resetBenchmarkAttempts() {
  attempts.clear();
}

export async function loadSeries(db: Db, code: BenchmarkCode, from: string): Promise<Point[]> {
  const rows = await db.benchmarkPoint.findMany({ where: { code, date: { gte: dateOnly(addDaysIso(from, -40)) } }, orderBy: { date: "asc" }, select: { date: true, value: true } });
  return rows.map((r) => ({ date: toIsoDate(r.date), value: D(r.value) }));
}

export function factorFor(code: BenchmarkCode, points: Point[]): FactorFn {
  const kind = BENCHMARK_PROVIDERS[code].kind;
  return kind === "DAILY_RATE" ? dailyRateFactor(points) : kind === "MONTHLY_RATE" ? monthlyRateFactor(points) : priceFactor(points);
}

async function status(db: Db, code: BenchmarkCode, creds: ProviderCredentials): Promise<SeriesStatus> {
  const p = BENCHMARK_PROVIDERS[code];
  const agg = await db.benchmarkPoint.aggregate({ where: { code }, _min: { date: true }, _max: { date: true } });
  return {
    code,
    label: p.label,
    notes: p.notes,
    configured: p.configured(creds),
    first: agg._min.date ? toIsoDate(agg._min.date) : null,
    last: agg._max.date ? toIsoDate(agg._max.date) : null,
    problem: attempts.get(code)?.problem ?? null,
  };
}

export interface BenchmarkLine {
  code: BenchmarkCode | "CASH";
  label: string;
  /** Valor hoje se o mesmo dinheiro tivesse ido para o índice nas mesmas datas. */
  value: Decimal | null;
  /** Carteira − índice (positivo: a carteira ganhou do índice). */
  difference: Decimal | null;
}

export interface MarketComparison {
  currency: string;
  start: string | null;
  invested: Decimal; // soma dos fluxos (aportes − retiradas)
  value: Decimal; // valor atual da carteira
  positionsAtCost: number;
  lines: BenchmarkLine[];
  positions: { id: string; label: string; broker: string; start: string; value: Decimal; invested: Decimal; lines: BenchmarkLine[] }[];
}

type OpRow = Awaited<ReturnType<typeof loadOps>>[number];
function loadOps(db: Db, userId: string, market: "BR" | "INTL") {
  return db.investmentOperation.findMany({
    where: { userId, position: { asset: { market } } },
    select: { positionId: true, type: true, date: true, quantity: true, unitPrice: true, amount: true, fees: true, taxes: true, position: { select: { asset: { select: { currency: true } } } } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
}

const toFlows = (ops: OpRow[]): Flow[] =>
  operationFlows(
    ops.map((o) => ({ type: o.type, date: toIsoDate(o.date), quantity: o.quantity?.toString() ?? null, unitPrice: o.unitPrice?.toString() ?? null, amount: o.amount?.toString() ?? null, fees: o.fees.toString(), taxes: o.taxes.toString() })),
  );

/**
 * Carteira × índices. Nacional em reais (CDI, IPCA, Ibovespa); exterior na moeda dos ativos (S&P 500 e "dinheiro parado").
 * Busca as séries que faltam (no máximo a cada 6 horas por índice).
 */
export async function compareWithBenchmarks(db: Db, userId: string, today = todayIso()) {
  const [opsBR, opsINTL, br, intl] = await Promise.all([loadOps(db, userId, "BR"), loadOps(db, userId, "INTL"), getPortfolio(db, userId, { market: "BR" }), getPortfolio(db, userId, { market: "INTL" })]);
  const startBR = opsBR.find((o) => toIsoDate(o.date) <= today);
  const intlUSD = opsINTL.filter((o) => o.position.asset.currency === "USD");
  const startINTL = intlUSD.find((o) => toIsoDate(o.date) <= today);
  const startBRIso = startBR ? toIsoDate(startBR.date) : null;
  const startINTLIso = startINTL ? toIsoDate(startINTL.date) : null;
  // Desde o primeiro aporte (ou 12 meses, sem carteira).
  const chartFrom = [startBRIso, startINTLIso].filter((d): d is string => !!d).sort()[0] ?? addDaysIso(today, -365);

  const brCodes: BenchmarkCode[] = ["CDI", "IPCA", "IBOV"];
  const ALL: BenchmarkCode[] = ["CDI", "IPCA", "IBOV", "SP500"];
  const creds = await getCredentials(db, userId);
  await Promise.all(ALL.map((c) => ensureSeries(db, c, chartFrom, creds, today)));
  const series = Object.fromEntries(await Promise.all(ALL.map(async (c) => [c, await loadSeries(db, c, chartFrom)] as const))) as Record<BenchmarkCode, Point[]>;
  const factors = Object.fromEntries((Object.keys(series) as BenchmarkCode[]).map((c) => [c, factorFor(c, series[c])])) as Record<BenchmarkCode, FactorFn>;

  const linesFor = (flows: Flow[], value: Decimal, codes: BenchmarkCode[], cash: boolean): BenchmarkLine[] => {
    const lines: BenchmarkLine[] = codes.map((c) => {
      const v = simulate(flows, factors[c], today);
      return { code: c, label: BENCHMARK_PROVIDERS[c].label, value: v, difference: v ? value.minus(v) : null };
    });
    if (cash) {
      const v = simulate(flows, () => new Decimal(1), today)!;
      lines.push({ code: "CASH", label: "Dólar parado (sem investir)", value: v, difference: value.minus(v) });
    }
    return lines;
  };

  const sumFlows = (flows: Flow[]) => flows.filter((f) => f.date <= today).reduce((a, f) => a.plus(f.amount), new Decimal(0));

  // Nacional
  const flowsBR = toFlows(opsBR);
  const byPos = new Map<string, OpRow[]>();
  for (const o of opsBR) byPos.set(o.positionId, [...(byPos.get(o.positionId) ?? []), o]);
  const national: MarketComparison = {
    currency: "BRL",
    start: startBRIso,
    invested: sumFlows(flowsBR),
    value: br.totals.valueBRL,
    positionsAtCost: br.totals.positionsAtCost,
    lines: startBRIso ? linesFor(flowsBR, br.totals.valueBRL, brCodes, false) : [],
    positions: br.rows.map((r) => {
      const ops = byPos.get(r.positionId) ?? [];
      const flows = toFlows(ops);
      return {
        id: r.asset.id,
        label: r.asset.ticker ?? r.asset.name,
        broker: r.broker.name,
        start: ops[0] ? toIsoDate(ops[0].date) : today,
        value: r.valueBRL,
        invested: sumFlows(flows),
        lines: linesFor(flows, r.valueBRL, ["CDI", "IPCA", "IBOV"], false),
      };
    }),
  };

  // Exterior (em dólar)
  const flowsINTL = toFlows(intlUSD);
  const usdValue = intl.byCurrency.find((c) => c.currency === "USD")?.value ?? new Decimal(0);
  const international: MarketComparison = {
    currency: "USD",
    start: startINTLIso,
    invested: sumFlows(flowsINTL),
    value: usdValue,
    positionsAtCost: intl.totals.positionsAtCost,
    lines: startINTLIso ? linesFor(flowsINTL, usdValue, ["SP500"], true) : [],
    positions: [],
  };

  // Gráfico: acumulado de cada índice desde o início (dias com CDI ou pregão).
  const dates = [...new Set([...series.CDI, ...series.IBOV, ...series.SP500].map((p) => p.date).filter((d) => d >= chartFrom && d <= today))].sort();
  const chart = dates.map((d) => {
    const pct = (c: BenchmarkCode) => {
      const k = factors[c](chartFrom, d);
      return k ? k.minus(1).times(100) : null;
    };
    return { date: d, CDI: pct("CDI"), IPCA: pct("IPCA"), IBOV: pct("IBOV"), SP500: pct("SP500") };
  });

  const statuses = await Promise.all(ALL.map((c) => status(db, c, creds)));
  return { national, international, chart, chartFrom, statuses };
}
