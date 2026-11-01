"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Check, Pencil, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createCategoryAction, renameCategoryAction, setCategoryArchivedAction } from "../actions";

export interface CategoryNodeData {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  color: string | null;
  archived: boolean;
  children: { id: string; name: string; archived: boolean }[];
}

type Result = { ok: boolean; message?: string; error?: string };

export function CategoryManager({ tree, kind }: { tree: CategoryNodeData[]; kind: "INCOME" | "EXPENSE" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (p: Promise<Result>, after?: () => void) =>
    start(async () => {
      const r = await p;
      if (r.ok) {
        toast.success(r.message ?? "Feito.");
        after?.();
        router.refresh();
      } else toast.error(r.error);
    });
  const items = tree.filter((c) => c.kind === kind);

  return (
    <div className="grid gap-4">
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {items.map((c) => (
          <li key={c.id} className={cn("px-5 py-3", c.archived && "opacity-60")}>
            <Row
              name={c.name}
              color={c.color}
              archived={c.archived}
              pending={pending}
              onRename={(name, done) => run(renameCategoryAction({ id: c.id, name }), done)}
              onArchive={() => run(setCategoryArchivedAction(c.id, !c.archived))}
            />
            {!c.archived ? (
              <ul className="mt-2 grid gap-1 border-l border-border pl-5">
                {c.children.map((ch) => (
                  <li key={ch.id} className={cn(ch.archived && "opacity-60")}>
                    <Row
                      name={ch.name}
                      archived={ch.archived}
                      pending={pending}
                      small
                      onRename={(name, done) => run(renameCategoryAction({ id: ch.id, name }), done)}
                      onArchive={() => run(setCategoryArchivedAction(ch.id, !ch.archived))}
                    />
                  </li>
                ))}
                <li>
                  <AddInline placeholder="Nova subcategoria" pending={pending} onAdd={(name, done) => run(createCategoryAction({ name, kind, parentId: c.id }), done)} />
                </li>
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      <AddInline placeholder={kind === "INCOME" ? "Nova categoria de receita" : "Nova categoria de despesa"} pending={pending} onAdd={(name, done) => run(createCategoryAction({ name, kind }), done)} big />
    </div>
  );
}

function Row({
  name,
  color,
  archived,
  pending,
  small,
  onRename,
  onArchive,
}: {
  name: string;
  color?: string | null;
  archived: boolean;
  pending: boolean;
  small?: boolean;
  onRename: (name: string, done: () => void) => void;
  onArchive: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  if (editing) {
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onRename(value, () => setEditing(false));
        }}
      >
        <Input value={value} onChange={(e) => setValue(e.target.value)} autoFocus maxLength={40} className="h-8 max-w-xs" aria-label="Novo nome" />
        <Button type="submit" size="icon" variant="ghost" disabled={pending} aria-label="Salvar nome">
          <Check />
        </Button>
        <Button type="button" size="icon" variant="ghost" onClick={() => setEditing(false)} aria-label="Cancelar">
          <X />
        </Button>
      </form>
    );
  }
  return (
    <div className="group flex items-center gap-3">
      {!small ? <span className="size-3 shrink-0 rounded-full" style={{ background: color ?? "var(--muted)" }} aria-hidden /> : null}
      <span className={cn("flex-1", small ? "text-sm" : "font-medium")}>
        {name}
        {archived ? <span className="ml-2 text-xs text-muted">arquivada</span> : null}
      </span>
      <div className="flex gap-1 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        {!archived ? (
          <Button size="icon" variant="ghost" className="size-8" onClick={() => setEditing(true)} aria-label={`Renomear ${name}`}>
            <Pencil />
          </Button>
        ) : null}
        <Button size="icon" variant="ghost" className="size-8" disabled={pending} onClick={onArchive} aria-label={archived ? `Reativar ${name}` : `Arquivar ${name}`} title={archived ? "Reativar" : "Arquivar (o histórico é mantido)"}>
          {archived ? <ArchiveRestore /> : <Archive />}
        </Button>
      </div>
    </div>
  );
}

function AddInline({ placeholder, pending, onAdd, big }: { placeholder: string; pending: boolean; onAdd: (name: string, done: () => void) => void; big?: boolean }) {
  const [value, setValue] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onAdd(value.trim(), () => setValue(""));
      }}
    >
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} maxLength={40} className={cn(big ? "max-w-sm" : "h-8 max-w-xs text-sm")} aria-label={placeholder} />
      <Button type="submit" size={big ? "md" : "sm"} variant="outline" disabled={pending || !value.trim()}>
        <Plus />
        Adicionar
      </Button>
    </form>
  );
}
