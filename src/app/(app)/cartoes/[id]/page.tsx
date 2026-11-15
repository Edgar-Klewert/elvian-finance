import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { formatDate, isMonth, toIsoDate, todayIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { requireSession } from "@/modules/auth";
import { cardLimitUsage, getInvoiceDetail, listInvoices } from "@/modules/cards/service";
import { invoiceDueMonth, invoiceLabel, invoiceMonthFor } from "@/modules/cards/domain/cycle";
import { loadCardFormData } from "@/modules/cards/page-data";
import { CardAdminActions, DeleteRowButton, NewPurchaseButton, PayInvoiceButton } from "@/modules/cards/ui/card-forms";
import { InvoiceStatusPill } from "@/modules/cards/ui/invoice-status";
import { BRAND_LABEL } from "@/modules/cards/schemas";
import { InstitutionBadge, Money } from "@/components/money/money";
import { Panel, PanelHeader } from "@/components/ui/panel";

export const metadata: Metadata = { title: "Cartão" };

const monthLabel = (m: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`)).replace(".", "");

export default async function CardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fatura?: string }> }) {
  const { user } = await requireSession();
  const { id } = await params;
  const card = await db.creditCard.findFirst({ where: { id, userId: user.id }, include: { issuer: true, _count: { select: { purchases: true, payments: true } } } });
  if (!card) notFound();
  const today = todayIso();
  const [invoices, usage, form] = await Promise.all([listInvoices(db, user.id, id, today), cardLimitUsage(db, user.id, id), loadCardFormData(user.id)]);
  const currentMonth = invoiceMonthFor(today, card.closingDay);
  const sp = (await searchParams).fatura;
  // Sem escolha explícita: abre a fatura mais antiga que precisa de atenção (vencida ou fechada em aberto), senão a atual.
  const attention = invoices.find((i) => (i.status === "OVERDUE" || i.status === "CLOSED") && i.remaining.gt(0));
  const selectedMonth = sp && isMonth(sp) && invoices.some((i) => i.month === sp) ? sp : (attention?.month ?? currentMonth);
  const inv = invoices.find((i) => i.month === selectedMonth)!;
  let detail;
  try {
    detail = await getInvoiceDetail(db, user.id, id, selectedMonth);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }

  return (
    <>
      <Link href="/cartoes" className="mb-3 inline-block text-sm text-muted hover:underline">
        Cartões
      </Link>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <InstitutionBadge name={card.issuer.name} color={card.issuer.color} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{card.name}</h1>
            <p className="text-muted">
              {card.issuer.name} · {BRAND_LABEL[card.brand]}
              {card.last4 ? ` · •••• ${card.last4}` : ""} · fecha dia {card.closingDay}, vence dia {card.dueDay}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <CardAdminActions
            banks={form.banks}
            card={{
              id: card.id,
              issuerId: card.issuerId,
              newIssuerName: "",
              name: card.name,
              brand: card.brand,
              last4: card.last4 ?? "",
              limit: card.limit.toFixed(2).replace(".", ","),
              closingDay: String(card.closingDay),
              dueDay: String(card.dueDay),
              archived: !!card.archivedAt,
              hasData: card._count.purchases + card._count.payments > 0,
            }}
          />
          {!card.archivedAt ? <NewPurchaseButton cards={[{ id: card.id, name: card.name, closingDay: card.closingDay, dueDay: card.dueDay }]} categories={form.categories} today={today} defaultCardId={card.id} /> : null}
        </div>
      </div>

      <section className="mb-8 flex flex-wrap gap-x-12 gap-y-3 text-sm">
        <div>
          <p className="text-muted">Limite disponível</p>
          <Money value={usage.available} className="text-xl font-medium" />
        </div>
        <div>
          <p className="text-muted">Limite usado</p>
          <Money value={usage.used} className="text-xl font-medium" />
        </div>
        <div>
          <p className="text-muted">Limite total</p>
          <Money value={usage.limit} className="text-xl font-medium" />
        </div>
      </section>

      <nav aria-label="Faturas" className="mb-6 flex gap-1 overflow-x-auto pb-1">
        {invoices.map((i) => (
          <Link
            key={i.month}
            href={`?fatura=${i.month}`}
            aria-current={i.month === selectedMonth ? "page" : undefined}
            className={cn("flex min-w-24 shrink-0 flex-col items-start rounded-md border border-transparent px-3 py-2 text-sm hover:bg-surface-2", i.month === selectedMonth && "border-border bg-surface")}
          >
            <span className="font-medium">
              {monthLabel(invoiceDueMonth(i.month, card.closingDay, card.dueDay))}
              {i.month === currentMonth ? <span className="ml-1 text-xs text-muted">atual</span> : null}
            </span>
            <span className="text-xs tabular" data-sensitive>
              <Money value={i.amountDue} />
            </span>
            <InvoiceStatusPill status={i.status} className="mt-1" />
          </Link>
        ))}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1.7fr_1fr]">
        <Panel>
          <PanelHeader
            title={`Fatura de ${invoiceLabel(selectedMonth, card.closingDay, card.dueDay)}`}
            description={`Fecha em ${formatDate(inv.closing)} · vence em ${formatDate(inv.due)}`}
            action={inv.remaining.gt(0) ? <PayInvoiceButton cardId={card.id} invoiceMonth={selectedMonth} invoiceName={invoiceLabel(selectedMonth, card.closingDay, card.dueDay)} remaining={inv.remaining.toFixed(2).replace(".", ",")} accounts={form.payAccounts} today={today} /> : null}
          />
          {detail.items.length ? (
            <ul className="divide-y divide-border">
              {detail.items.map((it) => {
                const cat = it.purchase.category;
                return (
                  <li key={it.id} className="flex items-center gap-4 px-5 py-3 text-sm">
                    <span className="w-20 shrink-0 text-muted tabular">{formatDate(toIsoDate(it.purchase.date))}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{it.purchase.description}</span>
                      <span className="block truncate text-xs text-muted">
                        {it.purchase.installments > 1 ? `Parcela ${it.number}/${it.purchase.installments} · ` : ""}
                        {cat ? (cat.parent ? `${cat.parent.name} › ${cat.name}` : cat.name) : "Sem categoria"}
                      </span>
                    </span>
                    <Money value={it.amount.toString()} className="font-medium" />
                    <DeleteRowButton kind="purchase" id={it.purchaseId} label={it.purchase.description} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-muted">Nenhuma compra nesta fatura.</p>
          )}
        </Panel>

        <div className="grid content-start gap-6">
          <Panel>
            <PanelHeader title="Resumo" />
            <dl className="grid gap-2 p-5 text-sm">
              {inv.advanced.gt(0) ? (
                <>
                  <Row label="Compras">
                    <Money value={inv.total} />
                  </Row>
                  <Row label="Pagamentos antecipados">
                    <Money value={inv.advanced.negated()} />
                  </Row>
                </>
              ) : null}
              <Row label="Valor da fatura">
                <Money value={inv.amountDue} />
              </Row>
              <Row label={inv.advanced.gt(0) ? "Pago após o fechamento" : "Pago"}>
                <Money value={inv.paid.minus(inv.advanced)} />
              </Row>
              <Row label="Em aberto">
                <Money value={inv.remaining} className="font-semibold" />
              </Row>
              <Row label="Situação">
                <InvoiceStatusPill status={inv.status} />
              </Row>
            </dl>
            {inv.status === "OPEN" ? <p className="px-5 pb-5 text-sm text-muted">A fatura ainda está aberta e pode receber novas compras até o fechamento. Você pode antecipar o pagamento.</p> : null}
          </Panel>
          <Panel>
            <PanelHeader title="Pagamentos" />
            {detail.payments.length ? (
              <ul className="divide-y divide-border">
                {detail.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <span className="w-20 text-muted tabular">{formatDate(toIsoDate(p.date))}</span>
                    <span className="min-w-0 flex-1 truncate text-muted" title={p.note ?? undefined}>{p.account?.name ?? p.note ?? "Sem conta"}</span>
                    <Money value={p.amount.toString()} />
                    <DeleteRowButton kind="payment" id={p.id} label={`Pagamento de ${formatDate(toIsoDate(p.date))}`} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-muted">Nenhum pagamento registrado.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
