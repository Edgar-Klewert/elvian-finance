"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { consumeRateLimit } from "@/lib/rate-limit";
import { resetBenchmarkAttempts } from "@/modules/benchmarks/service";
import * as svc from "./credentials";

// Tentativas com senha: limite próprio, além do limite geral das ações.
const LIMIT = { limit: 5, windowSeconds: 15 * 60 };

const refresh = () => {
  resetBenchmarkAttempts();
  revalidatePath("/configuracoes", "layout");
  revalidatePath("/investimentos", "layout");
};

export async function saveApiKeyAction(input: unknown) {
  const r = await runAction("apikey.save", async (userId) => {
    await consumeRateLimit(db, `apikey:${userId}`, LIMIT);
    return svc.saveCredential(db, userId, input);
  });
  if (r.ok) refresh();
  return r;
}

export async function deleteApiKeyAction(input: unknown) {
  const r = await runAction(
    "apikey.delete",
    async (userId) => {
      await consumeRateLimit(db, `apikey:${userId}`, LIMIT);
      await svc.deleteCredential(db, userId, input);
    },
    "Chave removida.",
  );
  if (r.ok) refresh();
  return r;
}
