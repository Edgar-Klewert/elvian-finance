import { z } from "zod";

/** Política de sessão. Valores em milissegundos. */
export const SESSION_POLICY = {
  absoluteTtlMs: 30 * 24 * 60 * 60 * 1000, // 30 dias
  idleTtlMs: 7 * 24 * 60 * 60 * 1000, // 7 dias sem uso
  pendingTotpTtlMs: 10 * 60 * 1000, // 10 min para digitar o código
  touchIntervalMs: 5 * 60 * 1000, // grava lastUsedAt no máximo a cada 5 min
} as const;

export const LOCKOUT_POLICY = {
  maxFailedAttempts: 10,
  lockMs: 15 * 60 * 1000,
} as const;

export interface SessionTimes {
  expiresAt: Date;
  idleExpiresAt: Date;
  lastUsedAt: Date;
}

export function newSessionTimes(now: Date, pendingTotp = false): SessionTimes {
  if (pendingTotp) {
    const t = new Date(now.getTime() + SESSION_POLICY.pendingTotpTtlMs);
    return { expiresAt: t, idleExpiresAt: t, lastUsedAt: now };
  }
  return {
    expiresAt: new Date(now.getTime() + SESSION_POLICY.absoluteTtlMs),
    idleExpiresAt: new Date(now.getTime() + SESSION_POLICY.idleTtlMs),
    lastUsedAt: now,
  };
}

export function isSessionExpired(s: Pick<SessionTimes, "expiresAt" | "idleExpiresAt">, now: Date): boolean {
  return s.expiresAt <= now || s.idleExpiresAt <= now;
}

/** Retorna os novos horários se a sessão deve ser "tocada" (janela deslizante), ou null. */
export function slideSession(s: SessionTimes, now: Date): Pick<SessionTimes, "idleExpiresAt" | "lastUsedAt"> | null {
  if (now.getTime() - s.lastUsedAt.getTime() < SESSION_POLICY.touchIntervalMs) return null;
  const idle = new Date(Math.min(now.getTime() + SESSION_POLICY.idleTtlMs, s.expiresAt.getTime()));
  return { idleExpiresAt: idle, lastUsedAt: now };
}

export function isLocked(lockedUntil: Date | null, now: Date): boolean {
  return !!lockedUntil && lockedUntil > now;
}

export function nextLockState(failedCount: number, now: Date): { failedLoginCount: number; lockedUntil: Date | null } {
  const next = failedCount + 1;
  if (next >= LOCKOUT_POLICY.maxFailedAttempts) {
    return { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_POLICY.lockMs) };
  }
  return { failedLoginCount: next, lockedUntil: null };
}

export const passwordSchema = z
  .string()
  .min(12, "Use pelo menos 12 caracteres")
  .max(256, "Senha muito longa")
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v), "Misture letras maiúsculas e minúsculas")
  .refine((v) => /\d/.test(v) || /[^A-Za-z0-9]/.test(v), "Inclua um número ou símbolo");

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido").max(254),
  password: z.string().min(1, "Informe a senha").max(256),
});

export const totpCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s|-/g, ""))
    .pipe(z.string().regex(/^(\d{6}|[a-z0-9]{10})$/i, "Código inválido")),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Informe a senha atual").max(256),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { path: ["confirmPassword"], message: "As senhas não conferem" })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ["newPassword"], message: "A nova senha deve ser diferente" });
