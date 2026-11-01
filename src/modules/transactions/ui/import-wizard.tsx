"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, FileUp, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { FormMessage } from "@/components/ui/form-message";
import { Money } from "@/components/money/money";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { commitImportAction, previewImportAction } from "../actions";
import type { AccountOption } from "./transaction-form";

type Preview = Awaited<ReturnType<typeof previewImportAction>> extends infer R ? (R extends { ok: true; data: infer D } ? D : never) : never;

const STATUS = {
  new: { label: "Nova", icon: CheckCircle2, cls: "text-positive" },
  duplicate: { label: "Duplicada", icon: Copy, cls: "text-muted" },
  error: { label: "Com erro", icon: XCircle, cls: "text-negative" },
} as const;

export function ImportWizard({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "new" | "duplicate" | "error">("all");
  const [pending, start] = useTransition();

  const formData = () => {
    const f = fileRef.current?.files?.[0];
    const fd = new FormData();
    if (f) fd.set("file", f);
    fd.set("accountId", accountId);
    return fd;
  };

  const doPreview = () =>
    start(async () => {
      setError(null);
      const r = await previewImportAction(formData());
      if (r.ok) {
        setPreview(r.data);
        setFilter("all");
      } else {
        setPreview(null);
        setError(r.error);
      }
    });

  const doCommit = () =>
    start(async () => {
      const r = await commitImportAction(formData());
      if (r.ok) {
        toast.success(`${r.data.imported} lançamento(s) importado(s).`);
        setPreview(null);
        if (fileRef.current) fileRef.current.value = "";
        router.push(`/contas/${accountId}`);
      } else setError(r.error);
    });

  const rows = preview?.rows.filter((r) => filter === "all" || r.status === filter) ?? [];

  return (
    <div className="grid gap-6">
      <section className="grid gap-5 rounded-lg border border-border bg-surface p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Conta de destino" htmlFor="imp-account">
          <Select
            id="imp-account"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value);
              setPreview(null);
            }}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.institutionName} · {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Arquivo .csv" htmlFor="imp-file">
          <input
            ref={fileRef}
            id="imp-file"
            type="file"
            accept=".csv,text/csv,.txt"
            onChange={() => setPreview(null)}
            className="h-10 w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm file:mr-3 file:rounded file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm file:text-foreground"
          />
        </Field>
        <Button onClick={doPreview} disabled={pending || !accountId}>
          <FileUp />
          {pending && !preview ? "Lendo…" : "Pré-visualizar"}
        </Button>
      </section>

      {error ? <FormMessage tone="error">{error}</FormMessage> : null}

      {preview ? (
        <section className="rounded-lg border border-border bg-surface">
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-4">
            <div role="tablist" aria-label="Filtrar linhas" className="flex flex-wrap gap-1">
              {(
                [
                  ["all", `Todas (${preview.counts.total})`],
                  ["new", `Novas (${preview.counts.new})`],
                  ["duplicate", `Duplicadas (${preview.counts.duplicate})`],
                  ["error", `Com erro (${preview.counts.error})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={cn("h-8 rounded-md px-3 text-sm text-muted hover:bg-surface-2", filter === k && "bg-surface-2 font-medium text-foreground")}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button onClick={doCommit} disabled={pending || preview.counts.new === 0}>
              {pending ? "Importando…" : `Importar ${preview.counts.new} lançamento${preview.counts.new === 1 ? "" : "s"}`}
            </Button>
          </header>
          {preview.counts.new === 0 ? (
            <p className="flex items-center gap-2 px-5 py-3 text-sm text-muted">
              <AlertTriangle className="size-4" /> Nenhuma linha nova para importar.
            </p>
          ) : null}
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-2 text-left text-muted">
                <tr>
                  <th className="px-5 py-2 font-medium">Linha</th>
                  <th className="px-2 py-2 font-medium">Situação</th>
                  <th className="px-2 py-2 font-medium">Data</th>
                  <th className="px-2 py-2 font-medium">Descrição</th>
                  <th className="px-2 py-2 text-right font-medium">Valor</th>
                  <th className="px-5 py-2 font-medium">Observações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const s = STATUS[r.status];
                  return (
                    <tr key={r.line} className="border-t border-border align-top">
                      <td className="px-5 py-2 text-muted tabular">{r.line}</td>
                      <td className={cn("px-2 py-2", s.cls)}>
                        <span className="flex items-center gap-1.5 whitespace-nowrap">
                          <s.icon className="size-4" aria-hidden /> {s.label}
                        </span>
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap tabular">{r.date ? formatDate(r.date) : "—"}</td>
                      <td className="px-2 py-2">
                        {r.description || "—"}
                        {r.categoryName ? <span className="block text-xs text-muted">{r.categoryName}</span> : null}
                      </td>
                      <td className="px-2 py-2 text-right">{r.amount ? <Money value={r.amount} currency={preview.account.currency} signed /> : "—"}</td>
                      <td className="px-5 py-2 text-muted">{r.messages.join(" · ")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="rounded-lg border border-dashed border-border p-5 text-sm text-muted">
        <h2 className="mb-2 font-semibold text-foreground">Formato do arquivo</h2>
        <p className="max-w-[70ch]">
          A primeira linha deve ter os nomes das colunas <strong className="text-foreground">data</strong>, <strong className="text-foreground">descrição</strong> e{" "}
          <strong className="text-foreground">valor</strong> (aceito variações como “Histórico” e “Valor (R$)”). A coluna <strong className="text-foreground">categoria</strong> é opcional. Valores negativos
          viram saídas; positivos, entradas. Separador “;” ou “,”; datas como 31/12/2026 ou 2026-12-31.
        </p>
        <pre className="mt-3 overflow-x-auto rounded-md bg-surface-2 p-3 text-foreground">{`data;descrição;valor;categoria
05/11/2026;Salário [DEMO];5.000,00;Salário
06/11/2026;Mercado [DEMO];-245,90;Alimentação`}</pre>
        <p className="mt-3">
          Linhas já importadas antes são reconhecidas e puladas. Dá para desfazer uma importação inteira pelo histórico abaixo. Ver também{" "}
          <Link href="/movimentacoes" className="underline">
            Movimentações
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
