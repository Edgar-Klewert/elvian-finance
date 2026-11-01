"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/sheet";
import { undoImportAction } from "../actions";

export function UndoImportButton({ batchId, disabled }: { batchId: string; disabled?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button size="sm" variant="ghost" disabled={pending || disabled} onClick={() => setOpen(true)}>
        <Undo2 />
        Desfazer
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Desfazer esta importação?"
        description="Todos os lançamentos criados por ela serão excluídos e os saldos recalculados. Você pode importar o arquivo de novo depois."
        confirmLabel="Desfazer importação"
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const r = await undoImportAction(batchId);
            if (r.ok) toast.success(r.message ?? "Desfeito.");
            else toast.error(r.error);
            setOpen(false);
            router.refresh();
          })
        }
      />
    </>
  );
}
