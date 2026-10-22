import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/modules/auth";
import { LoginForm } from "@/modules/auth/ui/login-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage() {
  if (await getCurrentSession()) redirect("/dashboard");
  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
      <p className="mt-1 mb-8 text-muted">Acesso restrito ao titular desta instalação.</p>
      <LoginForm />
    </div>
  );
}
