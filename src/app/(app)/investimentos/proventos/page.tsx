import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import { StagePage } from "@/components/layout/stage-page";

export const metadata: Metadata = { title: "Proventos" };

export default function Page() {
  return (
    <StagePage
      title="Proventos"
      description="Dividendos, JCP e rendimentos recebidos e a receber."
      icon={CalendarClock}
      emptyTitle="Nenhum provento registrado"
      emptyBody="Os proventos aparecem aqui por mês e por ano, a partir dos registros feitos em cada ativo."
      stage="Chega na Etapa 3 — Investimentos."
    />
  );
}
