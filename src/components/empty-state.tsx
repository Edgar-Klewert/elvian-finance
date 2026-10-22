import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button } from "./ui/button";

/**
 * Estado vazio honesto: diz o que falta e o que fazer.
 * Nunca exibe números de exemplo no lugar de dados reais.
 */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  stage,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
  action?: { href: string; label: string };
  stage?: string;
}) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-border bg-surface/60 px-6 py-10 sm:px-10">
      <span className="grid size-11 place-items-center rounded-full bg-brass-soft text-brass">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="max-w-[60ch]">
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="mt-1 text-muted">{children}</div>
      </div>
      {action ? (
        <Button asChild variant="outline">
          <Link href={action.href}>{action.label}</Link>
        </Button>
      ) : null}
      {stage ? <p className="text-sm text-muted">{stage}</p> : null}
    </div>
  );
}
