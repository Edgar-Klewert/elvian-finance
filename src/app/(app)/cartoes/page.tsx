import type { Metadata } from "next";
import { CreditCard } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Cartões" };

export default function Page() {
  return (
    <StagePage
      title="Cartões"
      description="Faturas, parcelamentos e limite utilizado."
      icon={CreditCard}
      emptyTitle="Nenhum cartão cadastrado"
      emptyBody="Cadastre cartões com dia de fechamento e vencimento. Cada compra entra como despesa uma única vez; pagar a fatura não duplica o gasto."
      stage="Chega na Etapa 4 — Cartões e dívidas."
    />
  );
}
