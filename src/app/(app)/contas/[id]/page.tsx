import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { db } from "@/lib/db";
import { formatDate, todayIso } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { requireSession } from "@/modules/auth";
import { getAccountWithBalance } from "@/modules/accounts/service";
import { ACCOUNT_TYPE_LABEL, type AccountTypeValue } from "@/modules/accounts/domain/catalog";
import { AccountActions } from "@/modules/accounts/ui/account-actions";
import { listTransactions } from "@/modules/transactions/service";
import { loadFormOptions, serializeRows } from "@/modules/transactions/page-data";
import { NewTransactionButton } from "@/modules/transactions/ui/transaction-form";
import { TransactionTable } from "@/modules/transactions/ui/transaction-table";
import { Pagination } from "@/components/pagination";
import { EmptyState } from "@/components/empty-state";
import { InstitutionBadge, Money } from "@/components/money/money";

export const metadata: Metadata = { title: "Conta" };

export default async function AccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const { user } = await requireSession();
  const { id } = await params;
  const page = Math.max(1, Number((await searchParams).page) || 1);
  let account;
  try {
    account = await getAccountWithBalance(db, user.id, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  const [{ accountOptions, categoryOptions }, list] = await Promise.all([loadFormOptions(user.id), listTransactions(db, user.id, { accountId: id, page })]);
  const today = todayIso();

  return (
    <>
      <Link href="/contas" className="mb-3 inline-block text-sm text-muted hover:underline">
        Contas
      </Link>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <InstitutionBadge name={account.institution.name} color={account.institution.color} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{account.name}</h1>
            <p className="text-muted">
              {account.institution.name} · {ACCOUNT_TYPE_LABEL[account.type as AccountTypeValue]} · {account.currency}
              {account.agency ? ` · Ag. ${account.agency}` : ""}
              {account.accountNumber ? ` · ${account.accountNumber}` : ""}
            </p>
          </div>
        </div>
        <AccountActions
          today={today}
          account={{
            id: account.id,
            name: account.name,
            type: account.type as AccountTypeValue,
            agency: account.agency,
            accountNumber: account.accountNumber,
            notes: account.notes,
            currency: account.currency,
            balance: account.balance.toFixed(2).replace(".", ","),
            archived: account.archived,
            transactionCount: account.transactionCount,
          }}
        />
      </div>

      <section className="mb-10 flex flex-wrap items-end gap-x-14 gap-y-4">
        <div>
          <p className="text-sm text-muted">Saldo atual</p>
          <Money value={account.balance} currency={account.currency} className="font-[family-name:var(--font-figure)] text-5xl font-medium tracking-tight" />
        </div>
        <div>
          <p className="text-sm text-muted">Saldo inicial em {formatDate(account.openingDate)}</p>
          <Money value={account.openingBalance} currency={account.currency} className="text-lg" />
        </div>
        {account.notes ? <p className="max-w-md text-sm text-muted">{account.notes}</p> : null}
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Movimentações</h2>
        {!account.archived ? <NewTransactionButton accounts={accountOptions} categories={categoryOptions} today={today} defaultAccountId={account.id} /> : null}
      </div>
      {list.items.length ? (
        <>
          <TransactionTable rows={serializeRows(list.items)} categories={categoryOptions} showAccount={false} />
          <Pagination page={list.page} pages={list.pages} basePath={`/contas/${id}`} params={{}} />
        </>
      ) : (
        <EmptyState icon={ArrowLeftRight} title="Nenhuma movimentação nesta conta">
          <p>Registre entradas, saídas e transferências, ou importe um extrato em CSV em Configurações → Importação.</p>
        </EmptyState>
      )}
    </>
  );
}
