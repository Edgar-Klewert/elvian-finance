import * as React from "react";
import { cn } from "@/lib/utils";

/** Superfície de conteúdo. Sem sombra: a hierarquia vem de cor e espaço. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-lg border border-border bg-surface", className)} {...props} />;
}

export function PanelHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description ? <p className="mt-0.5 max-w-prose text-sm text-muted">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}
