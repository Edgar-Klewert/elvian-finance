"use client";

import { useState, useTransition } from "react";
import {
  useForm,
  type FieldValues,
  type Path,
  type UseFormSetError,
} from "react-hook-form";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  HandCoins,
  Pencil,
  Plus,
  Scale,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { ServerError } from "@/components/ui/simple-form";
import { formatMoney, parseMoneyInput } from "@/lib/money";
import { DEBT_TYPES, DEBT_TYPE_LABEL, suggestSplit } from "../domain/debt";
import {
  addDebtPaymentAction,
  adjustDebtAction,
  createDebtAction,
  deleteDebtAction,
  deleteDebtEntryAction,
  setDebtArchivedAction,
  updateDebtAction,
} from "../actions";

type Result =
  | { ok: true; message?: string; data?: unknown }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

function useSubmit<T extends FieldValues>(
  setError: UseFormSetError<T>,
  onOk: (r: Result & { ok: true }) => void,
) {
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
        for (const [k, v] of Object.entries(r.fieldErrors ?? {}))
          setError(k as Path<T>, { message: v[0] });
      }
    });
  return { pending, error, submit };
}

// ---------------------------------------------------------------- Nova dívida

interface DebtValues {
  name: string;
  creditor: string;
  type: string;
  originalAmount: string;
  currentBalance: string;
  balanceDate: string;
  monthlyRate: string;
  totalInstallments: string;
  paidInstallments: string;
  installmentAmount: string;
  dueDay: string;
  firstDueDate: string;
  contractDate: string;
  notes: string;
}

