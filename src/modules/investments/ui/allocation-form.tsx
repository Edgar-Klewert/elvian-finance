"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setAllocationTargetsAction } from "../actions";

const parse = (v: string) => {
  const n = Number(v.replace("%", "").replace(/\./g, "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : NaN;
};

/** Metas por classe; mostra a soma enquanto digita. */
export function AllocationTargetsForm({ classes, initial }: { classes: { key: string; label: string; hint: string; currentPct: string }[]; initial: Record<string, string> }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [pending, start] = useTransition();
  // Só para exibir a soma; a validação de verdade é no servidor (decimal).
  const sum = classes.reduce((a, c) => a + (values[c.key]?.trim() ? parse(values[c.key]!) || 0 : 0), 0);
  const ok = Math.abs(sum - 100) < 0.005 || sum === 0;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await setAllocationTargetsAction(values);
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Metas salvas.");
          router.refresh();
        });
      }}
    >
      <ul className="grid gap-3">
        {classes.map((c) => (
          <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3">
            <label htmlFor={`meta-${c.key}`} className="text-sm">
              <span className="font-medium">{c.label}</span>
              <span className="block text-xs text-muted">
                {c.hint} · hoje {c.currentPct}
              </span>
            </label>
            <div className="relative">
              <Input
                id={`meta-${c.key}`}
                inputMode="decimal"
                value={values[c.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [c.key]: e.target.value }))}
                placeholder="0"
                className="pr-7 text-right tabular"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted">%</span>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className={ok ? "text-sm text-muted" : "text-sm text-negative"} aria-live="polite">
          Soma: <span className="tabular">{sum.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%</span>
          {ok ? "" : " (precisa ser 100%)"}
        </p>
        <Button type="submit" disabled={pending || !ok}>
          Salvar metas
        </Button>
      </div>
    </form>
  );
}
