import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "./page-header";

/** Página de módulo ainda não implementado: diz claramente quando chega. */
export function StagePage({
  title, description, icon, emptyTitle, emptyBody, stage,
}: { title: string; description: string; icon: LucideIcon; emptyTitle: string; emptyBody: string; stage: string }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <EmptyState icon={icon} title={emptyTitle} stage={stage}>
        <p>{emptyBody}</p>
      </EmptyState>
    </>
  );
}
