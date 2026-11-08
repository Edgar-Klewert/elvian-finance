import type { Metadata } from "next";
import { requireSession } from "@/modules/auth";
import { PortfolioView } from "@/modules/investments/ui/portfolio-view";

export const metadata: Metadata = { title: "Investimentos nacionais" };

export default async function Page({ searchParams }: { searchParams: Promise<{ classe?: string }> }) {
  const { user } = await requireSession();
  return <PortfolioView userId={user.id} market="BR" group={(await searchParams).classe} />;
}
