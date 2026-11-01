import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Receipt } from "lucide-react";
import { db } from "@/lib/db";
import { addMonths, currentMonth, formatMonthLong, formatMonthShort, isMonth, monthRange } from "@/lib/dates";
import { formatMoney, type Decimal } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { incomeExpenseSummary } from "@/modules/transactions/service";
import { listAccountsWithBalances } from "@/modules/accounts/service";
import { IncomeExpenseChart } from "@/components/charts/income-expense-chart";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Receitas e despesas" };

export default async function IncomeExpensePage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { user } = await requireSession();
  const raw = (await searchParams).mes;
  const month = raw && isMonth(raw) ? raw : currentMonth();
  const [summary, accounts] = await Promise.all([incomeExpenseSummary(db, user.id, { month, months: 6 }), listAccountsWithBalances(db, user.id)]);
  const { current, series } = summary;
  const hasAny = series.some((s) => !s.income.isZero() || !s.expense.isZero());
  const range = monthRange(month);
  const otherCurrencies = [...new Set(accounts.map((a) => a.currency).filter((c) => c !== "BRL"))];

  const chartData = series.map((s) => ({
    month: s.month,
    income: s.income.toNumber(), // apenas geometria do gráfico
    expense: s.expense.toNumber(),
    incomeLabel: formatMoney(s.income),
    expenseLabel: formatMoney(s.expense),
    resultLabel: formatMoney(s.result),
  }));
  const maxCat = summary.expenseByCategory[0]?.total;

  return (
    <>
      <PageHeader
        title="Receitas e despesas"
        description="Transferências entre contas e ajustes de saldo não entram nesta conta."
        actions={
          <nav aria-label="Mês" className="flex items-center gap-1">
            <Link href={`?mes=${addMonths(month, -1)}`} className="grid size-9 place-items-center rounded-md border border-border hover:bg-surface-2" aria-label="Mês anterior">
              <ChevronLeft className="size-4" />
            </Link>
            <span className="min-w-44 text-center font-medium">{formatMonthLong(month)}</span>
            <Link href={`?mes=${addMonths(month, 1)}`} className="grid size-9 place-items-center rounded-md border border-border hover:bg-surface-2" aria-label="Próximo mês">
              <ChevronRight className="size-4" />
            </Link>
          </nav>
        }
      />

      {!hasAny ? (
        <EmptyState icon={Receipt} title="Nenhuma receita ou despesa neste período" action={{ href: "/movimentacoes", label: "Registrar movimentação" }}>
          <p>Os totais e o gráfico aparecem assim que houver entradas ou saídas nos últimos seis meses até {formatMonthLong(month)}.</p>
        </EmptyState>
      ) : (
        <div className="grid gap-8">
          <section aria-label="Resumo do mês" className="grid gap-4 sm:grid-cols-3">
            <Stat label="Receitas" value={current.income.toFixed(2)} href={`/movimentacoes?kind=INCOME&from=${range.from}&to=${range.to}`} />
            <Stat label="Despesas" value={current.expense.toFixed(2)} href={`/movimentacoes?kind=EXPENSE&from=${range.from}&to=${range.to}`} />
            <Stat label="Resultado" value={current.result.toFixed(2)} signed />
          </section>

          <section className="rounded-lg border border-border bg-surface p-5">
            <h2 className="mb-4 font-semibold">Últimos 6 meses</h2>
            <IncomeExpenseChart data={chartData} />
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted">Ver como tabela</summary>
              <table className="mt-3 w-full text-sm">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="py-1 font-medium">Mês</th>
                    <th className="py-1 text-right font-medium">Receitas</th>
                    <th className="py-1 text-right font-medium">Despesas</th>
                    <th className="py-1 text-right font-medium">Resultado</th>
                  </tr>
                </thead>
                <tbody data-sensitive>
                  {series.map((s) => (
                    <tr key={s.month} className="border-t border-border">
                      <td className="py-1.5">{formatMonthShort(s.month)}</td>
                      <td className="py-1.5 text-right">{formatMoney(s.income)}</td>
                      <td className="py-1.5 text-right">{formatMoney(s.expense)}</td>
                      <td className="py-1.5 text-right">{formatMoney(s.result)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <CategoryList title="Despesas por categoria" items={summary.expenseByCategory} total={current.expense.toFixed(2)} max={maxCat?.toFixed(2)} tone="expense" range={range} />
            <CategoryList title="Receitas por categoria" items={summary.incomeByCategory} total={current.income.toFixed(2)} max={summary.incomeByCategory[0]?.total.toFixed(2)} tone="income" range={range} />
          </div>

          {otherCurrencies.length ? (
            <p className="text-sm text-muted">Valores em reais. Contas em {otherCurrencies.join(", ")} não entram nestes totais até haver conversão cambial (Etapa 3).</p>
          ) : null}
        </div>
      )}
    </>
  );
}

function Stat({ label, value, href, signed }: { label: string; value: string; href?: string; signed?: boolean }) {
  const body = (
    <>
      <p className="text-sm text-muted">{label}</p>
      <Money value={value} signed={signed} tone={signed ? "auto" : "none"} className="font-[family-name:var(--font-figure)] text-3xl font-medium tracking-tight" />
    </>
  );
  return href ? (
    <Link href={href} className="rounded-lg border border-border bg-surface p-5 transition-colors hover:border-brass/60">
      {body}
    </Link>
  ) : (
    <div className="rounded-lg border border-border bg-surface p-5">{body}</div>
  );
}

function CategoryList({
  title,
  items,
  total,
  max,
  tone,
  range,
}: {
  title: string;
  items: { categoryId: string | null; name: string; total: Decimal }[];
  total: string;
  max?: string;
  tone: "income" | "expense";
  range: { from: string; to: string };
}) {
  return (
    <section className="rounded-lg border border-border bg-surface">
      <h2 className="border-b border-border px-5 py-4 font-semibold">{title}</h2>
      {items.length ? (
        <ul className="grid gap-3 p-5">
          {items.map((c) => {
            const width = max && Number(max) > 0 ? c.total.div(max).times(100).toFixed(1) : "0";
            const share = Number(total) > 0 ? c.total.div(total).times(100).toFixed(0) : "0";
            const href = c.categoryId
              ? `/movimentacoes?categoryId=${c.categoryId}&from=${range.from}&to=${range.to}`
              : `/movimentacoes?kind=${tone === "income" ? "INCOME" : "EXPENSE"}&from=${range.from}&to=${range.to}`;
            return (
              <li key={c.categoryId ?? "none"}>
                <Link href={href} className="group grid gap-1">
                  <span className="flex justify-between gap-3 text-sm">
                    <span className="group-hover:underline">{c.name}</span>
                    <span className="text-muted tabular">
                      <Money value={c.total.toFixed(2)} /> · {share}%
                    </span>
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                    <span className={`block h-full rounded-full ${tone === "income" ? "bg-chart-income" : "bg-chart-expense"}`} style={{ width: `${width}%` }} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-muted">Nada neste mês.</p>
      )}
    </section>
  );
}
