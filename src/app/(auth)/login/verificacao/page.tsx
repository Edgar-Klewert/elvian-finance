import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { validateSession } from "@/modules/auth/service";
import { getSessionToken } from "@/modules/auth/session-cookie";
import { TotpLoginForm } from "@/modules/auth/ui/totp-login-form";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function TotpPage() {
  const session = await validateSession(db, await getSessionToken(), new Date(), true);
  if (!session) redirect("/login");
  if (!session.pendingTotp) redirect("/dashboard");
  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-tight">Verificação em duas etapas</h1>
      <p className="mt-1 mb-8 text-muted">Digite o código de 6 dígitos do seu aplicativo autenticador, ou um código de recuperação.</p>
      <TotpLoginForm />
    </div>
  );
}
