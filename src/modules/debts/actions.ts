"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import * as svc from "./service";

const refresh = () => {
  revalidatePath("/dividas", "layout");
  revalidatePath("/contas", "layout");
  revalidatePath("/movimentacoes");
  revalidatePath("/receitas-despesas");
  revalidatePath("/dashboard");
};
const done = <T extends { ok: boolean }>(r: T) => {
  if (r.ok) refresh();
  return r;
};

export const createDebtAction = async (input: unknown) =>
  done(
    await runAction(
      "debt.create",
      async (u) => (await svc.createDebt(db, u, input)).id,
      "Dívida cadastrada.",
    ),
  );
export const updateDebtAction = async (input: unknown) =>
  done(
    await runAction(
      "debt.update",
      (u) => svc.updateDebt(db, u, input),
      "Dívida atualizada.",
    ),
  );
export const setDebtArchivedAction = async (id: string, archived: boolean) =>
  done(
    await runAction(
      "debt.archive",
      (u) => svc.setDebtArchived(db, u, String(id), !!archived),
      archived ? "Dívida arquivada." : "Dívida reativada.",
    ),
  );
export const deleteDebtAction = async (id: string) =>
  done(
    await runAction(
      "debt.delete",
      (u) => svc.deleteDebt(db, u, String(id)),
      "Dívida excluída.",
    ),
  );
export const addDebtPaymentAction = async (input: unknown) =>
  done(
    await runAction(
      "debt.pay",
      (u) => svc.addDebtPayment(db, u, input),
      "Pagamento registrado.",
    ),
  );
export const adjustDebtAction = async (input: unknown) =>
  done(
    await runAction(
      "debt.adjust",
      (u) => svc.adjustDebtBalance(db, u, input),
      "Saldo devedor ajustado.",
    ),
  );
export const deleteDebtEntryAction = async (id: string) =>
  done(
    await runAction(
      "debt.entry.delete",
      (u) => svc.deleteDebtEntry(db, u, String(id)),
      "Registro excluído.",
    ),
  );
