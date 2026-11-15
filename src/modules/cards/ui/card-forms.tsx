"use client";

import { useState, useTransition } from "react";
import { useForm, type FieldValues, type Path, type UseFormSetError } from "react-hook-form";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, CreditCard, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { ServerError } from "@/components/ui/simple-form";
import { formatMoney, parseMoneyInput } from "@/lib/money";
import { BANK_SUGGESTIONS } from "@/modules/accounts/domain/catalog";
import { invoiceLabel, invoiceMonthFor, splitInstallments } from "../domain/cycle";
import { BRAND_LABEL, CARD_BRANDS } from "../schemas";
import { addPurchaseAction, createCardAction, deleteCardAction, deleteInvoicePaymentAction, deletePurchaseAction, payInvoiceAction, setCardArchivedAction, updateCardAction } from "../actions";

type Result = { ok: true; message?: string; data?: unknown } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/** Aplica o resultado de uma Server Action no formulário: toast + erros por campo. */
function useSubmit<T extends FieldValues>(setError: UseFormSetError<T>, onOk: (r: Result & { ok: true }) => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setErr] = useState<string | null>(null);
  const submit = (p: () => Promise<Result>) =>
    start(async () => {
      setErr(null);
      const r = await p();
      if (r.ok) {
        onOk(r);
        router.refresh();
      } else {
        setErr(r.error);
        for (const [k, v] of Object.entries(r.fieldErrors ?? {})) setError(k as Path<T>, { message: v[0] });
      }
    });
  return { pending, error, submit };
}

const NEW = "__new__";

// ---------------------------------------------------------------- Cartão

interface CardValues {
  issuerId: string;
  newIssuerName: string;
  name: string;
  brand: string;
  last4: string;
  limit: string;
  closingDay: string;
  dueDay: string;
}

