"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BROKER_SUGGESTIONS } from "../domain/catalog";
import { createBrokerAction } from "../actions";

export function AddBrokerForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createBrokerAction({ name });
          if (!r.ok) return void toast.error(r.fieldErrors?.name?.[0] ?? r.error);
          toast.success(r.message ?? "Cadastrada.");
          setName("");
          router.refresh();
        });
      }}
    >
      <label htmlFor="broker-name" className="sr-only">
        Nome da corretora
      </label>
      <Input id="broker-name" list="broker-list" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: XP Investimentos" maxLength={60} />
      <datalist id="broker-list">
        {BROKER_SUGGESTIONS.map((b) => (
          <option key={b.name} value={b.name} />
        ))}
      </datalist>
      <Button type="submit" variant="outline" disabled={pending || !name.trim()}>
        <Plus />
        Adicionar
      </Button>
    </form>
  );
}
