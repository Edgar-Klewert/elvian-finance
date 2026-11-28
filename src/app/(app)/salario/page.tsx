import type { Metadata } from "next";
import { Banknote } from "lucide-react";
import { requireSession } from "@/modules/auth";
import { TrackedAccountsView } from "@/modules/accounts/ui/tracked-accounts-view";

export const metadata: Metadata = { title: "Salário" };

export default async function SalaryPage() {
  const { user } = await requireSession();
  return (
    <TrackedAccountsView
      userId={user.id}
      type="SALARY"
      title="Salário"
      icon={Banknote}
      description="Conta onde o salário cai, para conferir quanto entrou e quanto ainda está lá."
      emptyText="Cadastre a conta salário (tipo “Conta salário”) ou edite uma conta existente em Contas e troque o tipo."
    />
  );
}
