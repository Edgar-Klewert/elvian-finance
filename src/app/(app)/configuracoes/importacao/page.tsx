import type { Metadata } from "next";
import Link from "next/link";
import { FileUp } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/modules/auth";
import { loadFormOptions } from "@/modules/transactions/page-data";
import { ImportWizard } from "@/modules/transactions/ui/import-wizard";
import { UndoImportButton } from "@/modules/transactions/ui/import-history";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata: Metadata = { title: "Importação" };

const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default async function ImportPage() {
  const { user } = await requireSession();
  const { accountOptions } = await loadFormOptions(user.id);
  const batches = await db.importBatch.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 15,
    include: { account: { select: { name: true } }, _count: { select: { transactions: { where: { deletedAt: null } } } } },
  });

  return (
    <>
      <Link href="/configuracoes" className="mb-2 inline-block text-sm text-muted hover:underline">
        Configurações
      </Link>
      <PageHeader title="Importar extrato (CSV)" description="Veja cada linha antes de gravar: novas, duplicadas e com erro." />
      {accountOptions.length === 0 ? (
        <EmptyState icon={FileUp} title="Cadastre uma conta primeiro" action={{ href: "/contas", label: "Ir para Contas" }}>
          <p>A importação grava os lançamentos numa conta existente.</p>
        </EmptyState>
      ) : (
        <ImportWizard accounts={accountOptions} />
      )}

      {batches.length ? (
        <section className="mt-10">
          <h2 className="mb-3 font-semibold">Importações recentes</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-4 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{b.filename}</p>
                  <p className="text-muted tabular">
                    {fmt.format(b.createdAt)} · {b.account.name} · {b.importedRows} importada(s), {b.skippedRows} pulada(s)
                    {b._count.transactions === 0 ? " · desfeita" : ""}
                  </p>
                </div>
                <UndoImportButton batchId={b.id} disabled={b._count.transactions === 0} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
