"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface BenchmarkSeries {
  key: string;
  label: string;
  color: string; // var(--series-n)
}

const fmtDate = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

/** Acumulado de cada índice desde a data inicial. Um eixo (%), legenda sempre visível, tooltip com todos os valores. */
export function BenchmarkChart({ data, series }: { data: Record<string, number | string | null>[]; series: BenchmarkSeries[] }) {
  const last = data[data.length - 1] ?? {};
  return (
    <figure className="grid gap-3">
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-2">
            <span className="h-0.5 w-4 rounded" style={{ background: s.color }} aria-hidden />
            {s.label}
            {typeof last[s.key] === "number" ? <span className="tabular text-muted">{pct(last[s.key] as number)}</span> : null}
          </span>
        ))}
      </figcaption>
      <div className="h-64" role="img" aria-label="Acumulado dos índices no período; os valores estão na tabela.">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="date" tickFormatter={fmtDate} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} minTickGap={28} />
            <YAxis tickFormatter={(v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} tickLine={false} axisLine={false} width={48} tick={{ fill: "var(--muted)", fontSize: 12 }} />
            <ReferenceLine y={0} stroke="var(--muted)" strokeDasharray="3 3" />
            <Tooltip
              cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                return (
                  <div className="grid gap-0.5 rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-lg tabular">
                    <p className="font-medium">{String(label).split("-").reverse().join("/")}</p>
                    {series.map((s) => {
                      const v = (payload[0]!.payload as Record<string, unknown>)[s.key];
                      return typeof v === "number" ? (
                        <p key={s.key} className="flex items-center gap-2">
                          <span className="h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden />
                          {s.label}: {pct(v)}
                        </p>
                      ) : null;
                    })}
                  </div>
                );
              }}
            />
            {series.map((s) => (
              <Line key={s.key} type="linear" dataKey={s.key} stroke={s.color} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
