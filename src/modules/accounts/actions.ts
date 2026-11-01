"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import * as svc from "./service";

const refresh = () => {
  revalidatePath("/contas", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/movimentacoes");
};

export async function createAccountAction(input: unknown) {
  const r = await runAction("account.create", async (userId) => (await svc.createAccount(db, userId, input)).id, "Conta criada.");
  if (r.ok) refresh();
  return r;
}

export async function updateAccountAction(input: unknown) {
  const r = await runAction("account.update", (userId) => svc.updateAccount(db, userId, input), "Conta atualizada.");
  if (r.ok) refresh();
  return r;
}

export async function setAccountArchivedAction(id: string, archived: boolean) {
  const r = await runAction("account.archive", (userId) => svc.setAccountArchived(db, userId, String(id), !!archived), archived ? "Conta arquivada." : "Conta reativada.");
  if (r.ok) refresh();
  return r;
}

export async function deleteAccountAction(id: string) {
  const r = await runAction("account.delete", (userId) => svc.deleteEmptyAccount(db, userId, String(id)), "Conta excluída.");
  if (r.ok) refresh();
  return r;
}

export async function adjustBalanceAction(input: unknown) {
  const r = await runAction("account.adjust", async (userId) => {
    const res = await svc.adjustBalance(db, userId, input);
    return { created: res.created, delta: res.delta.toFixed(2) };
  });
  if (r.ok) refresh();
  return r;
}
