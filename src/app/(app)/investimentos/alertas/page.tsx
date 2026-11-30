import type { Metadata } from "next";
import Link from "next/link";
import { BellRing } from "lucide-react";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { getPortfolio } from "@/modules/investments/service";
import { checkAlerts, listAlerts } from "@/modules/investments/alerts";
import { isValuedByTotal } from "@/modules/investments/domain/catalog";
import { AlertForm, AlertRowActions } from "@/modules/investments/ui/alert-form";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Alertas de preço" };

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function AlertsPage() {
  const { user } = await requireSession();
  await checkAlerts(db, user.id);
  const [br, intl, alerts] = await Promise.all([getPortfolio(db, user.id, { market: "BR" }), getPortfolio(db, user.id, { market: "INTL" }), listAlerts(db, user.id)]);

  // Só ativos com preço por unidade (ações, FIIs, ETFs…): renda fixa pelo valor total não tem cotação de mercado.
  const seen = new Set<string>();
  const options = [...br.rows, ...intl.rows]
    .filter((r) => !isValuedByTotal(r.asset.category, r.asset.trackByValue) && r.asset.ticker)
    .filter((r) => (seen.has(r.asset.id) ? false : (seen.add(r.asset.id), true)))
    .map((r) => ({
      id: r.asset.id,
      label: `${r.asset.ticker} · ${r.asset.name}`,
      currency: r.asset.currency,
      price: r.quote ? formatMoney(r.quote.price, r.asset.currency) : null,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const active = alerts.filter((a) => !a.triggeredAt);
  const fired = alerts.filter((a) => a.triggeredAt);

  return (
    <>
      <PageHeader
        title="Alertas de preço"
        description="Avisa no Início quando a cotação de um ativo chegar ao preço que você escolher. A conferência acontece sempre que as cotações são atualizadas."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        <Panel>
          <PanelHeader title="Novo alerta" />
          <div className="p-5">
            {options.length ? (
              <AlertForm assets={options} />
            ) : (
              <p className="text-sm text-muted">
                Os alertas valem para ativos com cotação (ações, FIIs, ETFs, BDRs, stocks).{" "}
                <Link href="/investimentos" className="underline">
                  Registre uma compra
                </Link>{" "}
                para criar o primeiro.
              </p>
            )}
          </div>
        </Panel>

        {alerts.length === 0 ? (
          <EmptyState icon={BellRing} title="Nenhum alerta criado">
            <p>Crie um alerta para saber quando um ativo cair até o preço em que você quer comprar mais, ou subir até onde pretende vender.</p>
          </EmptyState>
        ) : (
          <>
            <AlertTable title="Aguardando" rows={active} />
            <AlertTable title="Disparados" rows={fired} />
          </>
        )}
      </div>
    </>
  );
}

function AlertTable({ title, rows }: { title: string; rows: Awaited<ReturnType<typeof listAlerts>> }) {
  if (!rows.length) return null;
  return (
    <Panel>
      <PanelHeader title={title} />
      <div className="overflow-x-auto p-5">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 font-medium">Ativo</th>
              <th className="py-1 font-medium">Avisar quando</th>
              <th className="py-1 text-right font-medium">Cotação atual</th>
              <th className="py-1 font-medium pl-4">Situação</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="border-t border-border align-top">
                <td className="py-2">
                  <Link href={`/investimentos/ativo/${a.asset.id}`} className="font-medium hover:underline">
                    {a.asset.ticker ?? a.asset.name}
                  </Link>
                  {a.note ? <span className="block text-xs text-muted">{a.note}</span> : null}
                </td>
                <td className="py-2 tabular">
                  {a.direction === "BELOW" ? "cair até " : "subir até "}
                  {formatMoney(a.price, a.asset.currency)}
                </td>
                <td className="py-2 text-right tabular">{a.quote ? formatMoney(a.quote.price, a.asset.currency) : "—"}</td>
                <td className={cn("py-2 pl-4", a.triggeredAt ? "text-foreground" : "text-muted")}>
                  {a.triggeredAt ? `Disparou em ${dateTime.format(a.triggeredAt)} a ${formatMoney(a.triggeredPrice!, a.asset.currency)}` : `Criado em ${dateTime.format(a.createdAt)}`}
                </td>
                <td className="py-2">
                  <AlertRowActions id={a.id} triggered={!!a.triggeredAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
