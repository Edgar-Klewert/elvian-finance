"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMonthShort } from "@/lib/dates";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

/** Uma série por mês (ex.: proventos). Sem legenda: o título da seção nomeia a série. */
export function MonthlyBarChart({ data, label }: { data: { month: string; value: number; valueLabel: string }[]; label: string }) {
  return (
    <div className="h-56" data-sensitive role="img" aria-label={`${label} por mês; os valores estão na tabela.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="month" tickFormatter={formatMonthShort} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} interval="preserveStartEnd" />
          <YAxis tickFormatter={(v: number) => compact.format(v)} tickLine={false} axisLine={false} width={44} tick={{ fill: "var(--muted)", fontSize: 12 }} />
          <Tooltip
            cursor={{ fill: "var(--surface-2)", opacity: 0.6 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as { month: string; valueLabel: string } | undefined;
              if (!active || !p) return null;
              return (
                <div className="rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-lg tabular">
                  <p className="font-medium">{formatMonthShort(p.month)}</p>
                  <p>
                    {label}: {p.valueLabel}
                  </p>
                </div>
              );
            }}
          />
          <Bar dataKey="value" name={label} fill="var(--chart-income)" isAnimationActive={false} radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
