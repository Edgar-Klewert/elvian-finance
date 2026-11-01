import "server-only";
import { ZodError } from "zod";
import { AppError, fail, ok, type ActionResult } from "./errors";
import { logger } from "./logger";
import { requireSession } from "@/modules/auth";
import { db } from "./db";
import { consumeRateLimit, RATE_LIMITS } from "./rate-limit";

/**
 * Envelope padrão das Server Actions de dados:
 * exige sessão, aplica rate limit, converte erros em mensagens seguras.
 */
export async function runAction<T>(name: string, fn: (userId: string) => Promise<T>, message?: string): Promise<ActionResult<T>> {
  const session = await requireSession();
  try {
    await consumeRateLimit(db, `action:${session.user.id}`, RATE_LIMITS.sensitive);
    return ok(await fn(session.user.id), message);
  } catch (e) {
    if (e instanceof ZodError) {
      return fail("Confira os campos destacados.", e.flatten().fieldErrors as Record<string, string[]>);
    }
    if (e instanceof AppError) return fail(e.message);
    logger.error({ action: name, err: e instanceof Error ? { name: e.name, message: e.message } : "unknown" }, "action failed");
    return fail("Não foi possível concluir. Tente novamente.");
  }
}
