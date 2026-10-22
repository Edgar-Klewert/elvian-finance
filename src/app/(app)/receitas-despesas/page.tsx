import type { Metadata } from "next";
import { Receipt } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Receitas e despesas" };

export default function Page() {
  return (
    <StagePage
      title="Receitas e despesas"
      description="Para onde vai o dinheiro, por categoria e período."
      icon={Receipt}
      emptyTitle="Nenhuma receita ou despesa"
      emptyBody="Categorize receitas e despesas para ver gastos por categoria e comparar períodos."
      stage="Chega na Etapa 2 — Contas e movimentações."
    />
  );
}
