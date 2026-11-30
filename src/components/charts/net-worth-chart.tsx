"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMonthShort } from "@/lib/dates";

export interface NetWorthPoint {
  month: string;
  net: number; // só para desenhar; os textos exibidos vêm dos rótulos formatados
  netLabel: string;
  assetsLabel: string;
  liabilitiesLabel: string;
  estimate: boolean;
}

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

/** Patrimônio líquido no fim de cada mês. Uma série (o título nomeia); meses estimados com marcador vazado. */
export function NetWorthChart({ data }: { data: NetWorthPoint[] }) {
  const hasNegative = data.some((d) => d.net < 0);
  return (
    <div className="h-64" data-sensitive role="img" aria-label="Patrimônio líquido no fim de cada mês; os valores estão na tabela.">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="month" tickFormatter={formatMonthShort} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} minTickGap={16} />
          <YAxis tickFormatter={(v: number) => compact.format(v)} tickLine={false} axisLine={false} width={48} tick={{ fill: "var(--muted)", fontSize: 12 }} />
          {hasNegative ? <ReferenceLine y={0} stroke="var(--muted)" strokeDasharray="3 3" /> : null}
          <Tooltip
            cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as NetWorthPoint | undefined;
              if (!active || !p) return null;
              return (
                <div className="grid gap-0.5 rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-lg tabular">
                  <p className="font-medium">{formatMonthShort(p.month)}</p>
                  <p>Patrimônio: {p.netLabel}</p>
                  <p className="text-muted">Tem: {p.assetsLabel}</p>
                  <p className="text-muted">Deve: {p.liabilitiesLabel}</p>
                  {p.estimate ? <p className="mt-1 text-xs text-muted">Estimado: investimentos pelo valor aplicado</p> : null}
                </div>
              );
            }}
          />
          <Line
            type="linear"
            dataKey="net"
            stroke="var(--chart-income)"
            strokeWidth={2}
            isAnimationActive={false}
            dot={(props: { cx?: number; cy?: number; index?: number; payload?: NetWorthPoint }) => {
              const { cx, cy, payload, index } = props;
              if (cx === undefined || cy === undefined) return <g key={index} />;
              return (
                <circle
                  key={index}
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  strokeWidth={2}
                  stroke="var(--chart-income)"
                  fill={payload?.estimate ? "var(--surface)" : "var(--chart-income)"}
                />
              );
            }}
            activeDot={{ r: 6, stroke: "var(--surface)", strokeWidth: 2, fill: "var(--chart-income)" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
