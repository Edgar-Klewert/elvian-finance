"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage } from "@/components/ui/form-message";
import { loginAction } from "../actions";

export function LoginForm() {
  const router = useRouter();
  const [state, action, pending] = useActionState(loginAction, null);
  // Controlado: o React limpa campos não controlados após cada envio; o e-mail deve permanecer.
  const [email, setEmail] = useState("");

  useEffect(() => {
    if (state?.ok) router.replace(state.data.next === "totp" ? "/login/verificacao" : "/dashboard");
  }, [state, router]);

  const errors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={action} className="grid gap-5" noValidate>
      {state && !state.ok && !errors ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      <Field label="E-mail" htmlFor="email" error={errors?.email?.[0]}>
        <Input id="email" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus aria-invalid={!!errors?.email} />
      </Field>
      <Field label="Senha" htmlFor="password" error={errors?.password?.[0]}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={!!errors?.password} />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}
