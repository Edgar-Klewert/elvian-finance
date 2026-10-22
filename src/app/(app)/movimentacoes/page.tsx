import type { Metadata } from "next";
import { ArrowLeftRight } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Movimentações" };

export default function Page() {
  return (
    <StagePage
      title="Movimentações"
      description="Histórico de entradas, saídas, transferências e ajustes."
      icon={ArrowLeftRight}
      emptyTitle="Nenhuma movimentação"
      emptyBody="Depois de cadastrar uma conta, registre entradas, saídas e transferências entre contas."
      stage="Chega na Etapa 2 — Contas e movimentações."
    />
  );
}
