import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, Download } from "lucide-react";
import { db } from "@/lib/db";
import { addMonths, currentMonth, formatMonthLong, formatMonthShort, monthRange, toIsoDate } from "@/lib/dates";
import { Decimal, formatMoney } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { categoryByMonth, incomeExpenseSummary } from "@/modules/transactions/service";
import { resolvePeriod } from "@/modules/reports/domain/period";
import { IncomeExpenseChart } from "@/components/charts/income-expense-chart";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/money/money";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Relatórios" };

const TOP_CATEGORIES = 8;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { user } = await requireSession();
  const thisMonth = currentMonth();
  const period = resolvePeriod((await searchParams).periodo, thisMonth);
  const lastMonth = addMonths(period.firstMonth, period.months - 1);

  const [summary, expenses, firstTx, firstPurchase] = await Promise.all([
    incomeExpenseSummary(db, user.id, { month: lastMonth, months: period.months }),
    categoryByMonth(db, user.id, { firstMonth: period.firstMonth, months: period.months, kind: "EXPENSE" }),
    db.transaction.aggregate({ where: { userId: user.id, deletedAt: null }, _min: { date: true } }),
    db.cardPurchase.aggregate({ where: { userId: user.id, deletedAt: null }, _min: { date: true } }),
  ]);
  const firstDates = [firstTx._min.date, firstPurchase._min.date].filter((d): d is Date => !!d).map(toIsoDate).sort();
  const firstYear = firstDates[0] ? Number(firstDates[0].slice(0, 4)) : Number(thisMonth.slice(0, 4));
  const years = Array.from({ length: Number(thisMonth.slice(0, 4)) - firstYear + 1 }, (_, i) => String(firstYear + i)).reverse();

  const { series } = summary;
  const income = series.reduce((a, s) => a.plus(s.income), new Decimal(0));
  const expense = series.reduce((a, s) => a.plus(s.expense), new Decimal(0));
  const result = income.minus(expense);
  const activeMonths = series.filter((s) => !s.income.isZero() || !s.expense.isZero()).length;
  const rate = (inc: Decimal, res: Decimal) => (inc.gt(0) ? res.div(inc) : null);
  const hasAny = activeMonths > 0;

  const top = expenses.categories.slice(0, TOP_CATEGORIES);
  const rest = expenses.categories.slice(TOP_CATEGORIES);
  const restRow = rest.length
    ? {
        categoryId: "__rest",
        name: `Outras (${rest.length})`,
        byMonth: Object.fromEntries(expenses.months.map((m) => [m, rest.reduce((a, c) => a.plus(c.byMonth[m] ?? 0), new Decimal(0))])),
        total: rest.reduce((a, c) => a.plus(c.total), new Decimal(0)),
      }
    : null;
  const matrix = [...top, ...(restRow ? [restRow] : [])];

  const range = { from: monthRange(period.firstMonth).from, to: monthRange(lastMonth).to };
  const periodQuery = period.id === "12m" ? "" : `?periodo=${period.id}`;

  return (
    <>
      <PageHeader
        title="Relatórios"
        description="Receitas, despesas e para onde foi o dinheiro, mês a mês. Transferências, aportes e pagamentos de fatura não entram."
        actions={
          <nav aria-label="Período" className="flex flex-wrap rounded-md border border-border p-0.5 text-sm">
            {[{ id: "12m", label: "12 meses" }, ...years.map((y) => ({ id: y, label: y }))].map((p) => (
              <Link
                key={p.id}
                href={p.id === "12m" ? "?" : `?periodo=${p.id}`}
                aria-current={p.id === period.id ? "page" : undefined}
                className={cn("rounded px-3 py-1.5", p.id === period.id ? "bg-surface-2 font-medium" : "text-muted hover:text-foreground")}
              >
                {p.label}
              </Link>
            ))}
          </nav>
        }
      />

      {!hasAny ? (
        <EmptyState icon={BarChart3} title="Nada para mostrar neste período" action={{ href: "/movimentacoes", label: "Registrar movimentação" }}>
          <p>O relatório usa as receitas e despesas das contas e as compras no cartão de {formatMonthLong(period.firstMonth)} a {formatMonthLong(lastMonth)}.</p>
        </EmptyState>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
          <section aria-label="Resumo do período" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Receitas" value={income} />
            <Stat label="Despesas" value={expense} sub={activeMonths ? <>média de <Money value={expense.div(activeMonths)} /> por mês</> : null} />
            <Stat label="Resultado" value={result} signed />
            <div className="rounded-lg border border-border bg-surface p-5">
              <p className="text-sm text-muted">Guardou da receita</p>
              <p className="font-[family-name:var(--font-figure)] text-3xl font-medium tracking-tight tabular" data-sensitive>
                {formatRate(rate(income, result))}
              </p>
            </div>
          </section>

          <Panel>
            <PanelHeader title={`Receitas e despesas · ${period.label}`} />
            <div className="p-5">
              <IncomeExpenseChart
                data={series.map((s) => ({
                  month: s.month,
                  income: s.income.toNumber(),
                  expense: s.expense.toNumber(),
                  incomeLabel: formatMoney(s.income),
                  expenseLabel: formatMoney(s.expense),
                  resultLabel: formatMoney(s.result),
                }))}
              />
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="text-left text-muted">
                    <tr>
                      <th className="py-1 font-medium">Mês</th>
                      <th className="py-1 text-right font-medium">Receitas</th>
                      <th className="py-1 text-right font-medium">Despesas</th>
                      <th className="py-1 text-right font-medium">Resultado</th>
                      <th className="py-1 text-right font-medium">Guardou</th>
                    </tr>
                  </thead>
                  <tbody data-sensitive>
                    {series.map((s) => (
                      <tr key={s.month} className="border-t border-border">
                        <td className="py-1.5">
                          <Link href={`/receitas-despesas?mes=${s.month}`} className="hover:underline">
                            {formatMonthLong(s.month)}
                          </Link>
                        </td>
                        <td className="py-1.5 text-right tabular">{formatMoney(s.income)}</td>
                        <td className="py-1.5 text-right tabular">{formatMoney(s.expense)}</td>
                        <td className="py-1.5 text-right">
                          <Money value={s.result} signed tone="auto" />
                        </td>
                        <td className="py-1.5 text-right tabular text-muted">{formatRate(rate(s.income, s.result))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot data-sensitive className="font-medium">
                    <tr className="border-t-2 border-border">
                      <td className="py-2">Total</td>
                      <td className="py-2 text-right tabular">{formatMoney(income)}</td>
                      <td className="py-2 text-right tabular">{formatMoney(expense)}</td>
                      <td className="py-2 text-right">
                        <Money value={result} signed tone="auto" />
                      </td>
                      <td className="py-2 text-right tabular">{formatRate(rate(income, result))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Despesas por categoria, mês a mês" description="Inclui compras no cartão na data da compra e juros de dívidas." />
            {matrix.length ? (
              <div className="overflow-x-auto p-5">
                <table className="w-full text-sm" style={{ minWidth: `${280 + expenses.months.length * 92}px` }}>
                  <thead className="text-left text-muted">
                    <tr>
                      <th className="sticky left-0 bg-surface py-1 pr-3 font-medium">Categoria</th>
                      {expenses.months.map((m) => (
                        <th key={m} className="py-1 text-right font-medium">
                          {formatMonthShort(m)}
                        </th>
                      ))}
                      <th className="py-1 pl-3 text-right font-medium">Total</th>
                      <th className="py-1 pl-3 text-right font-medium">Média</th>
                    </tr>
                  </thead>
                  <tbody data-sensitive>
                    {matrix.map((c) => {
                      const max = Decimal.max(...expenses.months.map((m) => c.byMonth[m] ?? new Decimal(0)), new Decimal(0));
                      return (
                        <tr key={c.categoryId ?? c.name} className="border-t border-border">
                          <td className="sticky left-0 bg-surface py-1.5 pr-3">
                            {c.categoryId && !c.categoryId.startsWith("__") ? (
                              <Link href={`/movimentacoes?categoryId=${c.categoryId}&from=${range.from}&to=${range.to}`} className="hover:underline">
                                {c.name}
                              </Link>
                            ) : (
                              c.name
                            )}
                          </td>
                          {expenses.months.map((m) => {
                            const v = c.byMonth[m];
                            const peak = v && max.gt(0) && v.equals(max) && expenses.months.length > 1;
                            return (
                              <td key={m} className={cn("py-1.5 text-right tabular", !v && "text-muted/60", peak && "font-medium text-brass")}>
                                {v ? formatMoney(v) : "—"}
                              </td>
                            );
                          })}
                          <td className="py-1.5 pl-3 text-right tabular font-medium">{formatMoney(c.total)}</td>
                          <td className="py-1.5 pl-3 text-right tabular text-muted">{formatMoney(c.total.div(period.months))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-3 text-xs text-muted">Em destaque, o mês de maior gasto de cada categoria.</p>
              </div>
            ) : (
              <p className="p-5 text-sm text-muted">Nenhuma despesa no período.</p>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Exportar" description="Os arquivos têm seus dados financeiros: guarde em local seguro e não envie por canais abertos." />
            <div className="flex flex-wrap gap-2 p-5">
              <Button asChild variant="outline">
                <a href={`/api/v1/export/report${periodQuery}`} download>
                  <Download />
                  Relatório do período (CSV)
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={`/api/v1/export/transactions?from=${range.from}&to=${range.to}`} download>
                  <Download />
                  Movimentações do período (CSV)
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href="/api/v1/export/backup" download>
                  <Download />
                  Backup completo (JSON)
                </a>
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}

function formatRate(v: Decimal | null) {
  if (!v) return "—";
  return `${v.times(100).toDecimalPlaces(1).toNumber().toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function Stat({ label, value, signed, sub }: { label: string; value: Decimal; signed?: boolean; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <p className="text-sm text-muted">{label}</p>
      <Money value={value} signed={signed} tone={signed ? "auto" : "none"} className="font-[family-name:var(--font-figure)] text-3xl font-medium tracking-tight" />
      {sub ? <p className="mt-1 text-sm text-muted">{sub}</p> : null}
    </div>
  );
}
