import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, Download, FileUp } from "lucide-react";
import { db } from "@/lib/db";
import { todayIso } from "@/lib/dates";
import { requireSession } from "@/modules/auth";
import { listInstitutions } from "@/modules/accounts/service";
import { listTransactions } from "@/modules/transactions/service";
import { transactionFiltersSchema } from "@/modules/transactions/schemas";
import { loadFormOptions, serializeRows } from "@/modules/transactions/page-data";
import { NewTransactionButton } from "@/modules/transactions/ui/transaction-form";
import { TransactionTable } from "@/modules/transactions/ui/transaction-table";
import { TransactionFiltersForm } from "@/modules/transactions/ui/filters";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Movimentações" };

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user } = await requireSession();
  const raw = await searchParams;
  const filters = transactionFiltersSchema.parse(raw);
  const [{ accounts, accountOptions, categoryOptions }, institutions, list] = await Promise.all([
    loadFormOptions(user.id),
    listInstitutions(db, user.id),
    listTransactions(db, user.id, filters),
  ]);
  const hasFilters = Object.entries(filters).some(([k, v]) => k !== "page" && v);
  const exportQuery = new URLSearchParams(Object.entries(raw).filter((e): e is [string, string] => !!e[1] && e[0] !== "page")).toString();

  return (
    <>
      <PageHeader
        title="Movimentações"
        description="Entradas, saídas, transferências e ajustes de todas as contas."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="ghost">
              <Link href="/configuracoes/importacao">
                <FileUp />
                Importar CSV
              </Link>
            </Button>
            {list.total > 0 ? (
              <Button asChild variant="ghost">
                <a href={`/api/v1/export/transactions?${exportQuery}`} download>
                  <Download />
                  Exportar CSV
                </a>
              </Button>
            ) : null}
            <NewTransactionButton accounts={accountOptions} categories={categoryOptions} today={todayIso()} />
          </div>
        }
      />

      {accounts.length === 0 ? (
        <EmptyState icon={ArrowLeftRight} title="Cadastre uma conta primeiro" action={{ href: "/contas", label: "Ir para Contas" }}>
          <p>Toda movimentação pertence a uma conta. Depois de criar a primeira, você registra entradas, saídas e transferências aqui.</p>
        </EmptyState>
      ) : (
        <>
          <TransactionFiltersForm
            values={raw}
            accounts={accountOptions}
            institutions={institutions.map((i) => ({ id: i.id, name: i.name }))}
            categories={categoryOptions}
          />
          <p className="mb-3 text-sm text-muted tabular" aria-live="polite">
            {list.total === 0 ? "Nenhum lançamento" : `${list.total} lançamento${list.total === 1 ? "" : "s"}`}
            {hasFilters ? " com os filtros aplicados" : ""}
          </p>
          {list.items.length ? (
            <>
              <TransactionTable rows={serializeRows(list.items)} categories={categoryOptions} />
              <Pagination page={list.page} pages={list.pages} basePath="/movimentacoes" params={raw} />
            </>
          ) : (
            <EmptyState icon={ArrowLeftRight} title={hasFilters ? "Nada encontrado com esses filtros" : "Nenhuma movimentação ainda"}>
              <p>{hasFilters ? "Ajuste ou limpe os filtros para ver outros lançamentos." : "Use “Novo lançamento” ou importe um extrato em CSV."}</p>
            </EmptyState>
          )}
        </>
      )}
    </>
  );
}
