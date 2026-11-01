"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import * as svc from "./service";

const refresh = () => revalidatePath("/configuracoes/categorias");

export async function createCategoryAction(input: unknown) {
  const r = await runAction("category.create", async (userId) => (await svc.createCategory(db, userId, input)).id, "Categoria criada.");
  if (r.ok) refresh();
  return r;
}

export async function renameCategoryAction(input: unknown) {
  const r = await runAction("category.rename", (userId) => svc.renameCategory(db, userId, input), "Categoria renomeada.");
  if (r.ok) refresh();
  return r;
}

export async function setCategoryArchivedAction(id: string, archived: boolean) {
  const r = await runAction("category.archive", (userId) => svc.setCategoryArchived(db, userId, String(id), !!archived), archived ? "Categoria arquivada." : "Categoria reativada.");
  if (r.ok) refresh();
  return r;
}
