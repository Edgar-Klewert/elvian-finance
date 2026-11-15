import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CreditCard } from "lucide-react";
import { db } from "@/lib/db";
import { formatDate, todayIso } from "@/lib/dates";
import { requireSession } from "@/modules/auth";
import { listCards } from "@/modules/cards/service";
import { loadCardFormData } from "@/modules/cards/page-data";
import { NewCardButton, NewPurchaseButton } from "@/modules/cards/ui/card-forms";
import { InvoiceStatusPill } from "@/modules/cards/ui/invoice-status";
import { BRAND_LABEL } from "@/modules/cards/schemas";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { InstitutionBadge, Money } from "@/components/money/money";
import { Decimal } from "@/lib/money";

export const metadata: Metadata = { title: "Cartões" };

export default async function CardsPage({ searchParams }: { searchParams: Promise<{ arquivados?: string }> }) {
  const { user } = await requireSession();
  const showArchived = (await searchParams).arquivados === "1";
  const [list, form] = await Promise.all([listCards(db, user.id, { includeArchived: showArchived }), loadCardFormData(user.id)]);
  const today = todayIso();
  const active = list.filter((c) => !c.card.archivedAt);
  const cardOptions = active.map((c) => ({ id: c.card.id, name: c.card.name, closingDay: c.card.closingDay, dueDay: c.card.dueDay }));
  const totalToPay = active.reduce((a, c) => a.plus(c.toPay), new Decimal(0));
  const totalUsed = active.reduce((a, c) => a.plus(c.usage.used), new Decimal(0));

  if (!list.length && !showArchived) {
    return (
      <>
        <PageHeader title="Cartões" description="Faturas, parcelamentos e limite utilizado." />
        <EmptyState icon={CreditCard} title="Nenhum cartão cadastrado">
          <p>Cadastre o cartão com os dias de fechamento e vencimento. Cada compra entra como despesa uma única vez, na data da compra; pagar a fatura não duplica o gasto.</p>
          <div className="mt-4">
            <NewCardButton banks={form.banks} label="Cadastrar primeiro cartão" />
          </div>
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Cartões"
        description="Compras entram como despesa na data em que são feitas. Pagar a fatura só tira o dinheiro da conta."
        actions={
          <div className="flex flex-wrap gap-2">
            <NewCardButton banks={form.banks} variant="outline" />
            <NewPurchaseButton cards={cardOptions} categories={form.categories} today={today} />
          </div>
        }
      />
      <section className="mb-8 flex flex-wrap gap-x-14 gap-y-4">
        <div>
          <p className="text-sm text-muted">Faturas a pagar (até a atual)</p>
          <Money value={totalToPay} className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight" />
        </div>
        <div>
          <p className="text-sm text-muted">Limite usado (inclui parcelas futuras)</p>
          <Money value={totalUsed} className="text-2xl font-medium" />
        </div>
      </section>

      <ul className="grid gap-4 lg:grid-cols-2">
        {list.map(({ card, usage, current, pending }) => {
          const pct = usage.limit.gt(0) ? Decimal.min(usage.used.div(usage.limit), 1) : null;
          const overdue = pending.filter((p) => p.status === "OVERDUE");
          return (
            <li key={card.id}>
              <Link href={`/cartoes/${card.id}`} className="block rounded-lg border border-border bg-surface p-5 transition-colors hover:border-brass/60">
                <div className="flex items-start gap-3">
                  <InstitutionBadge name={card.issuer.name} color={card.issuer.color} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {card.name}
                      {card.archivedAt ? <span className="ml-2 text-xs font-normal text-muted">arquivado</span> : null}
                    </p>
                    <p className="text-sm text-muted">
                      {BRAND_LABEL[card.brand]}
                      {card.last4 ? ` · •••• ${card.last4}` : ""} · fecha dia {card.closingDay}, vence dia {card.dueDay}
                    </p>
                  </div>
                </div>
                <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm text-muted">
                      Fatura atual <InvoiceStatusPill status={current.status} className="ml-1" />
                    </p>
                    <Money value={current.amountDue} className="text-2xl font-medium" />
                    <p className="text-xs text-muted">Vence em {formatDate(current.due)}</p>
                  </div>
                  <div className="text-right text-sm">
                    <p className="text-muted">Disponível</p>
                    <Money value={usage.available} className="font-medium" /> <span className="text-muted">de</span> <Money value={usage.limit} />
                  </div>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={pct ? `Limite usado: ${pct.times(100).toFixed(0)}%` : "Sem limite"}>
                  <span className={`block h-full rounded-full ${pct && pct.gt(0.9) ? "bg-negative" : "bg-brass"}`} style={{ width: pct ? `${pct.times(100).toFixed(1)}%` : 0 }} />
                </div>
                {overdue.length ? (
                  <p className="mt-3 flex items-center gap-1.5 text-sm text-negative">
                    <AlertTriangle className="size-4" aria-hidden /> {overdue.length} fatura(s) vencida(s) com saldo em aberto
                  </p>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
      <Link href={showArchived ? "/cartoes" : "/cartoes?arquivados=1"} className="mt-6 inline-block text-sm text-muted underline-offset-4 hover:underline">
        {showArchived ? "Ocultar arquivados" : "Mostrar arquivados"}
      </Link>
    </>
  );
}