export function NewCardButton({ banks, label = "Novo cartão", variant = "primary" }: { banks: { id: string; name: string }[]; label?: string; variant?: "primary" | "outline" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <CreditCard />
        {label}
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Novo cartão" description="Guardamos só os 4 últimos dígitos. Nunca informe o número completo, CVV ou senha.">
        {open ? <CardForm banks={banks} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

function CardForm({ banks, onDone, initial }: { banks: { id: string; name: string }[]; onDone: () => void; initial?: CardValues & { id: string } }) {
  const { register, handleSubmit, watch, setError, formState: { errors } } = useForm<CardValues>({
    defaultValues: initial ?? { issuerId: banks[0]?.id ?? NEW, newIssuerName: "", name: "", brand: "MASTERCARD", last4: "", limit: "", closingDay: "", dueDay: "" },
  });
  const { pending, error, submit } = useSubmit(setError, (r) => {
    toast.success(r.message ?? "Salvo.");
    onDone();
  });
  const isNew = !initial && (watch("issuerId") === NEW || banks.length === 0);
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={handleSubmit((v) =>
        submit(() =>
          initial
            ? updateCardAction({ id: initial.id, name: v.name, brand: v.brand, last4: v.last4, limit: v.limit, closingDay: v.closingDay, dueDay: v.dueDay })
            : createCardAction({ ...v, issuerId: isNew ? "" : v.issuerId }),
        ),
      )}
    >
      <ServerError message={error} />
      {!initial ? (
        <>
          {banks.length ? (
            <Field label="Banco emissor" htmlFor="issuerId" error={errors.issuerId?.message}>
              <Select id="issuerId" {...register("issuerId")}>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
                <option value={NEW}>+ Novo banco…</option>
              </Select>
            </Field>
          ) : null}
          {isNew ? (
            <Field label="Nome do banco emissor" htmlFor="newIssuerName" error={errors.newIssuerName?.message ?? errors.issuerId?.message}>
              <Input id="newIssuerName" list="issuer-suggestions" autoComplete="off" placeholder="Ex.: Nubank" {...register("newIssuerName")} />
              <datalist id="issuer-suggestions">
                {BANK_SUGGESTIONS.map((b) => (
                  <option key={b.name} value={b.name} />
                ))}
              </datalist>
            </Field>
          ) : null}
        </>
      ) : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Nome do cartão" htmlFor="card-name" error={errors.name?.message}>
          <Input id="card-name" autoComplete="off" placeholder="Ex.: Nubank Ultravioleta" {...register("name")} />
        </Field>
        <Field label="Bandeira" htmlFor="brand">
          <Select id="brand" {...register("brand")}>
            {CARD_BRANDS.map((b) => (
              <option key={b} value={b}>
                {BRAND_LABEL[b]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Últimos 4 dígitos (opcional)" htmlFor="last4" error={errors.last4?.message}>
          <Input id="last4" inputMode="numeric" maxLength={4} autoComplete="off" placeholder="1234" {...register("last4")} />
        </Field>
        <Field label="Limite total" htmlFor="limit" error={errors.limit?.message}>
          <Input id="limit" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("limit")} />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Dia de fechamento" htmlFor="closingDay" error={errors.closingDay?.message} hint="Compras a partir deste dia vão para a fatura seguinte.">
          <Input id="closingDay" inputMode="numeric" maxLength={2} {...register("closingDay")} />
        </Field>
        <Field label="Dia de vencimento" htmlFor="dueDay" error={errors.dueDay?.message}>
          <Input id="dueDay" inputMode="numeric" maxLength={2} {...register("dueDay")} />
        </Field>
      </div>
      {initial ? <p className="text-sm text-muted">Mudar o dia de fechamento vale para compras novas; as já lançadas continuam nas faturas originais.</p> : null}
      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : initial ? "Salvar" : "Cadastrar cartão"}
        </Button>
      </div>
    </form>
  );
}

export function CardAdminActions({ card, banks }: { card: CardValues & { id: string; archived: boolean; hasData: boolean }; banks: { id: string; name: string }[] }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const run = (p: Promise<Result>, after?: () => void) =>
    start(async () => {
      const r = await p;
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Feito.");
      after?.();
      router.refresh();
    });
  return (
    <>
      <Button variant="ghost" onClick={() => setEdit(true)}>
        <Pencil />
        Editar
      </Button>
      <Button variant="ghost" disabled={pending} onClick={() => run(setCardArchivedAction(card.id, !card.archived))}>
        {card.archived ? <ArchiveRestore /> : <Archive />}
        {card.archived ? "Reativar" : "Arquivar"}
      </Button>
      {!card.hasData ? (
        <Button variant="danger" onClick={() => setConfirm(true)}>
          <Trash2 />
          Excluir
        </Button>
      ) : null}
      <Sheet open={edit} onOpenChange={setEdit} title="Editar cartão">
        {edit ? <CardForm banks={banks} initial={card} onDone={() => setEdit(false)} /> : null}
      </Sheet>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Excluir cartão?" description="O cartão não tem compras e será removido." confirmLabel="Excluir" pending={pending} onConfirm={() => run(deleteCardAction(card.id), () => router.push("/cartoes"))} />
    </>
  );
}

// ---------------------------------------------------------------- Compra

interface PurchaseValues {
  cardId: string;
  description: string;
  date: string;
  amountMode: "TOTAL" | "INSTALLMENT";
  amount: string;
  installments: string;
  categoryId: string;
  notes: string;
}

export interface CardOption {
  id: string;
  name: string;
  closingDay: number;
  dueDay: number;
}
export interface CategoryOpt {
  id: string;
  name: string;
  children: { id: string; name: string }[];
}

export function NewPurchaseButton({ cards, categories, today, defaultCardId, variant = "primary" }: { cards: CardOption[]; categories: CategoryOpt[]; today: string; defaultCardId?: string; variant?: "primary" | "outline" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} disabled={!cards.length} title={!cards.length ? "Cadastre um cartão primeiro" : undefined}>
        <Plus />
        Nova compra
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Nova compra no cartão" description="A compra entra como despesa na data em que foi feita; as parcelas só distribuem o valor nas faturas.">
        {open ? <PurchaseForm cards={cards} categories={categories} today={today} defaultCardId={defaultCardId} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

function PurchaseForm({ cards, categories, today, defaultCardId, onDone }: { cards: CardOption[]; categories: CategoryOpt[]; today: string; defaultCardId?: string; onDone: () => void }) {
  const { register, handleSubmit, watch, setError, reset, formState: { errors } } = useForm<PurchaseValues>({
    defaultValues: { cardId: defaultCardId ?? cards[0]?.id ?? "", description: "", date: today, amountMode: "TOTAL", amount: "", installments: "1", categoryId: "", notes: "" },
  });
  const v = watch();
  const { pending, error, submit } = useSubmit(setError, (r) => {
    const d = r.data as { overLimit?: boolean } | undefined;
    toast.success(r.message ?? "Registrada.");
    if (d?.overLimit) toast.warning("Atenção: esta compra passa do limite disponível do cartão.");
    reset({ ...v, description: "", amount: "", installments: "1", notes: "" });
  });
  const card = cards.find((c) => c.id === v.cardId);
  const n = Math.max(1, Math.min(72, Number(v.installments) || 1));
  const value = parseMoneyInput(v.amount ?? "");
  let preview: string | null = null;
  if (value && value.gt(0) && card && /^\d{4}-\d{2}-\d{2}$/.test(v.date)) {
    const first = invoiceMonthFor(v.date, card.closingDay);
    const name = invoiceLabel(first, card.closingDay, card.dueDay);
    if (v.amountMode === "INSTALLMENT") preview = `${n}× ${formatMoney(value)} = ${formatMoney(value.times(n))} · 1ª parcela na fatura de ${name}`;
    else {
      const parts = splitInstallments(value, n);
      preview = n === 1 ? `Na fatura de ${name}` : `${n}× de ${formatMoney(parts[1]!)}${parts[0]!.equals(parts[1]!) ? "" : ` (1ª ${formatMoney(parts[0]!)})`} · 1ª parcela na fatura de ${name}`;
    }
  }
  return (
    <form noValidate className="grid gap-5" onSubmit={handleSubmit((vals) => submit(() => addPurchaseAction(vals)))}>
      <ServerError message={error} />
      <Field label="Cartão" htmlFor="p-card">
        <Select id="p-card" {...register("cardId")}>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Descrição" htmlFor="p-desc" error={errors.description?.message}>
        <Input id="p-desc" autoComplete="off" autoFocus placeholder="Ex.: Mercado" {...register("description")} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Data da compra" htmlFor="p-date" error={errors.date?.message}>
          <Input id="p-date" type="date" {...register("date")} />
        </Field>
        <Field label="Parcelas" htmlFor="p-inst" error={errors.installments?.message}>
          <Input id="p-inst" inputMode="numeric" maxLength={2} {...register("installments")} />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Informar" htmlFor="p-mode">
          <Select id="p-mode" {...register("amountMode")}>
            <option value="TOTAL">Valor total da compra</option>
            <option value="INSTALLMENT">Valor de cada parcela</option>
          </Select>
        </Field>
        <Field label={v.amountMode === "TOTAL" ? "Valor total" : "Valor da parcela"} htmlFor="p-amount" error={errors.amount?.message}>
          <Input id="p-amount" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("amount")} />
        </Field>
      </div>
      {preview ? <p className="-mt-2 text-sm text-muted tabular">{preview}</p> : null}
      <Field label="Categoria" htmlFor="p-cat" error={errors.categoryId?.message}>
        <Select id="p-cat" {...register("categoryId")}>
          <option value="">Sem categoria</option>
          {categories.map((c) =>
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
      </Field>
      <Field label="Observações (opcional)" htmlFor="p-notes">
        <Textarea id="p-notes" {...register("notes")} />
      </Field>
      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Fechar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Registrar compra"}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- Pagamento de fatura

export function PayInvoiceButton({
  cardId,
  invoiceMonth,
  invoiceName,
  remaining,
  accounts,
  today,
}: {
  cardId: string;
  invoiceMonth: string;
  invoiceName: string;
  remaining: string; // "123,45"
  accounts: { id: string; label: string }[];
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, setError, formState: { errors } } = useForm({ defaultValues: { amount: remaining, date: today, accountId: accounts[0]?.id ?? "" } });
  const { pending, error, submit } = useSubmit(setError, (r) => {
    toast.success(r.message ?? "Pago.");
    setOpen(false);
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Wallet />
        Pagar fatura
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title={`Pagar fatura de ${invoiceName}`} description="O pagamento sai da conta escolhida mas não conta como despesa: as compras já foram contadas.">
        <form noValidate className="grid gap-5" onSubmit={handleSubmit((v) => submit(() => payInvoiceAction({ cardId, invoiceMonth, ...v })))}>
          <ServerError message={error} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Valor pago" htmlFor="pay-amount" error={errors.amount?.message} hint="Pode ser parcial.">
              <Input id="pay-amount" inputMode="decimal" {...register("amount")} />
            </Field>
            <Field label="Data" htmlFor="pay-date" error={errors.date?.message}>
              <Input id="pay-date" type="date" {...register("date")} />
            </Field>
          </div>
          <Field label="Pago com a conta" htmlFor="pay-account">
            <Select id="pay-account" {...register("accountId")}>
              <option value="">Não movimentar conta</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Registrando…" : "Registrar pagamento"}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

export function DeleteRowButton({ kind, id, label }: { kind: "purchase" | "payment"; id: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-negative/10 hover:text-negative" aria-label={`Excluir ${label}`}>
        <Trash2 className="size-4" />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={kind === "purchase" ? "Excluir compra?" : "Excluir pagamento?"}
        description={kind === "purchase" ? `${label}. Todas as parcelas saem das faturas e a despesa deixa de contar.` : `${label}. Se saiu de uma conta, o valor volta para o saldo dela.`}
        confirmLabel="Excluir"
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const r = kind === "purchase" ? await deletePurchaseAction(id) : await deleteInvoicePaymentAction(id);
            setOpen(false);
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Excluído.");
            router.refresh();
          })
        }
      />
    </>
  );
}
