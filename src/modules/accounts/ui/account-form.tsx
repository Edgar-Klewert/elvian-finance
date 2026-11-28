"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/ui/form-message";
import { accountInputSchema, type AccountInput } from "../schemas";
import type { z } from "zod";
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABEL,
  BANK_SUGGESTIONS,
  SUPPORTED_CURRENCIES,
  type AccountTypeValue,
} from "../domain/catalog";
import { createAccountAction } from "../actions";

const NEW = "__new__";

export function NewAccountButton({
  institutions,
  today,
  variant = "primary",
  label = "Nova conta",
  defaultType = "CHECKING",
  defaultInstitution,
}: {
  institutions: { id: string; name: string }[];
  today: string;
  variant?: "primary" | "outline";
  label?: string;
  defaultType?: AccountTypeValue;
  /** Nome da instituição sugerida (ex.: Caixa para o FGTS). */
  defaultInstitution?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Plus />
        {label}
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Nova conta"
        description="O saldo atual passa a ser calculado a partir do saldo inicial e das movimentações."
      >
        {open ? (
          <AccountForm
            institutions={institutions}
            today={today}
            defaultType={defaultType}
            defaultInstitution={defaultInstitution}
            onDone={() => setOpen(false)}
          />
        ) : null}
      </Sheet>
    </>
  );
}

function AccountForm({
  institutions,
  today,
  defaultType = "CHECKING",
  defaultInstitution,
  onDone,
}: {
  institutions: { id: string; name: string }[];
  today: string;
  defaultType?: AccountTypeValue;
  defaultInstitution?: string;
  onDone: () => void;
}) {
  const suggested = defaultInstitution
    ? institutions.find(
        (i) => i.name.toLowerCase() === defaultInstitution.toLowerCase(),
      )
    : undefined;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    watch,
    setError,
    formState: { errors },
  } = useForm<AccountInput, unknown, z.output<typeof accountInputSchema>>({
    resolver: zodResolver(accountInputSchema),
    defaultValues: {
      institutionId:
        suggested?.id ??
        (defaultInstitution ? NEW : (institutions[0]?.id ?? NEW)),
      newInstitutionName: suggested ? "" : (defaultInstitution ?? ""),
      name: "",
      type: defaultType,
      currency: "BRL",
      openingBalance: "0,00",
      openingDate: today,
    },
  });
  const instChoice = watch("institutionId");
  const isNew = instChoice === NEW || institutions.length === 0;

  // Envia os valores digitados (não os transformados): o servidor valida de novo com o mesmo schema.
  const onSubmit = handleSubmit(() => {
    const values = getValues();
    setServerError(null);
    if (isNew && !values.newInstitutionName?.trim()) {
      setError("newInstitutionName", {
        message: "Digite o nome da instituição",
      });
      return;
    }
    const payload = {
      ...values,
      institutionId: isNew ? "" : values.institutionId,
    };
    start(async () => {
      const r = await createAccountAction(payload);
      if (r.ok) {
        toast.success(r.message ?? "Conta criada.");
        onDone();
        router.refresh();
      } else {
        setServerError(r.error);
        for (const [k, v] of Object.entries(r.fieldErrors ?? {}))
          setError(k as keyof AccountInput, { message: v[0] });
      }
    });
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {serverError ? (
        <FormMessage tone="error">{serverError}</FormMessage>
      ) : null}

      {institutions.length > 0 ? (
        <Field
          label="Banco"
          htmlFor="institutionId"
          error={errors.institutionId?.message}
        >
          <Select id="institutionId" {...register("institutionId")}>
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
            <option value={NEW}>+ Novo banco…</option>
          </Select>
        </Field>
      ) : null}

      {isNew ? (
        <Field
          label={
            institutions.length ? "Nome do novo banco" : "Banco ou instituição"
          }
          htmlFor="newInstitutionName"
          error={
            errors.newInstitutionName?.message ??
            (institutions.length === 0
              ? errors.institutionId?.message
              : undefined)
          }
          hint="Escolha uma sugestão ou digite qualquer nome. Corretoras são cadastradas em Investimentos."
        >
          <Input
            id="newInstitutionName"
            list="inst-suggestions"
            autoComplete="off"
            placeholder="Ex.: Nubank"
            {...register("newInstitutionName")}
          />
          <datalist id="inst-suggestions">
            {BANK_SUGGESTIONS.map((s) => (
              <option key={s.name} value={s.name} />
            ))}
          </datalist>
        </Field>
      ) : null}

      <Field
        label="Nome da conta"
        htmlFor="name"
        error={errors.name?.message}
        hint="Como você quer vê-la na lista. Ex.: Conta salário"
      >
        <Input
          id="name"
          autoComplete="off"
          {...register("name")}
          aria-invalid={!!errors.name}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Tipo" htmlFor="type">
          <Select id="type" {...register("type")}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Moeda" htmlFor="currency">
          <Select id="currency" {...register("currency")}>
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Saldo inicial"
          htmlFor="openingBalance"
          error={errors.openingBalance?.message}
          hint="Pode ser negativo (cheque especial)."
        >
          <Input
            id="openingBalance"
            inputMode="decimal"
            autoComplete="off"
            {...register("openingBalance")}
            aria-invalid={!!errors.openingBalance}
          />
        </Field>
        <Field
          label="Data de referência"
          htmlFor="openingDate"
          error={errors.openingDate?.message}
          hint="Dia em que esse era o saldo."
        >
          <Input id="openingDate" type="date" {...register("openingDate")} />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Agência (opcional)"
          htmlFor="agency"
          error={errors.agency?.message}
        >
          <Input id="agency" autoComplete="off" {...register("agency")} />
        </Field>
        <Field
          label="Identificação da conta (opcional)"
          htmlFor="accountNumber"
          error={errors.accountNumber?.message}
          hint="Ex.: final 1234. Não use senhas."
        >
          <Input
            id="accountNumber"
            autoComplete="off"
            {...register("accountNumber")}
          />
        </Field>
      </div>

      <Field
        label="Observações (opcional)"
        htmlFor="notes"
        error={errors.notes?.message}
      >
        <Textarea id="notes" {...register("notes")} />
      </Field>

      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Criar conta"}
        </Button>
      </div>
    </form>
  );
}
