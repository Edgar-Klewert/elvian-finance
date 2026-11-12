"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const fmtDate = (iso: string) => iso.split("-").reverse().join("/");

/** Evolução de um saldo ao longo do tempo (uma série, sem legenda: o título nomeia). */
export function BalanceLineChart({ data, label }: { data: { date: string; value: number; valueLabel: string }[]; label: string }) {
  return (
    <div className="h-56" data-sensitive role="img" aria-label={`${label} ao longo do tempo; os valores estão na tabela.`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="date" tickFormatter={fmtDate} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} minTickGap={24} />
          <YAxis tickFormatter={(v: number) => compact.format(v)} tickLine={false} axisLine={false} width={44} tick={{ fill: "var(--muted)", fontSize: 12 }} />
          <Tooltip
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as { date: string; valueLabel: string } | undefined;
              if (!active || !p) return null;
              return (
                <div className="rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-lg tabular">
                  <p className="font-medium">{fmtDate(p.date)}</p>
                  <p>
                    {label}: {p.valueLabel}
                  </p>
                </div>
              );
            }}
          />
          <Line type="stepAfter" dataKey="value" stroke="var(--chart-expense)" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "var(--surface)" }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
