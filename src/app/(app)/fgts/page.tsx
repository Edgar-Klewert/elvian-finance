import type { Metadata } from "next";
import { PiggyBank } from "lucide-react";
import { requireSession } from "@/modules/auth";
import { TrackedAccountsView } from "@/modules/accounts/ui/tracked-accounts-view";

export const metadata: Metadata = { title: "FGTS" };

export default async function FgtsPage() {
  const { user } = await requireSession();
  return (
    <TrackedAccountsView
      userId={user.id}
      type="FGTS"
      title="FGTS"
      icon={PiggyBank}
      description="Saldo e depósitos do Fundo de Garantia. Só pode ser sacado nos casos previstos em lei."
      emptyText="Cadastre a conta do FGTS (instituição Caixa) com o saldo do app FGTS, ou importe o extrato."
      defaultInstitution="Caixa"
      splitIncome={[
        { label: "Depositado pelo empregador", prefix: "Depósito" },
        { label: "Rendimentos (JAM)", prefix: "Rendimento" },
      ]}
    />
  );
}
