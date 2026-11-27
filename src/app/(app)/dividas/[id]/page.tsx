import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { formatDate, toIsoDate, todayIso } from "@/lib/dates";
import { D, formatMoney, formatPercent } from "@/lib/money";
import { requireSession } from "@/modules/auth";
import { getDebtDetail } from "@/modules/debts/service";
import { DEBT_TYPE_LABEL } from "@/modules/debts/domain/debt";
import { listAccountsWithBalances } from "@/modules/accounts/service";
import {
  DebtAdminActions,
  DebtPaymentButton,
  DeleteDebtEntryButton,
} from "@/modules/debts/ui/debt-forms";
import { BalanceLineChart } from "@/components/charts/balance-line-chart";
import { Money } from "@/components/money/money";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dívida" };

const toInput = (v: { toFixed(n: number): string } | null) =>
  v ? v.toFixed(2).replace(".", ",") : "";

export default async function DebtPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user } = await requireSession();
  const { id } = await params;
  let detail;
  try {
    detail = await getDebtDetail(db, user.id, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  const { debt, summary: s, entries, evolution } = detail;
  const accounts = (await listAccountsWithBalances(db, user.id))
    .filter((a) => a.currency === "BRL")
    .map((a) => ({ id: a.id, label: `${a.institution.name} · ${a.name}` }));
  const today = todayIso();

  return (
    <>
      <Link
        href="/dividas"
        className="mb-3 inline-block text-sm text-muted hover:underline"
      >
        Dívidas
      </Link>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{debt.name}</h1>
          <p className="text-muted">
            {DEBT_TYPE_LABEL[s.type]} · {debt.creditor}
            {debt.contractDate
              ? ` · contratada em ${formatDate(toIsoDate(debt.contractDate))}`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DebtAdminActions
            today={today}
            debt={{
              id: debt.id,
              name: debt.name,
              creditor: debt.creditor,
              monthlyRate: s.monthlyRate
                ? s.monthlyRate
                    .toFixed(4)
                    .replace(/0+$/, "")
                    .replace(/\.$/, "")
                    .replace(".", ",")
                : "",
              totalInstallments: debt.totalInstallments
                ? String(debt.totalInstallments)
                : "",
              installmentAmount: toInput(s.installmentAmount),
              dueDay: debt.dueDay ? String(debt.dueDay) : "",
              firstDueDate: debt.firstDueDate
                ? toIsoDate(debt.firstDueDate)
                : "",
              notes: debt.notes ?? "",
              balance: toInput(s.balance),
              archived: s.archived,
              hasEntries: entries.length > 0,
            }}
          />
          {!s.paidOff ? (
            <DebtPaymentButton
              debtId={debt.id}
              balance={s.balance.toFixed(2)}
              monthlyRate={s.monthlyRate?.toString() ?? null}
              installmentAmount={
                s.installmentAmount ? toInput(s.installmentAmount) : null
              }
              accounts={accounts}
              today={today}
            />
          ) : null}
        </div>
      </div>

      <section className="mb-10 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-sm text-muted">Saldo devedor</p>
          <Money
            value={s.balance}
            className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight"
          />
          {s.paidOff ? (
            <span className="block text-sm text-positive">Quitada</span>
          ) : null}
        </div>
        <div>
          <p className="text-sm text-muted">Parcelas</p>
          <p className="text-2xl font-medium tabular">
            {s.totalInstallments
              ? `${s.paidInstallments}/${s.totalInstallments}`
              : s.paidInstallments}
          </p>
          <p className="text-sm text-muted">
            {s.pendingInstallments !== null
              ? `${s.pendingInstallments} pendente(s)`
              : "Total de parcelas não informado"}
            {s.overdueInstallments ? (
              <span className="text-negative">
                {" "}
                · {s.overdueInstallments} atrasada(s)
              </span>
            ) : null}
          </p>
        </div>
        <div>
          <p className="text-sm text-muted">Juros pagos (registrados)</p>
          <Money value={s.interestPaid} className="text-2xl font-medium" />
          <p className="text-sm text-muted">
            Amortizado: <Money value={s.principalPaid} />
          </p>
        </div>
        <div>
          <p className="text-sm text-muted">Próximo vencimento</p>
          <p className="text-2xl font-medium tabular">
            {s.nextDue ? formatDate(s.nextDue) : "—"}
          </p>
          <p className="text-sm text-muted">
            {s.installmentAmount
              ? `Parcela ${formatMoney(s.installmentAmount)}`
              : ""}
            {s.monthlyRate
              ? ` · ${s.monthlyRate.toFixed(2).replace(".", ",")}% a.m.`
              : ""}
          </p>
        </div>
      </section>

      {s.schedule.length ? (
        <Panel className="mb-6">
          <PanelHeader
            title="Parcelas"
            description={`${s.paidInstallments} de ${s.schedule.length} pagas${s.pendingInstallments ? ` · faltam ${s.pendingInstallments}, ${formatMoney(s.schedule.filter((p) => p.status !== "PAID").reduce((a, p) => a.plus(p.amount), D(0)))}` : " · tudo pago"}`}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2 font-medium">Parcela</th>
                  <th className="px-3 py-2 font-medium">Vencimento</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                  <th className="px-5 py-2 text-right font-medium">Situação</th>
                </tr>
              </thead>
              <tbody>
                {s.schedule.map((p) => (
                  <tr
                    key={p.number}
                    className={cn(
                      "border-b border-border last:border-0",
                      p.status === "NEXT" && "bg-surface-2/50",
                    )}
                  >
                    <td className="px-5 py-2.5 tabular">
                      {p.number}/{s.schedule.length}
                    </td>
                    <td className="px-3 py-2.5 tabular">{formatDate(p.due)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <Money value={p.amount} />
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <span
                        className={cn(
                          "text-sm",
                          p.status === "PAID"
                            ? "text-positive"
                            : p.status === "OVERDUE"
                              ? "text-negative"
                              : p.status === "NEXT"
                                ? "font-medium"
                                : "text-muted",
                        )}
                      >
                        {p.status === "PAID"
                          ? "Paga"
                          : p.status === "OVERDUE"
                            ? "Atrasada"
                            : p.status === "NEXT"
                              ? "Próxima"
                              : "A vencer"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Panel>
          <PanelHeader
            title="Evolução do saldo devedor"
            description={`Contratado: ${formatMoney(s.originalAmount)}${s.progress ? ` · ${formatPercent(s.progress, 0)} quitado` : ""}`}
          />
          <div className="p-5">
            {evolution.length > 1 ? (
              <BalanceLineChart
                data={evolution.map((e) => ({
                  date: e.date,
                  value: e.balance.toNumber(),
                  valueLabel: formatMoney(e.balance),
                }))}
                label="Saldo devedor"
              />
            ) : (
              <p className="text-sm text-muted">
                O gráfico aparece a partir do primeiro pagamento ou ajuste.
              </p>
            )}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Pagamentos e ajustes" />
          {entries.length ? (
            <ul className="divide-y divide-border">
              {entries.map((e) => {
                const iso = toIsoDate(e.date);
                const isPay = e.kind === "PAYMENT";
                return (
                  <li
                    key={e.id}
                    className="flex items-center gap-3 px-5 py-3 text-sm"
                  >
                    <span className="w-20 shrink-0 text-muted tabular">
                      {formatDate(iso)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {isPay ? "Pagamento" : "Ajuste de saldo"}
                      </span>
                      <span className="block text-xs text-muted">
                        {isPay ? (
                          <>
                            Amortização {formatMoney(D(e.principal))} · juros{" "}
                            {formatMoney(D(e.interest))}
                            {e.account ? ` · ${e.account.name}` : ""}
                          </>
                        ) : D(e.principal).isNegative() ? (
                          `Saldo aumentou ${formatMoney(D(e.principal).abs())}`
                        ) : (
                          `Saldo reduziu ${formatMoney(D(e.principal))}`
                        )}
                      </span>
                    </span>
                    {isPay ? (
                      <Money value={D(e.principal).plus(D(e.interest))} />
                    ) : null}
                    <DeleteDebtEntryButton
                      id={e.id}
                      label={`${isPay ? "Pagamento" : "Ajuste"} de ${formatDate(iso)}`}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">
              Nenhum pagamento registrado.
            </p>
          )}
        </Panel>
      </div>
      {debt.notes ? (
        <p className="mt-6 max-w-prose text-sm text-muted">{debt.notes}</p>
      ) : null}
    </>
  );
}
