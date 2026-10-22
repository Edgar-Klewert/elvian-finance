import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Corretoras" };

export default function Page() {
  return (
    <StagePage
      title="Corretoras"
      description="Onde cada posição está custodiada."
      icon={Building2}
      emptyTitle="Nenhuma corretora cadastrada"
      emptyBody="Cadastre as corretoras que usa. Um mesmo ativo em duas corretoras aparece como duas posições."
      stage="Chega na Etapa 3 — Investimentos."
    />
  );
}
