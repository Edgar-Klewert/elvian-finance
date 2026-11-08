import type { Metadata } from "next";
import { requireSession } from "@/modules/auth";
import { PortfolioView } from "@/modules/investments/ui/portfolio-view";

export const metadata: Metadata = { title: "Investimentos internacionais" };

export default async function Page() {
  const { user } = await requireSession();
  return <PortfolioView userId={user.id} market="INTL" />;
}
