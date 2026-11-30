"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deleteApiKeyAction, saveApiKeyAction } from "../actions";

export interface ApiKeyRow {
  provider: string;
  label: string;
  usedFor: string;
  signup: string;
  envVar: string;
  source: "user" | "env" | "none";
  updatedAt: string | null; // já formatada
  unreadable: boolean;
}

type Mode = { provider: string; kind: "save" | "delete" } | null;

/**
 * Chaves de API. A chave nunca é exibida (nem em parte): o servidor só informa se existe.
 * Cadastrar, trocar e remover pedem a senha da conta.
 */
export function ApiKeysSettings({ rows }: { rows: ApiKeyRow[] }) {
  const [mode, setMode] = useState<Mode>(null);
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => {
        const open = mode?.provider === r.provider ? mode : null;
        return (
          <li key={r.provider} className="grid gap-4 px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{r.label}</p>
                <p className="text-sm text-muted">{r.usedFor}</p>
                <p className="mt-1 text-sm">
                  {r.unreadable ? (
                    <span className="text-negative">A chave guardada não pode ser lida (a chave de criptografia do servidor mudou). Cadastre de novo.</span>
                  ) : r.source === "user" ? (
                    <span>Sua chave está cadastrada{r.updatedAt ? ` (desde ${r.updatedAt})` : ""}, guardada criptografada.</span>
                  ) : r.source === "env" ? (
                    <span className="text-muted">Usando a chave do arquivo .env do servidor ({r.envVar}).</span>
                  ) : (
                    <span className="text-muted">Nenhuma chave. Crie uma gratuita em {r.signup.replace("https://", "")}.</span>
                  )}
                </p>
              </div>
              {!open ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setMode({ provider: r.provider, kind: "save" })}>
                    <KeyRound />
                    {r.source === "user" ? "Trocar chave" : "Cadastrar chave"}
                  </Button>
                  {r.source === "user" ? (
                    <Button size="sm" variant="ghost" onClick={() => setMode({ provider: r.provider, kind: "delete" })}>
                      Remover
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
            {open ? <KeyForm row={r} kind={open.kind} onDone={() => setMode(null)} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function KeyForm({ row, kind, onDone }: { row: ApiKeyRow; kind: "save" | "delete"; onDone: () => void }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [pending, start] = useTransition();
  const id = `${row.provider}-${kind}`;

  return (
    <form
      className="grid gap-4 rounded-md border border-border bg-surface-2/40 p-4 sm:grid-cols-2"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = kind === "save" ? await saveApiKeyAction({ provider: row.provider, key, password }) : await deleteApiKeyAction({ provider: row.provider, password });
          // Limpa os campos sempre: a chave e a senha não ficam na tela.
          setKey("");
          setPassword("");
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            return void toast.error(r.error);
          }
          setErrors({});
          if (kind === "save") {
            const verified = (r.data as { verified?: boolean } | undefined)?.verified;
            toast.success(verified ? "Chave salva e testada." : "Chave salva. Não deu para testar agora (provedor fora do ar); ela será usada na próxima atualização.");
          } else toast.success(r.message ?? "Chave removida.");
          onDone();
          router.refresh();
        });
      }}
    >
      {kind === "save" ? (
        <Field label={`Chave da ${row.label}`} htmlFor={`${id}-key`} error={errors.key?.[0]} hint="Fica criptografada no servidor e não aparece mais depois de salva.">
          <Input
            id={`${id}-key`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            maxLength={200}
            aria-invalid={!!errors.key}
          />
        </Field>
      ) : (
        <p className="self-center text-sm">
          Remover a sua chave da {row.label}? {row.source === "user" ? "Se houver chave no .env do servidor, ela volta a ser usada." : ""}
        </p>
      )}
      <Field label="Sua senha" htmlFor={`${id}-password`} error={errors.password?.[0]} hint="Necessária para cadastrar, trocar ou remover chaves.">
        <Input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
      </Field>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant={kind === "delete" ? "outline" : "primary"} disabled={pending || !password || (kind === "save" && !key.trim())}>
          {pending ? "Conferindo…" : kind === "save" ? "Salvar chave" : "Remover chave"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            setKey("");
            setPassword("");
            onDone();
          }}
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}
