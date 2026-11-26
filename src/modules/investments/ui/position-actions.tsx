"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/ui/form-message";
import { addNoteAction, deleteNoteAction, deleteOperationAction, refreshQuotesAction, setManualPriceAction } from "../actions";

/**
 * Atualiza as cotações sozinho ao abrir a carteira (no máximo a cada 15 min por navegador; o servidor
 * também respeita o cache por ativo). Silencioso: só recarrega a tela se algo mudou.
 */
export function AutoRefreshQuotes({ market }: { market: "BR" | "INTL" }) {
  const router = useRouter();
  useEffect(() => {
    const key = `pfh:quotes:${market}`;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(key) ?? 0);
    } catch {
      /* sem armazenamento: segue */
    }
    if (Date.now() - last < 15 * 60_000) return;
    try {
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      /* ignora */
    }
    void refreshQuotesAction(market).then((r) => {
      if (r.ok && r.data.updated) router.refresh();
    });
  }, [market, router]);
  return null;
}

export function RefreshQuotesButton({ market }: { market: "BR" | "INTL" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await refreshQuotesAction(market);
          if (!r.ok) return void toast.error(r.error);
          const s = r.data;
          const parts: string[] = [];
          if (s.updated) parts.push(`${s.updated} cotação(ões) atualizada(s)`);
          if (s.skippedFresh) parts.push(`${s.skippedFresh} já recente(s)`);
          if (s.notConfigured.length) parts.push(`para buscar sozinho, falta configurar: ${s.notConfigured.join(", ")} (veja Configurações → Integrações)`);
          if (s.noProvider) parts.push(`${s.noProvider} sem fonte automática (use “Atualizar valor” no ativo)`);
          if (s.failed.length) parts.push(`falha em ${s.failed.map((f) => f.ticker).join(", ")}`);
          const msg = parts.join(" · ") || "Nenhuma posição aberta.";
          if (s.updated) toast.success(msg);
          else toast.info(msg);
          router.refresh();
        })
      }
    >
      <RefreshCw className={pending ? "animate-spin" : ""} />
      Atualizar cotações
    </Button>
  );
}

export function ManualPriceButton({ positionId, currency, byTotal, currentLabel }: { positionId: string; currency: string; byTotal: boolean; currentLabel: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Tag />
        {byTotal ? "Atualizar valor" : "Preço manual"}
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={byTotal ? "Atualizar valor da posição" : "Informar preço manualmente"}
        description={byTotal ? "Informe o valor atual da aplicação (como no extrato da corretora)." : "Use quando não houver fonte automática. O preço fica marcado como manual, com data e hora."}
      >
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await setManualPriceAction({ positionId, mode: byTotal ? "TOTAL" : "UNIT", value });
              if (!r.ok) return setError(r.fieldErrors?.value?.[0] ?? r.error);
              toast.success(r.message ?? "Atualizado.");
              setOpen(false);
              router.refresh();
            });
          }}
        >
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          <Field label={byTotal ? `Valor atual total (${currency})` : `Preço por unidade (${currency})`} htmlFor="manual-value" hint={`Atual: ${currentLabel}`}>
            <Input id="manual-value" inputMode="decimal" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="0,00" />
          </Field>
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              Salvar
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

export function DeleteOperationButton({ id, label, linkedCash }: { id: string; label: string; linkedCash: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-negative/10 hover:text-negative" aria-label={`Excluir ${label}`}>
        <Trash2 className="size-4" />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Excluir operação?"
        description={`${label}. A posição será recalculada${linkedCash ? " e o lançamento na conta será estornado" : ""}.`}
        confirmLabel="Excluir operação"
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const r = await deleteOperationAction(id);
            setOpen(false);
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Excluída.");
            if (r.data.positionRemoved) router.push("/investimentos/nacional");
            else router.refresh();
          })
        }
      />
    </>
  );
}

export function NotesPanel({ assetId, notes }: { assetId: string; notes: { id: string; body: string; createdAt: string }[] }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();
  const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
  return (
    <div className="grid gap-4 p-5">
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addNoteAction({ assetId, body });
            if (!r.ok) return void toast.error(r.error);
            setBody("");
            router.refresh();
          });
        }}
      >
        <label htmlFor="note-body" className="sr-only">
          Nova nota
        </label>
        <Textarea id="note-body" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Tese, motivo da compra, pontos de atenção…" maxLength={2000} />
        <div>
          <Button type="submit" size="sm" variant="outline" disabled={pending || !body.trim()}>
            Salvar nota
          </Button>
        </div>
      </form>
      {notes.length ? (
        <ul className="grid gap-3">
          {notes.map((n) => (
            <li key={n.id} className="group rounded-md bg-surface-2/60 p-3">
              <p className="text-sm whitespace-pre-wrap">{n.body}</p>
              <div className="mt-2 flex items-center justify-between text-xs text-muted">
                <time>{fmt.format(new Date(n.createdAt))}</time>
                <button
                  type="button"
                  className="hover:text-negative"
                  onClick={() =>
                    start(async () => {
                      const r = await deleteNoteAction(n.id);
                      if (!r.ok) toast.error(r.error);
                      router.refresh();
                    })
                  }
                >
                  Excluir
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
