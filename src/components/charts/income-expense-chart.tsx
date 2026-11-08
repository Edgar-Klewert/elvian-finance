"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMonthShort } from "@/lib/dates";

export interface MonthPoint {
  month: string;
  income: number; // somente para desenhar; os valores exibidos vêm das strings formatadas
  expense: number;
  incomeLabel: string;
  expenseLabel: string;
  resultLabel: string;
}

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

/**
 * Receitas × despesas por mês. Barras agrupadas, um eixo, legenda sempre visível,
 * tooltip com valores exatos. Cores validadas para daltonismo nos dois temas.
 */
export function IncomeExpenseChart({ data }: { data: MonthPoint[] }) {
  return (
    <figure className="grid gap-3">
      <figcaption className="flex flex-wrap gap-5 text-sm">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-[3px] bg-chart-income" aria-hidden /> Receitas
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-[3px] bg-chart-expense" aria-hidden /> Despesas
        </span>
      </figcaption>
      <div className="h-64" data-sensitive role="img" aria-label="Gráfico de receitas e despesas por mês; os valores estão na tabela abaixo.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="month" tickFormatter={formatMonthShort} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} />
            <YAxis tickFormatter={(v: number) => compact.format(v)} tickLine={false} axisLine={false} width={44} tick={{ fill: "var(--muted)", fontSize: 12 }} />
            <Tooltip cursor={{ fill: "var(--surface-2)", opacity: 0.6 }} content={<ChartTooltip />} />
            <Bar dataKey="income" name="Receitas" fill="var(--chart-income)" isAnimationActive={false} radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Bar dataKey="expense" name="Despesas" fill="var(--chart-expense)" isAnimationActive={false} radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: MonthPoint }[] }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-lg tabular">
      <p className="mb-1 font-medium capitalize">{formatMonthShort(p.month)}</p>
      <p className="flex justify-between gap-6">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px] bg-chart-income" /> Receitas
        </span>
        {p.incomeLabel}
      </p>
      <p className="flex justify-between gap-6">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px] bg-chart-expense" /> Despesas
        </span>
        {p.expenseLabel}
      </p>
      <p className="mt-1 flex justify-between gap-6 border-t border-border pt-1 font-medium">
        <span>Resultado</span>
        {p.resultLabel}
      </p>
    </div>
  );
}
