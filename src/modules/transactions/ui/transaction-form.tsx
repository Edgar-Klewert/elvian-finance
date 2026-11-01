"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/ui/form-message";
import { cn } from "@/lib/utils";
import { transactionInputSchema, transactionUpdateSchema } from "../schemas";
import { createTransactionAction, updateTransactionAction } from "../actions";

export interface AccountOption {
  id: string;
  name: string;
  currency: string;
  institutionName: string;
}
export interface CategoryOption {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  children: { id: string; name: string }[];
}
type FormKind = "EXPENSE" | "INCOME" | "TRANSFER" | "ADJUSTMENT";

export interface EditableTransaction {
  id: string;
  kind: "INCOME" | "EXPENSE" | "TRANSFER_OUT" | "TRANSFER_IN" | "ADJUSTMENT";
  amountAbs: string; // "1234,56"
  date: string;
  description: string;
  notes: string | null;
  categoryId: string | null;
  accountName: string;
}

interface FormValues {
  accountId: string;
  toAccountId: string;
  amount: string;
  date: string;
  description: string;
  categoryId: string;
  direction: "UP" | "DOWN";
  notes: string;
}

const KINDS: { kind: FormKind; label: string; icon: typeof ArrowUpRight }[] = [
  { kind: "EXPENSE", label: "Saída", icon: ArrowUpRight },
  { kind: "INCOME", label: "Entrada", icon: ArrowDownLeft },
  { kind: "TRANSFER", label: "Transferência", icon: ArrowLeftRight },
  { kind: "ADJUSTMENT", label: "Ajuste", icon: SlidersHorizontal },
];

export function NewTransactionButton(props: {
  accounts: AccountOption[];
  categories: CategoryOption[];
  today: string;
  defaultAccountId?: string;
  initialKind?: FormKind;
  label?: string;
  variant?: "primary" | "outline";
}) {
  const [open, setOpen] = useState(false);
  const disabled = props.accounts.length === 0;
  return (
    <>
      <Button variant={props.variant ?? "primary"} onClick={() => setOpen(true)} disabled={disabled} title={disabled ? "Cadastre uma conta primeiro" : undefined}>
        <Plus />
        {props.label ?? "Novo lançamento"}
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Novo lançamento">
        {open ? <TransactionForm {...props} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

export function EditTransactionSheet({
  transaction,
  categories,
  onClose,
}: {
  transaction: EditableTransaction | null;
  categories: CategoryOption[];
  onClose: () => void;
}) {
  return (
    <Sheet open={!!transaction} onOpenChange={(v) => !v && onClose()} title="Editar lançamento" description={transaction?.accountName}>
      {transaction ? <EditForm tx={transaction} categories={categories} onDone={onClose} /> : null}
    </Sheet>
  );
}

function CategorySelect({ categories, kind, ...props }: { categories: CategoryOption[]; kind: "INCOME" | "EXPENSE" } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Select {...props}>
      <option value="">Sem categoria</option>
      {categories
        .filter((c) => c.kind === kind)
        .map((c) =>
          c.children.length ? (
            <optgroup key={c.id} label={c.name}>
              <option value={c.id}>{c.name} (geral)</option>
              {c.children.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </optgroup>
          ) : (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ),
        )}
    </Select>
  );
}

function TransactionForm({
  accounts,
  categories,
  today,
  defaultAccountId,
  initialKind = "EXPENSE",
  onDone,
}: {
  accounts: AccountOption[];
  categories: CategoryOption[];
  today: string;
  defaultAccountId?: string;
  initialKind?: FormKind;
  onDone: () => void;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<FormKind>(initialKind);
  const [pending, start] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const firstId = defaultAccountId ?? accounts[0]?.id ?? "";
  const { register, handleSubmit, setError, clearErrors, watch, reset, formState: { errors } } = useForm<FormValues>({
    defaultValues: {
      accountId: firstId,
      toAccountId: accounts.find((a) => a.id !== firstId)?.id ?? "",
      amount: "",
      date: today,
      description: "",
      categoryId: "",
      direction: "UP",
      notes: "",
    },
  });
  const accountId = watch("accountId");

  const onSubmit = handleSubmit((v) => {
    setServerError(null);
    clearErrors();
    const payload = {
      kind,
      accountId: v.accountId,
      date: v.date,
      description: v.description || (kind === "ADJUSTMENT" ? "Ajuste de saldo" : ""),
      amount: v.amount,
      notes: v.notes,
      ...(kind === "INCOME" || kind === "EXPENSE" ? { categoryId: v.categoryId } : {}),
      ...(kind === "TRANSFER" ? { toAccountId: v.toAccountId } : {}),
      ...(kind === "ADJUSTMENT" ? { direction: v.direction } : {}),
    };
    const parsed = transactionInputSchema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) setError(issue.path[0] as keyof FormValues, { message: issue.message });
      return;
    }
    start(async () => {
      const r = await createTransactionAction(payload);
      if (r.ok) {
        toast.success(r.message ?? "Lançamento registrado.");
        router.refresh();
        // Mantém o formulário aberto para lançar vários seguidos
        reset({ ...v, amount: "", description: "", notes: "" });
      } else {
        setServerError(r.error);
        for (const [k, msgs] of Object.entries(r.fieldErrors ?? {})) setError(k as keyof FormValues, { message: msgs[0] });
      }
    });
  });

  const currency = accounts.find((a) => a.id === accountId)?.currency ?? "BRL";

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <div role="tablist" aria-label="Tipo de lançamento" className="grid grid-cols-4 gap-1 rounded-md bg-surface-2 p-1">
        {KINDS.map(({ kind: k, label, icon: Icon }) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-[5px] text-sm font-medium text-muted transition-colors",
              kind === k && "bg-surface text-foreground shadow-sm",
            )}
          >
            <Icon className="size-4" aria-hidden />
            <span className="hidden sm:inline">{label}</span>
            <span className="sm:hidden">{label.slice(0, 5)}</span>
          </button>
        ))}
      </div>

      {serverError ? <FormMessage tone="error">{serverError}</FormMessage> : null}

      <Field label={kind === "TRANSFER" ? "De (conta de origem)" : "Conta"} htmlFor="accountId" error={errors.accountId?.message}>
        <Select id="accountId" {...register("accountId")}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.institutionName} · {a.name}
              {a.currency !== "BRL" ? ` (${a.currency})` : ""}
            </option>
          ))}
        </Select>
      </Field>

      {kind === "TRANSFER" ? (
        <Field label="Para (conta de destino)" htmlFor="toAccountId" error={errors.toAccountId?.message}>
          <Select id="toAccountId" {...register("toAccountId")}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id} disabled={a.id === accountId}>
                {a.institutionName} · {a.name}
                {a.currency !== "BRL" ? ` (${a.currency})` : ""}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={`Valor (${currency})`} htmlFor="amount" error={errors.amount?.message}>
          <Input id="amount" inputMode="decimal" autoComplete="off" placeholder="0,00" autoFocus {...register("amount")} aria-invalid={!!errors.amount} />
        </Field>
        <Field label="Data" htmlFor="date" error={errors.date?.message}>
          <Input id="date" type="date" {...register("date")} />
        </Field>
      </div>

      {kind === "ADJUSTMENT" ? (
        <Field label="Sentido do ajuste" htmlFor="direction" hint="Para informar o saldo exato do banco, use “Ajustar saldo” na página da conta.">
          <Select id="direction" {...register("direction")}>
            <option value="UP">Aumentar o saldo</option>
            <option value="DOWN">Diminuir o saldo</option>
          </Select>
        </Field>
      ) : null}

      <Field label="Descrição" htmlFor="description" error={errors.description?.message}>
        <Input id="description" autoComplete="off" placeholder={kind === "EXPENSE" ? "Ex.: Mercado" : kind === "INCOME" ? "Ex.: Salário" : kind === "TRANSFER" ? "Ex.: Reserva de emergência" : "Ajuste de saldo"} {...register("description")} aria-invalid={!!errors.description} />
      </Field>

      {kind === "INCOME" || kind === "EXPENSE" ? (
        <Field label="Categoria" htmlFor="categoryId" error={errors.categoryId?.message}>
          <CategorySelect id="categoryId" categories={categories} kind={kind} {...register("categoryId")} />
        </Field>
      ) : null}

      <Field label="Observações (opcional)" htmlFor="notes" error={errors.notes?.message}>
        <Textarea id="notes" {...register("notes")} />
      </Field>

      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Fechar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Registrar"}
        </Button>
      </div>
    </form>
  );
}

