"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BROKER_SUGGESTIONS } from "../domain/catalog";
import { renameBrokerAction } from "../actions";

export function BrokerName({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, start] = useTransition();
  if (!editing) {
    return (
      <span className="group inline-flex items-center gap-1">
        <span className="font-medium">{name}</span>
        <button type="button" onClick={() => setEditing(true)} className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100" aria-label={`Renomear ${name}`}>
          <Pencil className="size-3.5" />
        </button>
      </span>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await renameBrokerAction(id, { name: value });
          if (!r.ok) return void toast.error(r.fieldErrors?.name?.[0] ?? r.error);
          toast.success(r.message ?? "Renomeada.");
          setEditing(false);
          router.refresh();
        });
      }}
    >
      <Input value={value} onChange={(e) => setValue(e.target.value)} list={`rename-${id}`} autoFocus maxLength={60} className="h-8 max-w-56" aria-label="Novo nome da corretora" />
      <datalist id={`rename-${id}`}>
        {BROKER_SUGGESTIONS.map((b) => (
          <option key={b.name} value={b.name} />
        ))}
      </datalist>
      <Button type="submit" size="icon" variant="ghost" disabled={pending} aria-label="Salvar nome">
        <Check />
      </Button>
      <Button type="button" size="icon" variant="ghost" onClick={() => setEditing(false)} aria-label="Cancelar">
        <X />
      </Button>
    </form>
  );
}