export function NewDebtButton({
  today,
  label = "Nova dívida",
}: {
  today: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    watch,
    formState: { errors },
  } = useForm<DebtValues>({
    defaultValues: {
      name: "",
      creditor: "",
      type: "PERSONAL",
      originalAmount: "",
      currentBalance: "",
      balanceDate: today,
      monthlyRate: "",
      totalInstallments: "",
      paidInstallments: "",
      installmentAmount: "",
      dueDay: "",
      firstDueDate: "",
      contractDate: "",
      notes: "",
    },
  });
  const v = watch();
  const personal = v.type === "PERSONAL";
  // Sugestão do valor da parcela: total ÷ número de parcelas
  const total = parseMoneyInput(v.originalAmount ?? "");
  const n = Number(v.totalInstallments);
  const perSuggestion =
    total && total.gt(0) && Number.isInteger(n) && n > 0
      ? formatMoney(total.div(n))
      : null;
  const { pending, error, submit } = useSubmit(setError, (r) => {
    toast.success(r.message ?? "Cadastrada.");
    setOpen(false);
    reset();
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        {label}
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Nova dívida"
        description="Com uma pessoa, empréstimo, financiamento ou parcelamento. O saldo devedor e as parcelas passam a ser acompanhados pelos pagamentos."
        wide
      >
        <form
          noValidate
          className="grid gap-5"
          onSubmit={handleSubmit((vals) =>
            submit(() =>
              createDebtAction(
                personal
                  ? {
                      ...vals,
                      currentBalance: "",
                      balanceDate: today,
                      monthlyRate: "",
                      contractDate: "",
                    }
                  : vals,
              ),
            ),
          )}
        >
          <ServerError message={error} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Tipo" htmlFor="d-type">
              <Select id="d-type" {...register("type")}>
                {DEBT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DEBT_TYPE_LABEL[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={personal ? "Para quem você deve" : "Instituição credora"}
              htmlFor="d-creditor"
              error={errors.creditor?.message}
            >
              <Input
                id="d-creditor"
                placeholder={personal ? "Nome da pessoa" : "Ex.: Banco X, loja"}
                {...register("creditor")}
              />
            </Field>
          </div>
          <Field
            label="Nome da dívida"
            htmlFor="d-name"
            error={errors.name?.message}
          >
            <Input
              id="d-name"
              placeholder={
                personal
                  ? "Ex.: Empréstimo para o notebook"
                  : "Ex.: Financiamento do carro"
              }
              {...register("name")}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field
              label={personal ? "Valor total" : "Valor inicial (contratado)"}
              htmlFor="d-orig"
              error={errors.originalAmount?.message}
            >
              <Input
                id="d-orig"
                inputMode="decimal"
                placeholder="0,00"
                {...register("originalAmount")}
              />
            </Field>
            <Field
              label="Quantidade de parcelas"
              htmlFor="d-total"
              error={errors.totalInstallments?.message}
            >
              <Input
                id="d-total"
                inputMode="numeric"
                placeholder={personal ? "1" : ""}
                {...register("totalInstallments")}
              />
            </Field>
            <Field
              label="Valor da parcela"
              htmlFor="d-inst"
              error={errors.installmentAmount?.message}
              hint={perSuggestion ? `Vazio = ${perSuggestion}` : undefined}
            >
              <Input
                id="d-inst"
                inputMode="decimal"
                placeholder="0,00"
                {...register("installmentAmount")}
              />
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label="1ª parcela vence em"
              htmlFor="d-first"
              error={errors.firstDueDate?.message}
              hint="As seguintes vencem no mesmo dia dos meses seguintes."
            >
              <Input id="d-first" type="date" {...register("firstDueDate")} />
            </Field>
            <Field
              label="Parcelas já pagas"
              htmlFor="d-paid"
              error={errors.paidInstallments?.message}
            >
              <Input
                id="d-paid"
                inputMode="numeric"
                placeholder="0"
                {...register("paidInstallments")}
              />
            </Field>
          </div>
          {personal ? null : (
            <>
              <div className="grid gap-5 sm:grid-cols-3">
                <Field
                  label="Saldo devedor atual"
                  htmlFor="d-bal"
                  error={errors.currentBalance?.message}
                  hint="Vazio = total menos as parcelas pagas."
                >
                  <Input
                    id="d-bal"
                    inputMode="decimal"
                    placeholder="0,00"
                    {...register("currentBalance")}
                  />
                </Field>
                <Field
                  label="Em qual data"
                  htmlFor="d-baldate"
                  error={errors.balanceDate?.message}
                >
                  <Input
                    id="d-baldate"
                    type="date"
                    {...register("balanceDate")}
                  />
                </Field>
                <Field
                  label="Juros ao mês (%)"
                  htmlFor="d-rate"
                  error={errors.monthlyRate?.message}
                  hint="Separa juros de amortização."
                >
                  <Input
                    id="d-rate"
                    inputMode="decimal"
                    placeholder="Ex.: 1,99"
                    {...register("monthlyRate")}
                  />
                </Field>
              </div>
              <Field
                label="Data de contratação (opcional)"
                htmlFor="d-contract"
              >
                <Input
                  id="d-contract"
                  type="date"
                  {...register("contractDate")}
                />
              </Field>
            </>
          )}
          <Field label="Observações" htmlFor="d-notes">
            <Textarea id="d-notes" {...register("notes")} />
          </Field>
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Cadastrar dívida"}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- Pagamento

export function DebtPaymentButton({
  debtId,
  balance,
  monthlyRate,
  installmentAmount,
  accounts,
  today,
}: {
  debtId: string;
  balance: string;
  monthlyRate: string | null;
  installmentAmount: string | null;
  accounts: { id: string; label: string }[];
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm({
    defaultValues: {
      date: today,
      amount: installmentAmount ?? "",
      interest: "",
      countsInstallment: true,
      accountId: accounts[0]?.id ?? "",
      notes: "",
    },
  });
  const v = watch();
  const { pending, error, submit } = useSubmit(setError, (r) => {
    const d = r.data as { interest: string; principal: string };
    toast.success(
      `Registrado: juros ${formatMoney(d.interest)}, amortização ${formatMoney(d.principal)}.`,
    );
    setOpen(false);
  });
  const amount = parseMoneyInput(v.amount ?? "");
  const suggestion =
    amount && amount.gt(0) ? suggestSplit(balance, monthlyRate, amount) : null;
  const interest = v.interest
    ? parseMoneyInput(v.interest)
    : suggestion?.interest;
  const principal = amount && interest ? amount.minus(interest) : null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <HandCoins />
        Registrar pagamento
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Registrar pagamento"
        description="Juros e encargos contam como despesa; a amortização só reduz o saldo devedor."
      >
        <form
          noValidate
          className="grid gap-5"
          onSubmit={handleSubmit((vals) =>
            submit(() => addDebtPaymentAction({ debtId, ...vals })),
          )}
        >
          <ServerError message={error} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label="Valor pago"
              htmlFor="dp-amount"
              error={errors.amount?.message}
            >
              <Input
                id="dp-amount"
                inputMode="decimal"
                autoFocus
                {...register("amount")}
              />
            </Field>
            <Field label="Data" htmlFor="dp-date" error={errors.date?.message}>
              <Input id="dp-date" type="date" {...register("date")} />
            </Field>
          </div>
          <Field
            label="Juros e encargos"
            htmlFor="dp-interest"
            error={errors.interest?.message}
            hint={
              suggestion
                ? `Sugestão pela taxa: ${formatMoney(suggestion.interest)}. Deixe vazio para usar a sugestão, ou informe o valor do boleto.`
                : "Deixe vazio se não houver taxa cadastrada (tudo amortiza)."
            }
          >
            <div className="flex gap-2">
              <Input
                id="dp-interest"
                inputMode="decimal"
                placeholder={
                  suggestion
                    ? suggestion.interest.toFixed(2).replace(".", ",")
                    : "0,00"
                }
                {...register("interest")}
              />
              {suggestion ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setValue(
                      "interest",
                      suggestion.interest.toFixed(2).replace(".", ","),
                    )
                  }
                >
                  Usar sugestão
                </Button>
              ) : null}
            </div>
          </Field>
          {principal ? (
            <p className="-mt-2 text-sm text-muted tabular">
              Amortização:{" "}
              <span className="text-foreground">{formatMoney(principal)}</span>{" "}
              · saldo depois:{" "}
              {formatMoney(parseMoneyInput(balance)!.minus(principal))}
            </p>
          ) : null}
          <Field label="Pago com a conta" htmlFor="dp-account">
            <Select id="dp-account" {...register("accountId")}>
              <option value="">Não movimentar conta</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--brass)]"
              {...register("countsInstallment")}
            />
            Conta como uma parcela paga
          </label>
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Registrando…" : "Registrar"}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- Ajuste, edição, arquivo

export function DebtAdminActions({
  debt,
  today,
}: {
  debt: {
    id: string;
    name: string;
    creditor: string;
    monthlyRate: string;
    totalInstallments: string;
    installmentAmount: string;
    dueDay: string;
    firstDueDate: string;
    notes: string;
    balance: string;
    archived: boolean;
    hasEntries: boolean;
  };
  today: string;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"adjust" | "edit" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const adjust = useForm({
    defaultValues: { informedBalance: debt.balance, date: today },
  });
  const edit = useForm({
    defaultValues: {
      name: debt.name,
      creditor: debt.creditor,
      monthlyRate: debt.monthlyRate,
      totalInstallments: debt.totalInstallments,
      installmentAmount: debt.installmentAmount,
      dueDay: debt.dueDay,
      firstDueDate: debt.firstDueDate,
      notes: debt.notes,
    },
  });
  const a = useSubmit(adjust.setError, (r) => {
    const d = r.data as { created: boolean };
    toast.success(
      d.created ? "Saldo devedor ajustado." : "O saldo já estava correto.",
    );
    setSheet(null);
  });
  const e = useSubmit(edit.setError, (r) => {
    toast.success(r.message ?? "Salvo.");
    setSheet(null);
  });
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
      <Button variant="outline" onClick={() => setSheet("adjust")}>
        <Scale />
        Ajustar saldo
      </Button>
      <Button variant="ghost" onClick={() => setSheet("edit")}>
        <Pencil />
        Editar
      </Button>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() => run(setDebtArchivedAction(debt.id, !debt.archived))}
      >
        {debt.archived ? <ArchiveRestore /> : <Archive />}
        {debt.archived ? "Reativar" : "Arquivar"}
      </Button>
      {!debt.hasEntries ? (
        <Button variant="danger" onClick={() => setConfirm(true)}>
          <Trash2 />
          Excluir
        </Button>
      ) : null}

      <Sheet
        open={sheet === "adjust"}
        onOpenChange={(o) => !o && setSheet(null)}
        title="Ajustar saldo devedor"
        description="Informe o saldo que aparece no extrato do credor. Será registrado um ajuste só com a diferença."
      >
        <form
          noValidate
          className="grid gap-5"
          onSubmit={adjust.handleSubmit((v) =>
            a.submit(() => adjustDebtAction({ debtId: debt.id, ...v })),
          )}
        >
          <ServerError message={a.error} />
          <Field
            label="Saldo devedor informado"
            htmlFor="adj-bal"
            error={adjust.formState.errors.informedBalance?.message}
          >
            <Input
              id="adj-bal"
              inputMode="decimal"
              {...adjust.register("informedBalance")}
            />
          </Field>
          <Field label="Data" htmlFor="adj-date">
            <Input id="adj-date" type="date" {...adjust.register("date")} />
          </Field>
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button type="submit" disabled={a.pending}>
              Ajustar
            </Button>
          </div>
        </form>
      </Sheet>
      <Sheet
        open={sheet === "edit"}
        onOpenChange={(o) => !o && setSheet(null)}
        title="Editar dívida"
        description="Valor inicial e saldo de referência não mudam; use “Ajustar saldo” para corrigir o saldo devedor."
      >
        <form
          noValidate
          className="grid gap-5"
          onSubmit={edit.handleSubmit((v) =>
            e.submit(() => updateDebtAction({ id: debt.id, ...v })),
          )}
        >
          <ServerError message={e.error} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Nome" htmlFor="ed-name">
              <Input id="ed-name" {...edit.register("name")} />
            </Field>
            <Field label="Credor" htmlFor="ed-cred">
              <Input id="ed-cred" {...edit.register("creditor")} />
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Juros ao mês (%)" htmlFor="ed-rate">
              <Input
                id="ed-rate"
                inputMode="decimal"
                {...edit.register("monthlyRate")}
              />
            </Field>
            <Field label="Valor da parcela" htmlFor="ed-inst">
              <Input
                id="ed-inst"
                inputMode="decimal"
                {...edit.register("installmentAmount")}
              />
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Quantidade de parcelas" htmlFor="ed-total">
              <Input
                id="ed-total"
                inputMode="numeric"
                {...edit.register("totalInstallments")}
              />
            </Field>
            <Field label="1ª parcela vence em" htmlFor="ed-first">
              <Input
                id="ed-first"
                type="date"
                {...edit.register("firstDueDate")}
              />
            </Field>
          </div>
          <Field label="Observações" htmlFor="ed-notes">
            <Textarea id="ed-notes" {...edit.register("notes")} />
          </Field>
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button type="submit" disabled={e.pending}>
              Salvar
            </Button>
          </div>
        </form>
      </Sheet>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Excluir dívida?"
        description="A dívida não tem pagamentos e será removida."
        confirmLabel="Excluir"
        pending={pending}
        onConfirm={() =>
          run(deleteDebtAction(debt.id), () => router.push("/dividas"))
        }
      />
    </>
  );
}

export function DeleteDebtEntryButton({
  id,
  label,
}: {
  id: string;
  label: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid size-8 place-items-center rounded-md text-muted hover:bg-negative/10 hover:text-negative"
        aria-label={`Excluir ${label}`}
      >
        <Trash2 className="size-4" />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Excluir registro?"
        description={`${label}. O saldo devedor será recalculado e, se o pagamento saiu de uma conta, o valor volta para ela.`}
        confirmLabel="Excluir"
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const r = await deleteDebtEntryAction(id);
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
