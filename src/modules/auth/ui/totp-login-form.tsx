"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage } from "@/components/ui/form-message";
import { totpLoginAction } from "../actions";

export function TotpLoginForm() {
  const router = useRouter();
  const [state, action, pending] = useActionState(totpLoginAction, null);

  useEffect(() => {
    if (state?.ok) router.replace("/dashboard");
  }, [state, router]);

  return (
    <form action={action} className="grid gap-5">
      {state && !state.ok ? <FormMessage tone="error">{state.fieldErrors?.code?.[0] ?? state.error}</FormMessage> : null}
      <Field label="Código" htmlFor="code">
        <Input id="code" name="code" inputMode="text" autoComplete="one-time-code" maxLength={12} required autoFocus className="tracking-[0.2em]" />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Verificando…" : "Verificar"}
      </Button>
      <Link href="/login" className="text-sm text-muted underline-offset-4 hover:underline">
        Voltar e entrar com outra conta
      </Link>
    </form>
  );
}
