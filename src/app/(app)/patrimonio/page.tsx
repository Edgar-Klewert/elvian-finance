import type { Metadata } from "next";
import { Wallet } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Patrimônio" };

export default function Page() {
  return (
    <StagePage
      title="Patrimônio"
      description="Ativos menos passivos, com histórico mensal."
      icon={Wallet}
      emptyTitle="Sem dados para calcular o patrimônio"
      emptyBody="O patrimônio líquido é calculado a partir de contas, investimentos, bens, cartões e dívidas cadastrados."
      stage="Chega na Etapa 5 — Dashboard e patrimônio."
    />
  );
}
