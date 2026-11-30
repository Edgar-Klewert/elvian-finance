import type { Metadata } from "next";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { formatMonthLong, formatMonthShort, formatDate } from "@/lib/dates";
import { Decimal, formatMoney } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { getNetWorth, netWorthHistory, recordSnapshot } from "@/modules/networth/service";
import { change, NET_WORTH_PARTS } from "@/modules/networth/domain/networth";
import { NetWorthChart } from "@/components/charts/net-worth-chart";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Money } from "@/components/money/money";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Patrimônio" };

const LINKS: Record<string, string> = {
  accountsBRL: "/contas",
  accountsForeign: "/contas",
  investmentsBR: "/investimentos/nacional",
  investmentsINTL: "/investimentos/internacional",
  cards: "/cartoes",
  debts: "/dividas",
};

const PERIODS = [6, 12, 24] as const;

export default async function NetWorthPage({ searchParams }: { searchParams: Promise<{ meses?: string }> }) {
  const { user } = await requireSession();
  const raw = Number((await searchParams).meses);
  const months = (PERIODS as readonly number[]).includes(raw) ? raw : 12;

  const now = await getNetWorth(db, user.id);
  const empty = now.assets.isZero() && now.liabilities.isZero();
  if (!empty) await recordSnapshot(db, user.id, now);
  const history = empty ? [] : await netWorthHistory(db, user.id, { months, current: now });

  // Só a partir do primeiro mês com algum dado.
  const firstWithData = history.findIndex((p) => !p.assets.isZero() || !p.liabilities.isZero());
  const shown = firstWithData < 0 ? [] : history.slice(firstWithData);
  const prev = shown.length >= 2 ? shown[shown.length - 2]! : null;
  const delta = change(prev?.net ?? null, now.net);
  const anyEstimate = shown.some((p) => p.basis === "estimate");

  if (empty) {
    return (
      <>
        <PageHeader title="Patrimônio" description="O que você tem menos o que você deve, em reais." />
        <EmptyState icon={Wallet} title="Sem dados para calcular o patrimônio" action={{ href: "/contas", label: "Cadastrar conta" }}>
          <p>O patrimônio soma contas e investimentos e desconta faturas e dívidas. Cadastre ao menos uma conta para começar.</p>
        </EmptyState>
      </>
    );
  }

  const assets = NET_WORTH_PARTS.filter((p) => p.side === "asset");
  const liabilities = NET_WORTH_PARTS.filter((p) => p.side === "liability");

  return (
    <>
      <PageHeader
        title="Patrimônio"
        description="O que você tem menos o que você deve, em reais. Conta salário e FGTS ficam de fora."
        actions={
          <nav aria-label="Período do histórico" className="flex rounded-md border border-border p-0.5 text-sm">
            {PERIODS.map((p) => (
              <Link
                key={p}
                href={`?meses=${p}`}
                aria-current={p === months ? "page" : undefined}
                className={cn("rounded px-3 py-1.5", p === months ? "bg-surface-2 font-medium" : "text-muted hover:text-foreground")}
              >
                {p} meses
              </Link>
            ))}
          </nav>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        <section aria-label="Patrimônio líquido" className="grid gap-1">
          <p className="text-sm text-muted">Patrimônio líquido hoje</p>
          <Money value={now.net} className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight" />
          {delta && prev ? (
            <p className="text-sm text-muted">
              <Money value={delta.value} signed tone="auto" />
              {delta.pct && prev.basis !== "estimate" ? <span className="tabular"> ({formatPct(delta.pct)})</span> : null} desde o fim de {formatMonthShort(prev.month)}
              {prev.basis === "estimate" ? " (estimado, com investimentos pelo valor aplicado)" : ""}
            </p>
          ) : null}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Composition title="O que você tem" total={now.assets} items={assets.map((p) => ({ ...p, value: now.parts[p.key] }))} />
          <Composition title="O que você deve" total={now.liabilities} items={liabilities.map((p) => ({ ...p, value: now.parts[p.key] }))} />
        </div>

        {now.missingFx.length || now.positionsAtCost ? (
          <ul className="grid gap-1 text-sm text-muted">
            {now.missingFx.length ? <li>Sem câmbio agora para {now.missingFx.join(", ")}: essas contas ficaram fora do total.</li> : null}
            {now.positionsAtCost ? <li>{now.positionsAtCost} investimento(s) sem cotação entraram pelo valor aplicado.</li> : null}
          </ul>
        ) : null}

        <Panel>
          <PanelHeader
            title="Patrimônio no fim de cada mês"
            description={
              anyEstimate
                ? "Meses com marcador vazado são estimados: saldos reais das contas, cartões e dívidas, mas investimentos pelo valor aplicado (não há cotações antigas). A partir de hoje, cada visita grava a foto do dia com os investimentos a mercado."
                : "Fotos gravadas a cada visita, com os investimentos a mercado."
            }
          />
          <div className="p-5">
            {shown.length >= 2 ? (
              <NetWorthChart
                data={shown.map((p) => ({
                  month: p.month,
                  net: p.net.toNumber(),
                  netLabel: formatMoney(p.net),
                  assetsLabel: formatMoney(p.assets),
                  liabilitiesLabel: formatMoney(p.liabilities),
                  estimate: p.basis === "estimate",
                }))}
              />
            ) : (
              <p className="text-sm text-muted">O gráfico aparece quando houver pelo menos dois meses com dados.</p>
            )}
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted">Ver como tabela</summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="text-left text-muted">
                    <tr>
                      <th className="py-1 font-medium">Mês</th>
                      <th className="py-1 text-right font-medium">Tem</th>
                      <th className="py-1 text-right font-medium">Deve</th>
                      <th className="py-1 text-right font-medium">Patrimônio</th>
                      <th className="py-1 pl-4 font-medium">Base</th>
                    </tr>
                  </thead>
                  <tbody data-sensitive>
                    {shown.map((p) => (
                      <tr key={p.month} className="border-t border-border">
                        <td className="py-1.5">{formatMonthLong(p.month)}</td>
                        <td className="py-1.5 text-right tabular">{formatMoney(p.assets)}</td>
                        <td className="py-1.5 text-right tabular">{formatMoney(p.liabilities)}</td>
                        <td className="py-1.5 text-right tabular font-medium">{formatMoney(p.net)}</td>
                        <td className="py-1.5 pl-4 text-muted">
                          {p.basis === "live" ? "Agora" : p.basis === "snapshot" ? `Foto de ${formatDate(p.date)}` : "Estimado"}
                          {p.missingFx.length ? ` · sem câmbio de ${p.missingFx.join(", ")}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </Panel>
      </div>
    </>
  );
}

function formatPct(v: Decimal) {
  const s = v.times(100).toDecimalPlaces(1).toNumber().toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v.gt(0) ? "+" : ""}${s}%`;
}

function Composition({ title, total, items }: { title: string; total: Decimal; items: { key: string; label: string; value: Decimal }[] }) {
  const visible = items.filter((i) => !i.value.isZero());
  return (
    <Panel>
      <PanelHeader title={title} action={<Money value={total} className="text-[15px] font-semibold" />} />
      {visible.length ? (
        <ul className="grid gap-4 p-5">
          {visible.map((i) => {
            const share = total.gt(0) ? i.value.div(total) : new Decimal(0);
            return (
              <li key={i.key} className="grid gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <Link href={LINKS[i.key] ?? "#"} className="hover:underline">
                    {i.label}
                  </Link>
                  <span className="flex items-baseline gap-3">
                    <span className="tabular text-muted">{share.times(100).toDecimalPlaces(0).toString()}%</span>
                    <Money value={i.value} />
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-2" aria-hidden>
                  <div className="h-full rounded-full bg-brass" style={{ width: `${Decimal.max(share.times(100), 0).toFixed(2)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="p-5 text-sm text-muted">Nada aqui.</p>
      )}
    </Panel>
  );
}
