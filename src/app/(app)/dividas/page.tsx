import type { Metadata } from "next";
import { Scale } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Dívidas" };

export default function Page() {
  return (
    <StagePage
      title="Dívidas"
      description="Empréstimos, financiamentos e outras obrigações."
      icon={Scale}
      emptyTitle="Nenhuma dívida cadastrada"
      emptyBody="Registre o saldo devedor e as parcelas. Nos pagamentos, juros entram como despesa e o principal reduz a dívida."
      stage="Chega na Etapa 4 — Cartões e dívidas."
    />
  );
}
