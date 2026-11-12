"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftRight, CreditCard, FileUp, Pencil, Scale, SlidersHorizontal, Trash2, TrendingUp } from "lucide-react";
import { Money, InstitutionBadge } from "@/components/money/money";
import { ConfirmDialog } from "@/components/ui/sheet";
import { formatDate } from "@/lib/dates";
import { deleteTransactionAction } from "../actions";
import { EditTransactionSheet, type CategoryOption, type EditableTransaction } from "./transaction-form";
import { isInvestmentKind, isLinkedKind, KIND_LABEL, LINKED_ORIGIN, type TxKind } from "../domain/rules";

export interface TxRowData {
  id: string;
  kind: TxKind;
  amount: string; // com sinal
  date: string;
  description: string;
  notes: string | null;
  source: string;
  account: { id: string; name: string; currency: string; institution: { name: string; color: string } };
  category: { id: string; name: string; parentName: string | null; color: string | null } | null;
  counterpart: { id: string; name: string } | null;
}

export function TransactionTable({ rows, categories, showAccount = true }: { rows: TxRowData[]; categories: CategoryOption[]; showAccount?: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<EditableTransaction | null>(null);
  const [deleting, setDeleting] = useState<TxRowData | null>(null);
  const [pending, start] = useTransition();

  // Agrupa por dia: leitura de extrato
  const days: { date: string; items: TxRowData[] }[] = [];
  for (const r of rows) {
    const last = days[days.length - 1];
    if (last?.date === r.date) last.items.push(r);
    else days.push({ date: r.date, items: [r] });
  }

  return (
    <>
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        {days.map((d) => (
          <section key={d.date}>
            <h3 className="border-b border-border bg-surface-2/60 px-5 py-1.5 text-xs font-medium text-muted tabular">{formatDate(d.date)}</h3>
            <ul className="divide-y divide-border">
              {d.items.map((r) => (
                <li key={r.id} className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                  <KindMark row={r} />
                  <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-0">
                    <p className="truncate font-medium">{r.description}</p>
                    <p className="truncate text-sm text-muted">
                      {[
                        r.kind === "TRANSFER_OUT" && r.counterpart ? `Para ${r.counterpart.name}` : null,
                        r.kind === "TRANSFER_IN" && r.counterpart ? `De ${r.counterpart.name}` : null,
                        r.kind === "ADJUSTMENT" && r.description !== "Ajuste de saldo" ? "Ajuste de saldo" : null,
                        isLinkedKind(r.kind) && !r.category ? KIND_LABEL[r.kind] : null,
                        r.category ? (r.category.parentName ? `${r.category.parentName} › ${r.category.name}` : r.category.name) : r.kind === "INCOME" || r.kind === "EXPENSE" ? "Sem categoria" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {showAccount ? (
                        <>
                          {r.kind === "ADJUSTMENT" && r.description === "Ajuste de saldo" ? "" : " · "}
                          <Link href={`/contas/${r.account.id}`} className="hover:underline">
                            {r.account.institution.name} {r.account.name}
                          </Link>
                        </>
                      ) : null}
                      {r.source === "IMPORT" ? " · importado" : null}
                    </p>
                  </div>
                  <Money value={r.amount} currency={r.account.currency} signed tone={r.kind === "INCOME" || r.kind === "TRANSFER_IN" || r.kind === "INVESTMENT_INCOME" ? "auto" : "none"} className="ml-[3.25rem] font-medium sm:ml-0" />
                  {isLinkedKind(r.kind) ? (
                    <Link href={LINKED_ORIGIN[r.kind]!.href} className="ml-auto grid h-8 place-items-center rounded-md px-2 text-xs text-muted hover:bg-surface-2 sm:ml-0" title="Gerado em outra tela: altere por lá">
                      {LINKED_ORIGIN[r.kind]!.label}
                    </Link>
                  ) : (
                  <div className="ml-auto flex gap-1 sm:ml-0 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
                      aria-label={`Editar ${r.description}`}
                      onClick={() =>
                        setEditing({
                          id: r.id,
                          kind: r.kind as EditableTransaction["kind"],
                          amountAbs: r.amount.replace("-", "").replace(".", ","),
                          date: r.date,
                          description: r.description,
                          notes: r.notes,
                          categoryId: r.category?.id ?? null,
                          accountName: `${r.account.institution.name} · ${r.account.name}`,
                        })
                      }
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      className="grid size-8 place-items-center rounded-md text-muted hover:bg-negative/10 hover:text-negative"
                      aria-label={`Excluir ${r.description}`}
                      onClick={() => setDeleting(r)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <EditTransactionSheet transaction={editing} categories={categories} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(v) => !v && setDeleting(null)}
        title="Excluir lançamento?"
        description={
          deleting?.kind === "TRANSFER_IN" || deleting?.kind === "TRANSFER_OUT"
            ? "Os dois lados da transferência serão excluídos e os saldos recalculados."
            : "O saldo da conta será recalculado sem este lançamento."
        }
        confirmLabel="Excluir"
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const r = await deleteTransactionAction(deleting!.id);
            if (r.ok) toast.success(r.message ?? "Excluído.");
            else toast.error(r.error);
            setDeleting(null);
            router.refresh();
          })
        }
      />
    </>
  );
}

function KindMark({ row }: { row: TxRowData }) {
  if (row.kind === "CARD_PAYMENT" || row.kind === "DEBT_PAYMENT") {
    const Icon = row.kind === "CARD_PAYMENT" ? CreditCard : Scale;
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted" title={KIND_LABEL[row.kind]}>
        <Icon className="size-4" aria-hidden />
      </span>
    );
  }
  if (isInvestmentKind(row.kind)) {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brass-soft text-brass" title="Investimento">
        <TrendingUp className="size-4" aria-hidden />
      </span>
    );
  }
  if (row.kind === "TRANSFER_IN" || row.kind === "TRANSFER_OUT") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted" title="Transferência">
        <ArrowLeftRight className="size-4" aria-hidden />
      </span>
    );
  }
  if (row.kind === "ADJUSTMENT") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted" title="Ajuste">
        <SlidersHorizontal className="size-4" aria-hidden />
      </span>
    );
  }
  if (row.source === "IMPORT" && !row.category) {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted" title="Importado">
        <FileUp className="size-4" aria-hidden />
      </span>
    );
  }
  const color = row.category?.color ?? "#8aa1a4";
  const letter = (row.category?.parentName ?? row.category?.name ?? row.description).slice(0, 1).toUpperCase();
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold" style={{ background: `${color}26`, color }} aria-hidden>
      {letter}
    </span>
  );
}

export { InstitutionBadge };
