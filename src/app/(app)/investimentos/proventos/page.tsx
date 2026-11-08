import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { db } from "@/lib/db";
import { formatDate, formatMonthShort } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { incomeReport } from "@/modules/investments/service";
import { OPERATION_LABEL } from "@/modules/investments/domain/catalog";
import { MonthlyBarChart } from "@/components/charts/single-bar-chart";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Proventos" };

export default async function DividendsPage() {
  const { user } = await requireSession();
  const rep = await incomeReport(db, user.id, 12);
  const hasAny = rep.recent.length > 0 || rep.upcoming.length > 0;

  if (!hasAny) {
    return (
      <>
        <PageHeader title="Proventos" description="Dividendos, JCP e rendimentos recebidos e a receber." />
        <EmptyState icon={CalendarClock} title="Nenhum provento registrado" action={{ href: "/investimentos/nacional", label: "Ir para a carteira" }}>
          <p>Registre proventos na página de cada ativo (operação “Dividendo”, “JCP” ou “Juros e rendimentos”). Com data futura, eles entram na agenda de proventos a receber.</p>
        </EmptyState>
      </>
    );
  }

  const chart = rep.monthly.map((m) => ({ month: m.month, value: m.total.toNumber(), valueLabel: formatMoney(m.total) }));
  const last12 = rep.monthly.reduce((a, m) => a.plus(m.total), rep.monthly[0]!.total.minus(rep.monthly[0]!.total));

  return (
    <>
      <PageHeader title="Proventos" description="Valores líquidos de IR retido, em reais (ativos no exterior convertidos pelo câmbio da data)." />
      <div className="grid gap-8">
        <section className="grid gap-4 sm:grid-cols-3">
          <Stat label="Últimos 12 meses">
            <Money value={last12} className="font-[family-name:var(--font-figure)] text-3xl font-medium" />
          </Stat>
          {rep.yearly.slice(0, 2).map((y) => (
            <Stat key={y.year} label={`Em ${y.year}`}>
              <Money value={y.total} className="font-[family-name:var(--font-figure)] text-3xl font-medium" />
            </Stat>
          ))}
        </section>

        <section className="rounded-lg border border-border bg-surface p-5">
          <h2 className="mb-4 font-semibold">Proventos por mês</h2>
          <MonthlyBarChart data={chart} label="Proventos" />
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted">Ver como tabela</summary>
            <table className="mt-3 w-full text-sm">
              <tbody data-sensitive>
                {rep.monthly.map((m) => (
                  <tr key={m.month} className="border-t border-border">
                    <td className="py-1.5">{formatMonthShort(m.month)}</td>
                    <td className="py-1.5 text-right">{formatMoney(m.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          {rep.missingFx ? <p className="mt-3 text-sm text-[#c98436]">{rep.missingFx} provento(s) do exterior sem câmbio registrado não entraram nos totais em reais.</p> : null}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <List title="A receber (agenda)" empty="Nenhum provento anunciado. Registre um provento com data futura para acompanhar aqui." rows={rep.upcoming} />
          <List title="Recebidos recentemente" empty="Nada recebido ainda." rows={rep.recent} />
        </div>
        {rep.yearly.length ? (
          <section className="rounded-lg border border-border bg-surface">
            <h2 className="border-b border-border px-5 py-4 font-semibold">Por ano</h2>
            <ul className="divide-y divide-border">
              {rep.yearly.map((y) => (
                <li key={y.year} className="flex justify-between px-5 py-3">
                  <span>{y.year}</span>
                  <Money value={y.total} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <p className="text-sm text-muted">{label}</p>
      {children}
    </div>
  );
}

function List({ title, empty, rows }: { title: string; empty: string; rows: Awaited<ReturnType<typeof incomeReport>>["recent"] }) {
  return (
    <section className="rounded-lg border border-border bg-surface">
      <h2 className="border-b border-border px-5 py-4 font-semibold">{title}</h2>
      {rows.length ? (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/investimentos/ativo/${r.positionId}`} className="flex items-center gap-4 px-5 py-3 text-sm hover:bg-surface-2/60">
                <span className="w-20 shrink-0 text-muted tabular">{formatDate(r.date)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{r.ticker}</span>
                  <span className="block text-xs text-muted">
                    {OPERATION_LABEL[r.type]} · {r.broker}
                  </span>
                </span>
                <span className="text-right">
                  <Money value={r.net} currency={r.currency} />
                  {r.currency !== "BRL" && r.netBRL ? (
                    <span className="block text-xs text-muted">
                      <Money value={r.netBRL} />
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
