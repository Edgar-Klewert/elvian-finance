import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Relatórios" };

export default function Page() {
  return (
    <StagePage
      title="Relatórios"
      description="Análises por período, exportação e comparação com benchmarks."
      icon={BarChart3}
      emptyTitle="Nenhum relatório disponível ainda"
      emptyBody="Os relatórios usam os dados cadastrados nos outros módulos."
      stage="Chega na Etapa 5 — Dashboard e patrimônio."
    />
  );
}
