"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { revokeOtherSessionsAction, revokeSessionAction } from "../actions";

export interface SessionRow {
  id: string;
  current: boolean;
  device: string;
  createdAt: string;
  lastUsedAt: string;
}

const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function SessionsList({ sessions }: { sessions: SessionRow[] }) {
  const [pending, start] = useTransition();
  const others = sessions.filter((s) => !s.current).length;

  function run(p: Promise<{ ok: boolean; message?: string; error?: string }>) {
    start(async () => {
      const r = await p;
      if (r.ok) toast.success(r.message ?? "Feito.");
      else toast.error(r.error ?? "Não foi possível concluir.");
    });
  }

  return (
    <div>
      <ul className="divide-y divide-border">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
            <Monitor className="size-5 text-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {s.device}
                {s.current ? <span className="ml-2 rounded-sm bg-brass-soft px-1.5 py-0.5 text-xs font-medium text-brass">Este dispositivo</span> : null}
              </p>
              <p className="text-sm text-muted tabular">
                Último uso {fmt.format(new Date(s.lastUsedAt))} · iniciada {fmt.format(new Date(s.createdAt))}
              </p>
            </div>
            {!s.current ? (
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run(revokeSessionAction(s.id))}>
                Encerrar
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="border-t border-border px-5 py-4">
        <Button variant="danger" size="sm" disabled={pending || others === 0} onClick={() => run(revokeOtherSessionsAction())}>
          Encerrar todas as outras sessões
        </Button>
      </div>
    </div>
  );
}
