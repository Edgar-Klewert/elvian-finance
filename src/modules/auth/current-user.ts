import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { validateSession, type ValidSession } from "./service";
import { getSessionToken } from "./session-cookie";

/** Sessão da requisição atual (memoizada por requisição). */
export const getCurrentSession = cache(async (): Promise<ValidSession | null> => {
  return validateSession(db, await getSessionToken());
});

/**
 * Exige usuário autenticado. Chame em TODA página, Server Action e Route Handler
 * que lide com dados — o middleware sozinho não é fronteira de segurança.
 */
export async function requireSession(): Promise<ValidSession> {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  return session;
}
