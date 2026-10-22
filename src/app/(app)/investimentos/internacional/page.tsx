import type { Metadata } from "next";
import { Globe2 } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Investimentos internacionais" };

export default function Page() {
  return (
    <StagePage
      title="Investimentos internacionais"
      description="Ativos no exterior, na moeda original e convertidos para reais."
      icon={Globe2}
      emptyTitle="Nenhum investimento internacional"
      emptyBody="Cada operação guarda o câmbio do dia, para separar variação do ativo e impacto cambial."
      stage="Chega na Etapa 3 — Investimentos."
    />
  );
}
