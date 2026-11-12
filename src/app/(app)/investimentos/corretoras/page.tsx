import type { Metadata } from "next";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { db } from "@/lib/db";
import { Decimal } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { getPortfolio, listBrokers } from "@/modules/investments/service";
import { AddBrokerForm } from "@/modules/investments/ui/add-broker-form";
import { BrokerName } from "@/modules/investments/ui/rename-broker";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { InstitutionBadge, Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Corretoras" };

export default async function BrokersPage() {
  const { user } = await requireSession();
  const [brokers, portfolio] = await Promise.all([listBrokers(db, user.id), getPortfolio(db, user.id)]);
  const stats = new Map<string, { value: Decimal; positions: number; atCost: number; unrealized: Decimal; income: Decimal }>();
  for (const r of [...portfolio.rows, ...portfolio.closedRows]) {
    const s = stats.get(r.broker.id) ?? { value: new Decimal(0), positions: 0, atCost: 0, unrealized: new Decimal(0), income: new Decimal(0) };
    if (r.state.quantity.gt(0)) {
      s.value = s.value.plus(r.valueBRL);
      s.positions++;
      if (r.valuedAtCost) s.atCost++;
      else s.unrealized = s.unrealized.plus(r.valuation.unrealizedBRL ?? 0);
    }
    s.income = s.income.plus(r.state.incomeNetBRL);
    stats.set(r.broker.id, s);
  }
  const total = portfolio.totals.valueBRL;

  return (
    <>
      <PageHeader title="Corretoras" description="Onde cada posição está custodiada. O mesmo ativo em duas corretoras aparece como duas posições." />
      <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        {brokers.length ? (
          <ul className="divide-y divide-border self-start rounded-lg border border-border bg-surface">
            {brokers.map((b) => {
              const s = stats.get(b.id);
              const pct = s && total.gt(0) ? s.value.div(total).times(100).toFixed(1).replace(".", ",") : null;
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <InstitutionBadge name={b.name} color={b.color} />
                  <div className="min-w-0 flex-1">
                    <BrokerName id={b.id} name={b.name} />
                    <p className="text-sm text-muted">
                      {s?.positions ? `${s.positions} posição(ões) aberta(s)` : "Sem posições abertas"}
                      {s?.atCost ? ` · ${s.atCost} pelo custo` : ""}
                      {s && s.income.gt(0) ? (
                        <>
                          {" · proventos "}
                          <Money value={s.income} />
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money value={s?.value ?? "0"} className="text-lg font-medium" />
                    {pct ? <span className="block text-sm text-muted tabular">{pct}% da carteira</span> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={Building2} title="Nenhuma corretora cadastrada">
            <p>Cadastre ao lado, ou diretamente ao registrar a primeira operação em Investimentos.</p>
          </EmptyState>
        )}
        <section className="self-start rounded-lg border border-border bg-surface p-5">
          <h2 className="mb-1 font-semibold">Adicionar corretora</h2>
          <p className="mb-4 text-sm text-muted">Escolha uma sugestão ou digite qualquer nome. Bancos ficam em Contas: se a corretora é do mesmo grupo de um banco, cadastre-a pelo nome da corretora (ex.: Nu Invest, Inter Invest).</p>
          <AddBrokerForm />
          <p className="mt-4 text-sm text-muted">
            Ver carteira:{" "}
            <Link href="/investimentos/nacional" className="underline">
              nacional
            </Link>{" "}
            ·{" "}
            <Link href="/investimentos/internacional" className="underline">
              internacional
            </Link>
          </p>
        </section>
      </div>
    </>
  );
}
