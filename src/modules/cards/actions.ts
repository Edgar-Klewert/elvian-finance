"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import * as svc from "./service";

const refresh = () => {
  revalidatePath("/cartoes", "layout");
  revalidatePath("/contas", "layout");
  revalidatePath("/movimentacoes");
  revalidatePath("/receitas-despesas");
  revalidatePath("/dashboard");
};
const done = <T extends { ok: boolean }>(r: T) => {
  if (r.ok) refresh();
  return r;
};

export const createCardAction = async (input: unknown) => done(await runAction("card.create", async (u) => (await svc.createCard(db, u, input)).id, "Cartão cadastrado."));
export const updateCardAction = async (input: unknown) => done(await runAction("card.update", (u) => svc.updateCard(db, u, input), "Cartão atualizado."));
export const setCardArchivedAction = async (id: string, archived: boolean) => done(await runAction("card.archive", (u) => svc.setCardArchived(db, u, String(id), !!archived), archived ? "Cartão arquivado." : "Cartão reativado."));
export const deleteCardAction = async (id: string) => done(await runAction("card.delete", (u) => svc.deleteCard(db, u, String(id)), "Cartão excluído."));
export const addPurchaseAction = async (input: unknown) => done(await runAction("card.purchase", (u) => svc.addPurchase(db, u, input), "Compra registrada."));
export const deletePurchaseAction = async (id: string) => done(await runAction("card.purchase.delete", (u) => svc.deletePurchase(db, u, String(id)), "Compra excluída."));
export const payInvoiceAction = async (input: unknown) => done(await runAction("card.pay", (u) => svc.payInvoice(db, u, input), "Pagamento registrado."));
export const deleteInvoicePaymentAction = async (id: string) => done(await runAction("card.pay.delete", (u) => svc.deleteInvoicePayment(db, u, String(id)), "Pagamento excluído."));
