"use client";

import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage } from "@/components/ui/form-message";
import { beginTotpSetupAction, confirmTotpSetupAction, disableTotpAction } from "../actions";

export function TotpSettings({ enabled }: { enabled: boolean }) {
  if (enabled) return <DisableTotp />;
  return <EnableTotp />;
}

function EnableTotp() {
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [pending, start] = useTransition();
  const [state, confirm, confirming] = useActionState(confirmTotpSetupAction, null);

  if (state?.ok) {
    return (
      <div className="grid gap-4 p-5">
        <FormMessage tone="success">Verificação em duas etapas ativada.</FormMessage>
        <div>
          <p className="font-medium">Guarde estes códigos de recuperação</p>
          <p className="text-sm text-muted">Cada um funciona uma única vez, caso você perca o celular. Eles não serão mostrados de novo.</p>
        </div>
        <ul className="grid max-w-md grid-cols-2 gap-2 rounded-md bg-surface-2 p-4 font-[family-name:var(--font-figure)] text-lg tabular">
          {state.data.recoveryCodes.map((c) => (
            <li key={c}>{c.slice(0, 5)}-{c.slice(5)}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="flex flex-wrap items-center gap-4 p-5">
        <p className="flex-1 text-muted">Desativada. Ative para exigir um código do aplicativo autenticador a cada login.</p>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await beginTotpSetupAction();
              if (r.ok) setSetup(r.data);
              else toast.error(r.error);
            })
          }
        >
          <ShieldCheck />
          Ativar verificação em duas etapas
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-5 p-5 sm:grid-cols-[auto_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qrDataUrl} alt="QR code para o aplicativo autenticador" width={180} height={180} className="rounded-md bg-white p-2" />
      <form action={confirm} className="grid content-start gap-4">
        <p className="text-sm text-muted">
          Escaneie o QR code com um aplicativo autenticador (Google Authenticator, 1Password, Aegis…) ou digite a chave:
          <code className="mt-1 block break-all rounded-sm bg-surface-2 px-2 py-1 text-foreground">{setup.secret}</code>
        </p>
        {state && !state.ok ? <FormMessage tone="error">{state.fieldErrors?.code?.[0] ?? state.error}</FormMessage> : null}
        <Field label="Código de 6 dígitos" htmlFor="totp-code">
          <Input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className="max-w-40 tracking-[0.25em]" />
        </Field>
        <div>
          <Button type="submit" disabled={confirming}>{confirming ? "Confirmando…" : "Confirmar e ativar"}</Button>
        </div>
      </form>
    </div>
  );
}

function DisableTotp() {
  const [state, action, pending] = useActionState(disableTotpAction, null);
  return (
    <form action={action} className="grid max-w-md gap-4 p-5">
      <p className="flex items-center gap-2 font-medium text-positive">
        <ShieldCheck className="size-5" aria-hidden /> Ativada
      </p>
      {state && !state.ok ? <FormMessage tone="error">{state.fieldErrors?.password?.[0] ?? state.error}</FormMessage> : null}
      {state?.ok ? <FormMessage tone="success">{state.message}</FormMessage> : null}
      <Field label="Confirme sua senha para desativar" htmlFor="disable-password">
        <Input id="disable-password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <div>
        <Button type="submit" variant="danger" disabled={pending}>Desativar verificação em duas etapas</Button>
      </div>
    </form>
  );
}
