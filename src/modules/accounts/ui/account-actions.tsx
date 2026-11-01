"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Pencil, Scale, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/ui/form-message";
import { adjustBalanceSchema, accountUpdateSchema } from "../schemas";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL } from "../domain/catalog";
import { adjustBalanceAction, deleteAccountAction, setAccountArchivedAction, updateAccountAction } from "../actions";
import type { z } from "zod";

interface AccountData {
  id: string;
  name: string;
  type: (typeof ACCOUNT_TYPES)[number];
  agency: string | null;
  accountNumber: string | null;
  notes: string | null;
  currency: string;
  balance: string; // "1234,56"
  archived: boolean;
  transactionCount: number;
}

export function AccountActions({ account, today }: { account: AccountData; today: string }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"adjust" | "edit" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();

  const run = (p: Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await p;
      if (r.ok) {
        toast.success(r.message ?? "Feito.");
        after?.();
        router.refresh();
      } else toast.error(r.error);
    });

  return (
    <div className="flex flex-wrap gap-2">
      {!account.archived ? (
        <Button variant="outline" onClick={() => setSheet("adjust")}>
          <Scale />
          Ajustar saldo
        </Button>
      ) : null}
      <Button variant="ghost" onClick={() => setSheet("edit")}>
        <Pencil />
        Editar
      </Button>
      <Button variant="ghost" disabled={pending} onClick={() => run(setAccountArchivedAction(account.id, !account.archived))}>
        {account.archived ? <ArchiveRestore /> : <Archive />}
        {account.archived ? "Reativar" : "Arquivar"}
      </Button>
      {account.transactionCount === 0 ? (
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 />
          Excluir
        </Button>
      ) : null}

      <Sheet open={sheet === "adjust"} onOpenChange={(v) => !v && setSheet(null)} title="Ajustar saldo" description="Informe o saldo que aparece no banco. Será lançado um ajuste só com a diferença.">
        {sheet === "adjust" ? <AdjustForm account={account} today={today} onDone={() => setSheet(null)} /> : null}
      </Sheet>
      <Sheet open={sheet === "edit"} onOpenChange={(v) => !v && setSheet(null)} title="Editar conta" description="Saldo inicial e moeda não mudam depois de criada a conta, para preservar o histórico.">
        {sheet === "edit" ? <EditForm account={account} onDone={() => setSheet(null)} /> : null}
      </Sheet>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Excluir conta?"
        description="A conta não tem movimentações e será removida definitivamente."
        confirmLabel="Excluir conta"
        pending={pending}
        onConfirm={() => run(deleteAccountAction(account.id), () => router.push("/contas"))}
      />
    </div>
  );
}

function AdjustForm({ account, today, onDone }: { account: AccountData; today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setErr] = useState<string | null>(null);
  const { register, handleSubmit, getValues, formState: { errors } } = useForm<z.input<typeof adjustBalanceSchema>, unknown, z.output<typeof adjustBalanceSchema>>({
    resolver: zodResolver(adjustBalanceSchema),
    defaultValues: { accountId: account.id, informedBalance: account.balance, date: today },
  });
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={handleSubmit(() =>
        start(async () => {
          const r = await adjustBalanceAction(getValues());
          if (!r.ok) return setErr(r.error);
          toast.success(r.data.created ? `Ajuste de ${r.data.delta.replace(".", ",")} lançado.` : "O saldo já estava correto — nada foi lançado.");
          onDone();
          router.refresh();
        }),
      )}
    >
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <input type="hidden" {...register("accountId")} />
      <Field label={`Saldo no banco (${account.currency})`} htmlFor="informedBalance" error={errors.informedBalance?.message}>
        <Input id="informedBalance" inputMode="decimal" autoFocus {...register("informedBalance")} />
      </Field>
      <Field label="Em qual data" htmlFor="adj-date" error={errors.date?.message} hint="O saldo calculado é comparado até esta data.">
        <Input id="adj-date" type="date" {...register("date")} />
      </Field>
      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Ajustando…" : "Ajustar"}
        </Button>
      </div>
    </form>
  );
}

function EditForm({ account, onDone }: { account: AccountData; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setErr] = useState<string | null>(null);
  const { register, handleSubmit, getValues, formState: { errors } } = useForm<z.input<typeof accountUpdateSchema>, unknown, z.output<typeof accountUpdateSchema>>({
    resolver: zodResolver(accountUpdateSchema),
    defaultValues: { id: account.id, name: account.name, type: account.type, agency: account.agency ?? "", accountNumber: account.accountNumber ?? "", notes: account.notes ?? "" },
  });
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={handleSubmit(() =>
        start(async () => {
          const r = await updateAccountAction(getValues());
          if (!r.ok) return setErr(r.error);
          toast.success(r.message ?? "Salvo.");
          onDone();
          router.refresh();
        }),
      )}
    >
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <input type="hidden" {...register("id")} />
      <Field label="Nome" htmlFor="edit-name" error={errors.name?.message}>
        <Input id="edit-name" {...register("name")} />
      </Field>
      <Field label="Tipo" htmlFor="edit-type">
        <Select id="edit-type" {...register("type")}>
          {ACCOUNT_TYPES.map((t) => (
            <option key={t} value={t}>
              {ACCOUNT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Agência" htmlFor="edit-agency" error={errors.agency?.message}>
          <Input id="edit-agency" {...register("agency")} />
        </Field>
        <Field label="Identificação" htmlFor="edit-number" error={errors.accountNumber?.message}>
          <Input id="edit-number" {...register("accountNumber")} />
        </Field>
      </div>
      <Field label="Observações" htmlFor="edit-notes">
        <Textarea id="edit-notes" {...register("notes")} />
      </Field>
      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}