function EditForm({ tx, categories, onDone }: { tx: EditableTransaction; categories: CategoryOption[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors } } = useForm({
    defaultValues: { amount: tx.amountAbs, date: tx.date, description: tx.description, categoryId: tx.categoryId ?? "", notes: tx.notes ?? "" },
  });
  const isTransfer = tx.kind === "TRANSFER_IN" || tx.kind === "TRANSFER_OUT";
  const catKind = tx.kind === "INCOME" || tx.kind === "EXPENSE" ? tx.kind : null;

  const onSubmit = handleSubmit((v) => {
    setServerError(null);
    const payload = { id: tx.id, ...v };
    const parsed = transactionUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) setError(issue.path[0] as "amount", { message: issue.message });
      return;
    }
    start(async () => {
      const r = await updateTransactionAction(payload);
      if (r.ok) {
        toast.success(r.message ?? "Atualizado.");
        onDone();
        router.refresh();
      } else setServerError(r.error);
    });
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {serverError ? <FormMessage tone="error">{serverError}</FormMessage> : null}
      {isTransfer ? <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">Esta é uma transferência: as alterações valem para os dois lados.</p> : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Valor" htmlFor="e-amount" error={errors.amount?.message}>
          <Input id="e-amount" inputMode="decimal" {...register("amount")} />
        </Field>
        <Field label="Data" htmlFor="e-date" error={errors.date?.message}>
          <Input id="e-date" type="date" {...register("date")} />
        </Field>
      </div>
      <Field label="Descrição" htmlFor="e-description" error={errors.description?.message}>
        <Input id="e-description" {...register("description")} />
      </Field>
      {catKind ? (
        <Field label="Categoria" htmlFor="e-category">
          <CategorySelect id="e-category" categories={categories} kind={catKind} {...register("categoryId")} />
        </Field>
      ) : null}
      <Field label="Observações" htmlFor="e-notes">
        <Textarea id="e-notes" {...register("notes")} />
      </Field>
      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}
