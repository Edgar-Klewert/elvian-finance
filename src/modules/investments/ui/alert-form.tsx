"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field } from "@/components/ui/field";
import { createAlertAction, deleteAlertAction, dismissAlertAction, reactivateAlertAction } from "../actions";

export interface AlertAssetOption {
  id: string;
  label: string;
  currency: string;
  price: string | null; // cotação atual formatada
}

export function AlertForm({ assets }: { assets: AlertAssetOption[] }) {
  const router = useRouter();
  const [assetId, setAssetId] = useState(assets[0]?.id ?? "");
  const [direction, setDirection] = useState<"ABOVE" | "BELOW">("BELOW");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [pending, start] = useTransition();
  const asset = assets.find((a) => a.id === assetId);

  return (
    <form
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1.4fr_1fr_2fr_auto] lg:items-end"
      aria-describedby="alert-quote"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createAlertAction({ assetId, direction, price, note });
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            return void toast.error(r.error);
          }
          setErrors({});
          toast.success(r.message ?? "Alerta criado.");
          setPrice("");
          setNote("");
          router.refresh();
        });
      }}
    >
      <Field label="Ativo" htmlFor="alert-asset">
        <Select id="alert-asset" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Avisar quando" htmlFor="alert-direction">
        <Select id="alert-direction" value={direction} onChange={(e) => setDirection(e.target.value as "ABOVE" | "BELOW")}>
          <option value="BELOW">cair até</option>
          <option value="ABOVE">subir até</option>
        </Select>
      </Field>
      <Field label={`Preço (${asset?.currency ?? "BRL"})`} htmlFor="alert-price" error={errors.price?.[0]}>
        <Input id="alert-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0,00" aria-invalid={!!errors.price} />
      </Field>
      <Field label="Nota (opcional)" htmlFor="alert-note">
        <Input id="alert-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Ex.: comprar mais" />
      </Field>
      <Button type="submit" disabled={pending || !assetId || !price.trim()}>
        <BellPlus />
        Criar alerta
      </Button>
      <p id="alert-quote" className="text-sm text-muted sm:col-span-2 lg:col-span-5">
        {asset?.price ? `Cotação atual de ${asset.label.split(" · ")[0]}: ${asset.price}` : "Esse ativo ainda não tem cotação registrada."}
      </p>
    </form>
  );
}

export function AlertRowActions({ id, triggered }: { id: string; triggered: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: (id: string) => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn(id);
      if (!r.ok) return void toast.error(r.error);
      if (r.message) toast.success(r.message);
      router.refresh();
    });
  return (
    <div className="flex justify-end gap-1">
      {triggered ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(reactivateAlertAction)}>
          Reativar
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(deleteAlertAction)}>
        Excluir
      </Button>
    </div>
  );
}

export function DismissAlertButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await dismissAlertAction(id);
          if (!r.ok) return void toast.error(r.error);
          router.refresh();
        })
      }
    >
      Ok, visto
    </Button>
  );
}
