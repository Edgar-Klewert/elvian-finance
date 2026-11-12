import type { Metadata } from "next";
import Link from "next/link";
import { Scale } from "lucide-react";
import { db } from "@/lib/db";
import { formatDate, todayIso } from "@/lib/dates";
import { Decimal, formatPercent } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { listDebts } from "@/modules/debts/service";
import { DEBT_TYPE_LABEL } from "@/modules/debts/domain/debt";
import { NewDebtButton } from "@/modules/debts/ui/debt-forms";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Dívidas" };

export default async function DebtsPage({ searchParams }: { searchParams: Promise<{ arquivadas?: string }> }) {
  const { user } = await requireSession();
  const showArchived = (await searchParams).arquivadas === "1";
  const debts = await listDebts(db, user.id, { includeArchived: showArchived });
  const today = todayIso();
  const active = debts.filter((d) => !d.archived);
  const total = active.reduce((a, d) => a.plus(d.balance), new Decimal(0));
  const upcoming = active.filter((d) => d.nextDue).sort((a, b) => a.nextDue!.localeCompare(b.nextDue!));

  if (!debts.length && !showArchived) {
    return (
      <>
        <PageHeader title="Dívidas" description="Empréstimos, financiamentos, parcelamentos e outras obrigações." />
        <EmptyState icon={Scale} title="Nenhuma dívida cadastrada">
          <p>Cadastre com o saldo devedor atual. Em cada pagamento, os juros entram como despesa e a amortização reduz a dívida.</p>
          <div className="mt-4">
            <NewDebtButton today={today} label="Cadastrar dívida" />
          </div>
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Dívidas" description="Saldo devedor calculado a partir dos pagamentos e ajustes." actions={<NewDebtButton today={today} />} />
      <section className="mb-8 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div>
          <p className="text-sm text-muted">Total de dívidas</p>
          <Money value={total} className="font-[family-name:var(--font-figure)] text-5xl font-medium tracking-tight" />
        </div>
        <div className="rounded-lg border border-border bg-surface">
          <h2 className="border-b border-border px-5 py-3 text-sm font-semibold">Próximos vencimentos</h2>
          {upcoming.length ? (
            <ul className="divide-y divide-border">
              {upcoming.slice(0, 5).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <span>
                    <span className="mr-3 text-muted tabular">{formatDate(d.nextDue!)}</span>
                    {d.name}
                  </span>
                  {d.installmentAmount ? <Money value={d.installmentAmount} /> : <span className="text-muted">—</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-3 text-sm text-muted">Informe o dia de vencimento nas dívidas para ver aqui.</p>
          )}
        </div>
      </section>

      <ul className="grid gap-4 lg:grid-cols-2">
        {debts.map((d) => (
          <li key={d.id}>
            <Link href={`/dividas/${d.id}`} className="block rounded-lg border border-border bg-surface p-5 transition-colors hover:border-brass/60">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    {d.name}
                    {d.archived ? <span className="ml-2 text-xs font-normal text-muted">arquivada</span> : null}
                    {d.paidOff ? <span className="ml-2 rounded-sm bg-positive/10 px-1.5 py-0.5 text-xs font-medium text-positive">Quitada</span> : null}
                  </p>
                  <p className="text-sm text-muted">
                    {DEBT_TYPE_LABEL[d.type]} · {d.creditor}
                    {d.monthlyRate ? ` · ${d.monthlyRate.toFixed(2).replace(".", ",")}% a.m.` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted">Saldo devedor</p>
                  <Money value={d.balance} className="text-xl font-medium" />
                </div>
              </div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <span className="block h-full rounded-full bg-positive" style={{ width: d.progress ? `${d.progress.times(100).toFixed(1)}%` : 0 }} />
              </div>
              <p className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-muted">
                <span>
                  {d.totalInstallments ? `${d.paidInstallments} de ${d.totalInstallments} parcelas pagas` : `${d.paidInstallments} parcela(s) paga(s)`}
                  {d.progress ? ` · ${formatPercent(d.progress, 0)} quitado` : ""}
                </span>
                {d.nextDue ? <span>Próximo vencimento {formatDate(d.nextDue)}</span> : null}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      <Link href={showArchived ? "/dividas" : "/dividas?arquivadas=1"} className="mt-6 inline-block text-sm text-muted underline-offset-4 hover:underline">
        {showArchived ? "Ocultar arquivadas" : "Mostrar arquivadas"}
      </Link>
    </>
  );
}
