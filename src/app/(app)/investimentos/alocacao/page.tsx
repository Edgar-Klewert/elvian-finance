import type { Metadata } from "next";
import { PieChart } from "lucide-react";
import { db } from "@/lib/db";
import { Decimal, formatMoney, parseMoneyInput } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { getAllocation } from "@/modules/investments/allocation";
import { ALLOCATION_CLASSES } from "@/modules/investments/domain/allocation";
import { AllocationTargetsForm } from "@/modules/investments/ui/allocation-form";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Alocação" };

const pct = (v: Decimal) => `${v.toDecimalPlaces(1).toNumber().toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

export default async function AllocationPage({ searchParams }: { searchParams: Promise<{ aporte?: string }> }) {
  const { user } = await requireSession();
  const raw = (await searchParams).aporte ?? "";
  const parsed = raw ? parseMoneyInput(raw) : null;
  const contribution = parsed && parsed.gt(0) ? parsed : null;
  const a = await getAllocation(db, user.id, contribution);

  if (a.total.isZero()) {
    return (
      <>
        <PageHeader title="Alocação" />
        <EmptyState icon={PieChart} title="Sem investimentos para distribuir" action={{ href: "/investimentos", label: "Ir para Investimentos" }}>
          <p>Registre seus investimentos para definir metas por classe e receber sugestões de aporte.</p>
        </EmptyState>
      </>
    );
  }

  const visible = a.rows.filter((r) => !r.value.isZero() || (r.target && r.target.gt(0)));
  return (
    <>
      <PageHeader
        title="Alocação"
        description="Como sua carteira está dividida entre as classes, quanto falta para as suas metas e onde colocar o próximo aporte sem precisar vender nada."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title="Carteira por classe" description={`Total ${formatMoney(a.total)} em reais (exterior convertido pelo câmbio do dia).${a.positionsAtCost ? ` ${a.positionsAtCost} posição(ões) sem cotação entraram pelo custo.` : ""}`} />
          <div className="grid gap-5 p-5">
            <ul className="grid gap-4">
              {visible.map((r) => (
                <li key={r.key} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{r.label}</span>
                    <span className="flex items-baseline gap-3">
                      <span className="tabular text-muted">
                        {pct(r.pct)}
                        {r.target ? ` de ${pct(r.target)}` : ""}
                      </span>
                      <Money value={r.value} />
                    </span>
                  </div>
                  <div className="relative h-2 rounded-full bg-surface-2" aria-hidden>
                    <div className="h-full rounded-full bg-brass" style={{ width: `${Decimal.min(r.pct, 100).toFixed(2)}%` }} />
                    {r.target ? <div className="absolute -top-1 h-4 w-0.5 rounded bg-foreground" style={{ left: `calc(${Decimal.min(r.target, 100).toFixed(2)}% - 1px)` }} title={`Meta ${pct(r.target)}`} /> : null}
                  </div>
                </li>
              ))}
            </ul>
            {a.hasTargets ? (
              <p className="text-xs text-muted">A barra mostra a participação atual; o traço, a meta.</p>
            ) : null}

            {a.hasTargets ? (
              <div className="grid gap-4 border-t border-border pt-5">
                <form className="flex flex-wrap items-end gap-3" method="get">
                  <label className="grid gap-1.5 text-sm">
                    <span className="font-medium">Quanto vai aportar?</span>
                    <Input name="aporte" inputMode="decimal" defaultValue={raw} placeholder="0,00" className="w-40 text-right tabular" />
                  </label>
                  <Button type="submit" variant="outline">
                    Sugerir divisão
                  </Button>
                </form>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead className="text-left text-muted">
                      <tr>
                        <th className="py-1 font-medium">Classe</th>
                        <th className="py-1 text-right font-medium">Para chegar à meta</th>
                        {contribution ? <th className="py-1 text-right font-medium">Aportar agora</th> : null}
                      </tr>
                    </thead>
                    <tbody data-sensitive>
                      {a.rows
                        .filter((r) => r.target && (r.target.gt(0) || !r.value.isZero()))
                        .map((r) => (
                          <tr key={r.key} className="border-t border-border">
                            <td className="py-2">{r.label}</td>
                            <td className="py-2 text-right">
                              {r.gap && r.gap.abs().gte("0.01") ? (
                                <span className="tabular">{r.gap.gt(0) ? `faltam ${formatMoney(r.gap)}` : `sobram ${formatMoney(r.gap.abs())}`}</span>
                              ) : (
                                <span className="text-muted">na meta</span>
                              )}
                            </td>
                            {contribution ? <td className="py-2 text-right tabular font-medium">{r.contribution ? formatMoney(r.contribution) : "—"}</td> : null}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {contribution ? (
                  <p className="text-xs text-muted">
                    O aporte de {formatMoney(contribution)} vai primeiro para as classes abaixo da meta; se sobrar, é dividido conforme as metas. Nada é vendido.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="border-t border-border pt-5 text-sm text-muted">Defina as metas ao lado para ver quanto falta em cada classe e como dividir o próximo aporte.</p>
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Metas" description="Percentual desejado de cada classe. A soma precisa dar 100%; deixe tudo vazio para remover." />
          <div className="p-5">
            <AllocationTargetsForm
              classes={ALLOCATION_CLASSES.map((c) => ({ key: c.key, label: c.label, hint: c.hint, currentPct: pct(a.rows.find((r) => r.key === c.key)!.pct) }))}
              initial={Object.fromEntries(a.rows.map((r) => [r.key, r.target && r.target.gt(0) ? r.target.toDecimalPlaces(2).toString().replace(".", ",") : ""]))}
            />
          </div>
        </Panel>
      </div>
    </>
  );
}
