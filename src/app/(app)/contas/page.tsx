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
  ACCOUNT_TYPE_LABEL,
  isTrackingOnly,
  type AccountTypeValue,
} from "@/modules/accounts/domain/catalog";
import { NewAccountButton } from "@/modules/accounts/ui/account-form";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { InstitutionBadge, Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Contas" };

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ arquivadas?: string }>;
}) {
  const { user } = await requireSession();
  const showArchived = (await searchParams).arquivadas === "1";
  const [all, institutions] = await Promise.all([
    listAccountsWithBalances(db, user.id, { includeArchived: showArchived }),
    listInstitutions(db, user.id),
  ]);
  // Conta salário e FGTS ficam nas páginas próprias (Salário e FGTS), fora do total de contas.
  const accounts = all.filter((a) => !isTrackingOnly(a.type));
  const tracked = all.filter((a) => isTrackingOnly(a.type));
  const totals = totalsByCurrency(accounts);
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

      {accounts.length === 0 && !showArchived ? (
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
                  {t.currency === "BRL"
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

          {tracked.length ? (
            <p className="text-sm text-muted">
              {tracked.length} conta(s) de acompanhamento ficam fora deste
              total: veja em{" "}
              <Link href="/salario" className="underline underline-offset-4">
                Salário
              </Link>{" "}
              e{" "}
              <Link href="/fgts" className="underline underline-offset-4">
                FGTS
              </Link>
              .
            </p>
          ) : null}

          <Link
            href={showArchived ? "/contas" : "/contas?arquivadas=1"}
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
