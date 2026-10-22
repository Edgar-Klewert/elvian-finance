import type { Metadata } from "next";
import { Landmark } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Contas" };

export default function Page() {
  return (
    <StagePage
      title="Contas"
      description="Bancos e instituições onde está o seu dinheiro."
      icon={Landmark}
      emptyTitle="Nenhuma conta cadastrada"
      emptyBody="Cadastre suas contas bancárias com o saldo inicial. Os saldos passam a ser calculados a partir das movimentações."
      stage="Chega na Etapa 2 — Contas e movimentações."
    />
  );
}
