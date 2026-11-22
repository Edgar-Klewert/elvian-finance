import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { formatDate, toIsoDate, todayIso } from "@/lib/dates";
import { D, formatPercent } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireSession } from "@/modules/auth";
import { getPositionDetail } from "@/modules/investments/service";
import { ASSET_CATEGORIES, isValuedByTotal, OPERATION_LABEL, type OperationTypeValue } from "@/modules/investments/domain/catalog";
import { loadOperationFormData } from "@/modules/investments/page-data";
import { NewOperationButton } from "@/modules/investments/ui/operation-form";
import { DeleteOperationButton, ManualPriceButton, NotesPanel, RefreshQuotesButton } from "@/modules/investments/ui/position-actions";
import { NoQuote, QuoteBadge } from "@/modules/investments/ui/quote-badge";
import { Money, InstitutionBadge } from "@/components/money/money";
import { Panel, PanelHeader } from "@/components/ui/panel";

export const metadata: Metadata = { title: "Ativo" };

export default async function PositionPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSession();
  const { id } = await params;
  let detail;
  try {
    detail = await getPositionDetail(db, user.id, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  const { position: p, row, otherPositions } = detail;
  const market = p.asset.market;
  const form = await loadOperationFormData(user.id, market);
  const ccy = p.asset.currency;
  const isBRL = ccy === "BRL";
  const byTotal = isValuedByTotal(row.asset.category, row.asset.trackByValue);
  const today = todayIso();
  const s = row.state;
  const v = row.valuation;

  return (
    <>
      <Link href={market === "BR" ? "/investimentos/nacional" : "/investimentos/internacional"} className="mb-3 inline-block text-sm text-muted hover:underline">
        {market === "BR" ? "Investimentos nacionais" : "Investimentos internacionais"}
      </Link>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <InstitutionBadge name={p.broker.name} color={p.broker.color} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{p.asset.ticker ?? p.asset.name}</h1>
            <p className="text-muted">
              {p.asset.ticker ? `${p.asset.name} · ` : ""}
              {ASSET_CATEGORIES[row.asset.category].label} · custódia {p.broker.name} · {ccy}
              {p.asset.exchange ? ` · ${p.asset.exchange}` : ""}
            </p>
            {otherPositions.length ? (
              <p className="mt-1 text-sm text-muted">
                Também em:{" "}
                {otherPositions.map((o, i) => (
                  <span key={o.id}>
                    {i ? ", " : ""}
                    <Link href={`/investimentos/ativo/${o.id}`} className="underline">
                      {o.broker.name}
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!byTotal ? <RefreshQuotesButton market={market} /> : null}
          <ManualPriceButton
            positionId={p.id}
            currency={ccy}
            byTotal={byTotal}
            currentLabel={row.quote ? `${row.quote.price.toFixed(2).replace(".", ",")} (${row.quote.source})` : "sem cotação"}
          />
          <NewOperationButton
            market={market}
            {...form}
            today={today}
            fixed={{ positionId: p.id, label: p.asset.ticker ?? p.asset.name, currency: ccy, category: row.asset.category, trackByValue: row.asset.trackByValue }}
          />
        </div>
      </div>

      <section className="mb-10 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
        <Big label={isBRL ? "Valor atual (R$)" : `Valor atual (${ccy})`}>
          {isBRL ? (
            <Money value={row.valueBRL} className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight" />
          ) : (
            <>
              <Money value={v.marketValue ?? s.cost} currency={ccy} className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight" />
              <span className="block text-sm text-muted">
                ≈ <Money value={row.valueBRL} />
              </span>
            </>
          )}
          {row.valuedAtCost ? <span className="block text-sm text-[#c98436]">Sem cotação: exibido pelo custo</span> : null}
        </Big>
        <Big label="Resultado não realizado">
          {v.unrealized ? (
            <>
              <Money value={v.unrealized} currency={ccy} signed tone="auto" className="text-2xl font-medium" />
              {!isBRL && v.unrealizedBRL ? (
                <span className="block text-sm text-muted">
                  em reais: <Money value={v.unrealizedBRL} signed tone="auto" />
                </span>
              ) : null}
              {v.unrealizedPct ? <span className={cn("block text-sm tabular", v.unrealizedPct.isNegative() ? "text-negative" : "text-positive")}>{formatPercent(v.unrealizedPct)} sobre o custo</span> : null}
            </>
          ) : (
            <span className="text-muted">—</span>
          )}
        </Big>
        <Big label={byTotal ? "Valor atualizado" : "Cotação"}>
          {row.quote && byTotal ? (
            <>
              <Money value={row.valueBRL} className="text-2xl font-medium" />
              <span className="block">
                <QuoteBadge kind={row.quote.kind} asOf={row.quote.asOf.toISOString()} source={row.quote.source} stale={row.quote.stale} />
              </span>
            </>
          ) : row.quote ? (
            <>
              <Money value={row.quote.price} currency={ccy} className="text-2xl font-medium" />
              {row.quote.dailyChangePct ? (
                <span className={cn("ml-2 text-sm tabular", row.quote.dailyChangePct.isNegative() ? "text-negative" : "text-positive")}>
                  {row.quote.dailyChangePct.isNegative() ? "" : "+"}
                  {row.quote.dailyChangePct.toFixed(2).replace(".", ",")}% no dia
                </span>
              ) : null}
              <span className="block">
                <QuoteBadge kind={row.quote.kind} asOf={row.quote.asOf.toISOString()} source={row.quote.source} stale={row.quote.stale} />
              </span>
            </>
          ) : (
            <NoQuote reason={byTotal ? "Informe o valor atualizado da aplicação" : "Sem cotação — configure uma fonte ou informe manualmente"} />
          )}
        </Big>
        <Big label="Proventos recebidos">
          <Money value={s.incomeNet} currency={ccy} className="text-2xl font-medium" />
          {row.yoc && row.yoc.gt(0) ? <span className="block text-sm text-muted tabular">Yield on cost (12 m): {formatPercent(row.yoc)}</span> : null}
          {row.upcomingIncome.gt(0) ? (
            <span className="block text-sm text-muted">
              A receber: <Money value={row.upcomingIncome} currency={ccy} />
            </span>
          ) : null}
        </Big>
      </section>

      <dl className="mb-10 grid grid-cols-2 gap-x-8 gap-y-4 rounded-lg border border-border bg-surface p-5 text-sm sm:grid-cols-3 lg:grid-cols-6">
        {byTotal ? (
          <Item label="Aplicações">
            <span className="tabular">{s.quantity.toDecimalPlaces(8).toString().replace(".", ",")}</span>
          </Item>
        ) : (
          <>
            <Item label="Quantidade">
              <span data-sensitive className="tabular">
                {s.quantity.toDecimalPlaces(8).toString().replace(".", ",")}
              </span>
            </Item>
            <Item label="Preço médio">{s.avgPrice ? <Money value={s.avgPrice} currency={ccy} /> : "—"}</Item>
          </>
        )}
        <Item label="Custo atual">
          <Money value={s.cost} currency={ccy} />
        </Item>
        <Item label="Total aplicado">
          <Money value={s.invested} currency={ccy} />
        </Item>
        <Item label="Realizado em vendas">
          <Money value={s.realized} currency={ccy} signed tone="auto" />
        </Item>
        <Item label="Taxas pagas">
          <Money value={s.fees} currency={ccy} />
        </Item>
        {!isBRL ? (
          <>
            <Item label="Custo em reais (câmbio histórico)">
              <Money value={s.costBRL} />
            </Item>
            <Item label="Variação do ativo (R$)">{v.priceEffectBRL ? <Money value={v.priceEffectBRL} signed tone="auto" /> : "—"}</Item>
            <Item label="Efeito cambial (R$)">{v.fxEffectBRL ? <Money value={v.fxEffectBRL} signed tone="auto" /> : "—"}</Item>
            <Item label="Realizado em reais">
              <Money value={s.realizedBRL} signed tone="auto" />
            </Item>
          </>
        ) : null}
      </dl>
      {s.missingFx ? <p className="-mt-6 mb-8 text-sm text-[#c98436]">Há operações sem câmbio registrado: os valores em reais estão incompletos.</p> : null}

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Panel>
          <PanelHeader title="Histórico de operações" description="A posição acima é recalculada a partir destas operações." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-border">
                  <th className="px-5 py-2 font-medium">Data</th>
                  <th className="px-2 py-2 font-medium">Operação</th>
                  <th className="px-2 py-2 text-right font-medium">Qtd.</th>
                  <th className="px-2 py-2 text-right font-medium">Preço / valor</th>
                  <th className="px-2 py-2 text-right font-medium">Taxas / IR</th>
                  {!isBRL ? <th className="px-2 py-2 text-right font-medium">Câmbio</th> : null}
                  <th className="px-2 py-2 font-medium">Conta</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {p.operations.map((o) => {
                  const iso = toIsoDate(o.date);
                  const label = `${OPERATION_LABEL[o.type as OperationTypeValue]} de ${formatDate(iso)}`;
                  const extra = D(o.fees).plus(D(o.taxes));
                  return (
                    <tr key={o.id} className="border-b border-border last:border-0">
                      <td className="px-5 py-2.5 whitespace-nowrap tabular">
                        {formatDate(iso)}
                        {iso > today ? <span className="ml-1 rounded-sm bg-brass-soft px-1 text-xs text-brass">a receber</span> : null}
                      </td>
                      <td className="px-2 py-2.5">{OPERATION_LABEL[o.type as OperationTypeValue]}</td>
                      <td className="px-2 py-2.5 text-right tabular">{o.quantity ? D(o.quantity).toDecimalPlaces(8).toString().replace(".", ",") : o.factor ? `× ${D(o.factor).toString().replace(".", ",")}` : "—"}</td>
                      <td className="px-2 py-2.5 text-right">{o.unitPrice ? <Money value={o.unitPrice.toString()} currency={ccy} /> : o.amount ? <Money value={o.amount.toString()} currency={ccy} /> : "—"}</td>
                      <td className="px-2 py-2.5 text-right">{extra.gt(0) ? <Money value={extra} currency={ccy} /> : <span className="text-muted">—</span>}</td>
                      {!isBRL ? <td className="px-2 py-2.5 text-right tabular">{o.fxRate ? D(o.fxRate).toFixed(4).replace(".", ",") : <span className="text-[#c98436]">falta</span>}</td> : null}
                      <td className="px-2 py-2.5 text-muted">{o.cashTransaction?.account.name ?? "—"}</td>
                      <td className="px-3 py-2.5 text-right">
                        <DeleteOperationButton id={o.id} label={label} linkedCash={!!o.cashTransactionId} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Notas" description="Anotações pessoais sobre o ativo (valem para todas as corretoras)." />
          <NotesPanel assetId={p.assetId} notes={p.asset.notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt.toISOString() }))} />
        </Panel>
      </div>
    </>
  );
}

function Big({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      {children}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}
