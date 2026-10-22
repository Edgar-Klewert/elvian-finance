import type { Metadata } from "next";
import { Flag } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Investimentos nacionais" };

export default function Page() {
  return (
    <StagePage
      title="Investimentos nacionais"
      description="Renda variável, renda fixa e outras modalidades no Brasil."
      icon={Flag}
      emptyTitle="Nenhum investimento nacional"
      emptyBody="Registre compras, vendas e proventos por corretora. Preço médio e posição são calculados a partir das operações."
      stage="Chega na Etapa 3 — Investimentos."
    />
  );
}
