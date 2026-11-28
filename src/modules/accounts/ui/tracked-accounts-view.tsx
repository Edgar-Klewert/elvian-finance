import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { db } from "@/lib/db";
import { todayIso } from "@/lib/dates";
import { D, Decimal } from "@/lib/money";
import { listAccountsWithBalances, listInstitutions } from "../service";
import { NewAccountButton } from "./account-form";
import { listTransactions } from "@/modules/transactions/service";
import {
  loadFormOptions,
  serializeRows,
} from "@/modules/transactions/page-data";
import { TransactionTable } from "@/modules/transactions/ui/transaction-table";
import type { TransactionFilters } from "@/modules/transactions/schemas";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { InstitutionBadge, Money } from "@/components/money/money";
import { Panel, PanelHeader } from "@/components/ui/panel";

/**
 * Página de contas só de acompanhamento (conta salário, FGTS): mostra quanto há em cada uma e as
 * movimentações. Não entra no total de contas nem no patrimônio.
 */
export async function TrackedAccountsView({
  userId,
  type,
  title,
  description,
  icon,
  emptyText,
  defaultInstitution,
  splitIncome,
}: {
  userId: string;
  type: "SALARY" | "FGTS";
  title: string;
  description: string;
  icon: LucideIcon;
  emptyText: string;
  defaultInstitution?: string;
  /** Separa as entradas em grupos pelo início da descrição (ex.: FGTS: depósitos × rendimentos). */
  splitIncome?: { label: string; prefix: string }[];
}) {
  const today = todayIso();
  const [accounts, institutions, form] = await Promise.all([
    listAccountsWithBalances(db, userId),
    listInstitutions(db, userId),
    loadFormOptions(userId),
  ]);
  const list = accounts.filter((a) => a.type === type);
  const instOptions = institutions.map((i) => ({ id: i.id, name: i.name }));
  const newButton = (
    <NewAccountButton
      institutions={instOptions}
      today={today}
      defaultType={type}
      defaultInstitution={defaultInstitution}
      label={type === "FGTS" ? "Nova conta FGTS" : "Nova conta salário"}
    />
  );

  if (!list.length) {
    return (
      <>
        <PageHeader title={title} description={description} />
        <EmptyState
          icon={icon}
          title={`Nenhuma conta de ${title.toLowerCase()}`}
        >
          <p>{emptyText}</p>
          <div className="mt-4">{newButton}</div>
        </EmptyState>
      </>
    );
  }

  const rows = (
    await Promise.all(
      list.map((a) =>
        listTransactions(db, userId, {
          accountId: a.id,
          page: 1,
        } as TransactionFilters),
      ),
    )
  )
    .flatMap((r) => r.items)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const total = list
    .filter((a) => a.currency === "BRL")
    .reduce((acc, a) => acc.plus(a.balance), new Decimal(0));
  const groups = (splitIncome ?? []).map((g) => ({
    label: g.label,
    value: rows
      .filter((r) => D(r.amount).gt(0) && r.description.startsWith(g.prefix))
      .reduce((acc, r) => acc.plus(r.amount), new Decimal(0)),
  }));

  return (
    <>
      <PageHeader title={title} description={description} actions={newButton} />
      <section
        aria-label="Resumo"
        className="mb-8 flex flex-wrap gap-x-12 gap-y-4"
      >
        <div>
          <p className="text-sm text-muted">Saldo</p>
          <Money
            value={total}
            className="font-[family-name:var(--font-figure)] text-4xl font-medium tracking-tight"
          />
        </div>
        {groups.map((g) => (
          <div key={g.label}>
            <p className="text-sm text-muted">{g.label}</p>
            <Money value={g.value} className="text-2xl font-medium" />
          </div>
        ))}
        <p className="max-w-sm self-end text-sm text-muted">
          Só para acompanhamento: não entra no total de contas nem no
          patrimônio.
        </p>
      </section>

      <div className="grid gap-6">
        <Panel>
          <PanelHeader title={list.length > 1 ? "Contas" : "Conta"} />
          <ul className="divide-y divide-border">
            {list.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/contas/${a.id}`}
                  className="flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-2/60"
                >
                  <InstitutionBadge
                    name={a.institution.name}
                    color={a.institution.color}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{a.name}</p>
                    <p className="text-sm text-muted">
                      {a.institution.name} · {a.transactionCount} movimentaç
                      {a.transactionCount === 1 ? "ão" : "ões"}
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
        </Panel>
        <section aria-labelledby="mov">
          <h2 id="mov" className="mb-3 text-lg font-semibold">
            Movimentações
          </h2>
          {rows.length ? (
            <TransactionTable
              rows={serializeRows(rows)}
              categories={form.categoryOptions}
              showAccount={list.length > 1}
            />
          ) : (
            <p className="text-muted">Nenhuma movimentação ainda.</p>
          )}
        </section>
      </div>
    </>
  );
}
