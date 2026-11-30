import type { Metadata } from "next";
import { LineChart as LineIcon } from "lucide-react";
import { db } from "@/lib/db";
import { formatDate, formatMonthShort } from "@/lib/dates";
import { Decimal, formatMoney } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { compareWithBenchmarks, type BenchmarkLine, type MarketComparison } from "@/modules/benchmarks/service";
import { BenchmarkChart } from "@/components/charts/benchmark-chart";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Comparar com índices" };
export const dynamic = "force-dynamic";

const SERIES = [
  { key: "CDI", label: "CDI", color: "var(--series-1)" },
  { key: "IPCA", label: "IPCA", color: "var(--series-2)" },
  { key: "IBOV", label: "Ibovespa", color: "var(--series-3)" },
  { key: "SP500", label: "S&P 500 (SPY, em dólar)", color: "var(--series-4)" },
];

export default async function BenchmarksPage() {
  const { user } = await requireSession();
  const r = await compareWithBenchmarks(db, user.id);
  const hasAny = r.national.start || r.international.start;

  const chartData = r.chart.map((p) => ({
    date: p.date,
    CDI: p.CDI ? p.CDI.toDecimalPlaces(4).toNumber() : null,
    IPCA: p.IPCA ? p.IPCA.toDecimalPlaces(4).toNumber() : null,
    IBOV: p.IBOV ? p.IBOV.toDecimalPlaces(4).toNumber() : null,
    SP500: p.SP500 ? p.SP500.toDecimalPlaces(4).toNumber() : null,
  }));
  const shownSeries = SERIES.filter((s) => chartData.some((d) => typeof d[s.key as keyof (typeof chartData)[number]] === "number"));
  // Tabela do gráfico: último dia de cada mês
  const monthly = chartData.filter((d, i) => i === chartData.length - 1 || chartData[i + 1]!.date.slice(0, 7) !== d.date.slice(0, 7));

  return (
    <>
      <PageHeader
        title="Comparar com índices"
        description="Cada aporte e cada retirada da sua carteira é aplicado no índice na mesma data e corrigido até hoje. Assim dá para ver se o seu dinheiro rendeu mais do que renderia no CDI, na inflação ou na bolsa."
      />
      {!hasAny ? (
        <EmptyState icon={LineIcon} title="Sem investimentos para comparar" action={{ href: "/investimentos", label: "Ir para Investimentos" }}>
          <p>Registre as compras dos seus investimentos para comparar com CDI, IPCA, Ibovespa e S&P 500.</p>
        </EmptyState>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
          {r.national.start ? <MarketPanel title="Carteira no Brasil" c={r.national} /> : null}
          {r.national.positions.length ? <PositionsPanel c={r.national} /> : null}
          {r.international.start ? <MarketPanel title="Carteira no exterior (em dólar)" c={r.international} /> : null}

          <Panel>
            <PanelHeader title={`Índices acumulados desde ${formatDate(r.chartFrom)}`} description="Desde o seu primeiro aporte. O S&P 500 é medido pelo ETF SPY, em dólar e sem dividendos." />
            <div className="p-5">
              {shownSeries.length && chartData.length > 1 ? (
                <>
                  <BenchmarkChart data={chartData} series={shownSeries} />
                  <details className="mt-4">
                    <summary className="cursor-pointer text-sm text-muted">Ver como tabela</summary>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-[480px] text-sm">
                        <thead className="text-left text-muted">
                          <tr>
                            <th className="py-1 font-medium">Data</th>
                            {shownSeries.map((s) => (
                              <th key={s.key} className="py-1 text-right font-medium">
                                {s.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {monthly.map((d) => (
                            <tr key={d.date} className="border-t border-border">
                              <td className="py-1.5">{formatDate(d.date)}</td>
                              {shownSeries.map((s) => {
                                const v = d[s.key as keyof typeof d];
                                return (
                                  <td key={s.key} className="py-1.5 text-right tabular">
                                    {typeof v === "number" ? `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%` : "—"}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </>
              ) : (
                <p className="text-sm text-muted">Ainda sem dados dos índices para o período. Veja as fontes abaixo.</p>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Fontes dos índices" />
            <ul className="grid gap-3 p-5 text-sm">
              {r.statuses.map((s) => (
                <li key={s.code} className="grid gap-0.5">
                  <p className="font-medium">{s.label}</p>
                  <p className="text-muted">
                    {s.notes} {s.first && s.last ? (s.code === "IPCA" ? `Dados de ${formatMonthShort(s.first.slice(0, 7))} a ${formatMonthShort(s.last.slice(0, 7))}.` : `Dados de ${formatDate(s.first)} a ${formatDate(s.last)}.`) : "Nenhum dado guardado ainda."}
                    {s.problem ? ` Última busca falhou: ${s.problem}.` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  );
}

function Diff({ line, currency }: { line: BenchmarkLine; currency: string }) {
  if (!line.difference || !line.value) return <span className="text-muted">sem dados do período</span>;
  if (line.difference.abs().lt("0.005")) return <span className="text-muted">empate</span>;
  const pct = line.value.gt(0) ? line.difference.div(line.value).times(100) : null;
  return (
    <span className="whitespace-nowrap">
      <Money value={line.difference} currency={currency} signed tone="auto" />
      {pct ? <span className="tabular text-muted"> ({pct.gt(0) ? "+" : ""}{pct.toDecimalPlaces(1).toNumber().toLocaleString("pt-BR", { minimumFractionDigits: 1 })}%)</span> : null}
    </span>
  );
}

function MarketPanel({ title, c }: { title: string; c: MarketComparison }) {
  return (
    <Panel>
      <PanelHeader title={title} description={`Desde ${formatDate(c.start!)}.${c.positionsAtCost ? ` ${c.positionsAtCost} posição(ões) sem cotação entraram pelo custo.` : ""}`} />
      <div className="grid gap-6 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-sm text-muted">Sua carteira hoje</p>
            <Money value={c.value} currency={c.currency} className="font-[family-name:var(--font-figure)] text-3xl font-medium tracking-tight" />
          </div>
          <div>
            <p className="text-sm text-muted">Aplicado (aportes − vendas e proventos recebidos)</p>
            <Money value={c.invested} currency={c.currency} className="font-[family-name:var(--font-figure)] text-3xl font-medium tracking-tight text-muted" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">Se o mesmo dinheiro tivesse ido para</th>
                <th className="py-1 text-right font-medium">Valeria hoje</th>
                <th className="py-1 text-right font-medium">Sua carteira ficou</th>
              </tr>
            </thead>
            <tbody data-sensitive>
              {c.lines.map((l) => (
                <tr key={l.code} className="border-t border-border">
                  <td className="py-2">{l.label}</td>
                  <td className="py-2 text-right tabular">{l.value ? formatMoney(l.value, c.currency) : "—"}</td>
                  <td className="py-2 text-right">
                    <Diff line={l} currency={c.currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Panel>
  );
}

function PositionsPanel({ c }: { c: MarketComparison }) {
  const codes = c.positions[0]?.lines.map((l) => ({ code: l.code, label: l.label })) ?? [];
  const sorted = [...c.positions].sort((a, b) => b.value.comparedTo(a.value));
  return (
    <Panel>
      <PanelHeader title="Cada investimento no Brasil contra os índices" description="Diferença entre o valor de hoje e o que o mesmo dinheiro valeria no índice. Positivo: o investimento ganhou do índice." />
      <div className="overflow-x-auto p-5">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 font-medium">Investimento</th>
              <th className="py-1 text-right font-medium">Aplicado</th>
              <th className="py-1 text-right font-medium">Hoje</th>
              {codes.map((x) => (
                <th key={x.code} className="py-1 text-right font-medium">
                  vs {x.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody data-sensitive>
            {sorted.map((p) => (
              <tr key={p.id + p.broker} className="border-t border-border">
                <td className="py-2">
                  {p.label}
                  <span className="block text-xs text-muted">
                    {p.broker} · desde {formatDate(p.start)}
                  </span>
                </td>
                <td className="py-2 text-right tabular">{formatMoney(Decimal.max(p.invested, 0))}</td>
                <td className="py-2 text-right tabular">{formatMoney(p.value)}</td>
                {p.lines.map((l) => (
                  <td key={l.code} className="py-2 text-right">
                    <Diff line={l} currency="BRL" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
