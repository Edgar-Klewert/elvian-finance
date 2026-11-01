import type { Db } from "./db";
import { RateLimitError } from "./errors";

export interface RateLimitRule {
  /** Máximo de eventos permitidos na janela. */
  limit: number;
  /** Duração da janela em segundos. */
  windowSeconds: number;
}

export const RATE_LIMITS = {
  loginByIpAndEmail: { limit: 5, windowSeconds: 15 * 60 },
  loginByIp: { limit: 20, windowSeconds: 15 * 60 },
  totp: { limit: 5, windowSeconds: 10 * 60 },
  passwordChange: { limit: 5, windowSeconds: 60 * 60 },
  sensitive: { limit: 120, windowSeconds: 60 },
  import: { limit: 20, windowSeconds: 10 * 60 },
} satisfies Record<string, RateLimitRule>;

/**
 * Janela fixa em Postgres, atômica via INSERT ... ON CONFLICT.
 * Consome um evento e lança RateLimitError se o limite foi excedido.
 */
export async function consumeRateLimit(db: Db, key: string, rule: RateLimitRule, now = new Date()): Promise<void> {
  const expiresAt = new Date(now.getTime() + rule.windowSeconds * 1000);
  const rows = await db.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart", "expiresAt")
    VALUES (${key}, 1, ${now}, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN ${now} ELSE "RateLimitBucket"."windowStart" END,
      "expiresAt" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN ${expiresAt} ELSE "RateLimitBucket"."expiresAt" END
    RETURNING "count", "windowStart"
  `;
  const row = rows[0];
  if (row && row.count > rule.limit) {
    const retryAfter = Math.max(1, rule.windowSeconds - Math.floor((now.getTime() - row.windowStart.getTime()) / 1000));
    throw new RateLimitError(retryAfter);
  }
}

export async function resetRateLimit(db: Db, key: string): Promise<void> {
  await db.rateLimitBucket.deleteMany({ where: { key } });
}

export async function purgeExpiredRateLimits(db: Db, now = new Date()): Promise<number> {
  const { count } = await db.rateLimitBucket.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}
