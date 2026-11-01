"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import * as svc from "./service";

const refresh = () => {
  revalidatePath("/movimentacoes");
  revalidatePath("/receitas-despesas");
  revalidatePath("/contas", "layout");
  revalidatePath("/dashboard");
};

export async function createTransactionAction(input: unknown) {
  const r = await runAction("transaction.create", (userId) => svc.createTransaction(db, userId, input), "Lançamento registrado.");
  if (r.ok) refresh();
  return r;
}

export async function updateTransactionAction(input: unknown) {
  const r = await runAction("transaction.update", (userId) => svc.updateTransaction(db, userId, input), "Lançamento atualizado.");
  if (r.ok) refresh();
  return r;
}

export async function deleteTransactionAction(id: string) {
  const r = await runAction("transaction.delete", (userId) => svc.deleteTransaction(db, userId, String(id)), "Lançamento excluído.");
  if (r.ok) refresh();
  return r;
}

const MAX_FILE_BYTES = 1_500_000;

function readCsv(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new AppError("NO_FILE", "Escolha um arquivo .csv.");
  if (file.size > MAX_FILE_BYTES) throw new AppError("TOO_BIG", "Arquivo muito grande (máximo 1,5 MB).");
  if (!/\.(csv|txt)$/i.test(file.name)) throw new AppError("TYPE", "Envie um arquivo .csv.");
  return file;
}

async function decode(file: File) {
  const buf = Buffer.from(await file.arrayBuffer());
  // Extratos antigos vêm em Latin-1 (Windows-1252); UTF-8 inválido indica isso.
  const utf8 = buf.toString("utf8");
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(buf) : utf8;
}

export async function previewImportAction(form: FormData) {
  return runAction("import.preview", async (userId) => {
    await consumeRateLimit(db, `import:${userId}`, RATE_LIMITS.import);
    const file = readCsv(form);
    return svc.previewImport(db, userId, String(form.get("accountId") ?? ""), await decode(file));
  });
}

export async function commitImportAction(form: FormData) {
  const r = await runAction("import.commit", async (userId) => {
    const file = readCsv(form);
    return svc.commitImport(db, userId, String(form.get("accountId") ?? ""), await decode(file), file.name);
  });
  if (r.ok) refresh();
  return r;
}

export async function undoImportAction(batchId: string) {
  const r = await runAction("import.undo", (userId) => svc.undoImport(db, userId, String(batchId)), "Importação desfeita.");
  if (r.ok) refresh();
  return r;
}
