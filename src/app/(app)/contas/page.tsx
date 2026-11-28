import type { Metadata } from "next";
import Link from "next/link";
import { Landmark } from "lucide-react";
import { db } from "@/lib/db";
import { todayIso } from "@/lib/dates";
import { requireSession } from "@/modules/auth";
import {
  listAccountsWithBalances,
  listInstitutions,
  totalsByCurrency,
} from "@/modules/accounts/service";
import {
  ACCOUNT_TABS,
  ACCOUNT_TYPE_LABEL,
  type AccountTypeValue,
} from "@/modules/accounts/domain/catalog";
import { cn } from "@/lib/utils";
import { NewAccountButton } from "@/modules/accounts/ui/account-form";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { InstitutionBadge, Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Contas" };

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ arquivadas?: string; aba?: string }>;
}) {
  const { user } = await requireSession();
  const sp = await searchParams;
  const showArchived = sp.arquivadas === "1";
  const tab = ACCOUNT_TABS.find((t) => t.id === sp.aba) ?? ACCOUNT_TABS[0];
  const [allAccounts, institutions] = await Promise.all([
    listAccountsWithBalances(db, user.id, { includeArchived: showArchived }),
    listInstitutions(db, user.id),
  ]);
  const inTab = (t: (typeof ACCOUNT_TABS)[number], type: string) =>
    !t.types || (t.types as readonly string[]).includes(type);
  const accounts = allAccounts.filter((a) => inTab(tab, a.type));
  const totals = totalsByCurrency(accounts);
  const tabHref = (id: string) => {
    const q = new URLSearchParams();
    if (id !== "todas") q.set("aba", id);
    if (showArchived) q.set("arquivadas", "1");
    const s = q.toString();
    return s ? `/contas?${s}` : "/contas";
  };
  const today = todayIso();
  const instOptions = institutions.map((i) => ({ id: i.id, name: i.name }));

  // Agrupa por instituição, preservando várias contas do mesmo banco
  const groups = new Map<string, typeof accounts>();
  for (const a of accounts)
    groups.set(a.institution.id, [...(groups.get(a.institution.id) ?? []), a]);

  return (
    <>
      <PageHeader
        title="Contas"
        description="Bancos e instituições onde está o seu dinheiro."
        actions={
          accounts.length ? (
            <NewAccountButton institutions={instOptions} today={today} />
          ) : null
        }
      />

      {allAccounts.length ? (
        <nav
          aria-label="Tipo de conta"
          className="mb-6 flex w-fit flex-wrap gap-1 rounded-lg border border-border bg-surface p-1"
        >
          {ACCOUNT_TABS.map((t) => {
            const n = allAccounts.filter((a) => inTab(t, a.type)).length;
            return (
              <Link
                key={t.id}
                href={tabHref(t.id)}
                aria-current={tab.id === t.id ? "page" : undefined}
                className={cn(
                  "h-8 rounded-md px-3 text-sm leading-8 text-muted hover:bg-surface-2",
                  tab.id === t.id && "bg-surface-2 font-medium text-foreground",
                )}
              >
                {t.label} <span className="tabular text-muted">({n})</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      {allAccounts.length && accounts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-5 py-8 text-muted">
          {tab.id === "fgts" ? (
            <p>
              Nenhuma conta de FGTS. Cadastre uma conta com o tipo “FGTS”
              (instituição Caixa) e informe o saldo que aparece no app FGTS.
            </p>
          ) : tab.id === "salario" ? (
            <p>
              Nenhuma conta salário. Cadastre uma conta com o tipo “Conta
              salário”, ou edite uma conta existente e troque o tipo.
            </p>
          ) : (
            <p>Nenhuma conta nesta aba.</p>
          )}
          <div className="mt-4">
            <NewAccountButton institutions={instOptions} today={today} />
          </div>
        </div>
      ) : accounts.length === 0 && !showArchived ? (
        <EmptyState icon={Landmark} title="Nenhuma conta cadastrada">
          <p>
            Cadastre suas contas com o saldo inicial. A partir daí, o saldo é
            calculado pelas movimentações — você não precisa atualizá-lo à mão.
          </p>
          <div className="mt-4">
            <NewAccountButton
              institutions={instOptions}
              today={today}
              label="Cadastrar primeira conta"
            />
          </div>
        </EmptyState>
      ) : (
        <div className="grid gap-8">
          <section
            aria-label="Totais"
            className="flex flex-wrap gap-x-12 gap-y-4"
          >
            {totals.map((t) => (
              <div key={t.currency}>
                <p className="text-sm text-muted">
                  {tab.id === "fgts"
                    ? "Saldo do FGTS"
                    : tab.id === "salario"
                      ? "Total em conta salário"
                      : t.currency === "BRL"
                        ? "Total em contas"
                        : `Total em ${t.currency}`}
                </p>
                <Money
                  value={t.total}
                  currency={t.currency}
                  className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight"
                />
              </div>
            ))}
            {totals.length > 1 ? (
              <p className="max-w-xs self-end text-sm text-muted">
                Cada moeda aparece separada.
              </p>
            ) : null}
            {tab.id === "fgts" ? (
              <p className="max-w-sm self-end text-sm text-muted">
                O FGTS só pode ser sacado nos casos previstos em lei (demissão
                sem justa causa, compra da casa própria, saque-aniversário…).
                Atualize o saldo pelo app FGTS com “Ajustar saldo”.
              </p>
            ) : null}
          </section>

          {[...groups.values()].map((list) => {
            const inst = list[0]!.institution;
            return (
              <section
                key={inst.id}
                aria-labelledby={`inst-${inst.id}`}
                className="rounded-lg border border-border bg-surface"
              >
                <header className="flex items-center gap-3 border-b border-border px-5 py-3">
                  <InstitutionBadge name={inst.name} color={inst.color} />
                  <h2 id={`inst-${inst.id}`} className="font-semibold">
                    {inst.name}
                  </h2>
                </header>
                <ul className="divide-y divide-border">
                  {list.map((a) => (
                    <li key={a.id}>
                      <Link
                        href={`/contas/${a.id}`}
                        className="flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-2/60"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {a.name}
                            {a.archived ? (
                              <span className="ml-2 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
                                Arquivada
                              </span>
                            ) : null}
                          </p>
                          <p className="text-sm text-muted">
                            {ACCOUNT_TYPE_LABEL[a.type as AccountTypeValue]}
                            {a.accountNumber ? ` · ${a.accountNumber}` : ""}
                            {" · "}
                            {a.transactionCount === 0
                              ? "sem movimentações"
                              : `${a.transactionCount} movimentaç${a.transactionCount === 1 ? "ão" : "ões"}`}
                          </p>
                        </div>
                        <Money
                          value={a.balance}
                          currency={a.currency}
                          className="text-lg font-medium"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          <Link
            href={
              showArchived
                ? tabHref(tab.id).replace(/[?&]arquivadas=1/, "")
                : `${tabHref(tab.id)}${tabHref(tab.id).includes("?") ? "&" : "?"}arquivadas=1`
            }
            className="justify-self-start text-sm text-muted underline-offset-4 hover:underline"
          >
            {showArchived
              ? "Ocultar contas arquivadas"
              : "Mostrar contas arquivadas"}
          </Link>
        </div>
      )}
    </>
  );
}
