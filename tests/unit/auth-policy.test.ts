import { describe, expect, it } from "vitest";
import {
  changePasswordSchema, isLocked, isSessionExpired, LOCKOUT_POLICY, newSessionTimes, nextLockState, passwordSchema, SESSION_POLICY, slideSession,
} from "@/modules/auth/domain/policy";

const t0 = new Date("2026-01-01T12:00:00Z");
const plus = (ms: number) => new Date(t0.getTime() + ms);

describe("política de sessão", () => {
  it("sessão completa tem expiração absoluta e ociosa", () => {
    const s = newSessionTimes(t0);
    expect(s.expiresAt).toEqual(plus(SESSION_POLICY.absoluteTtlMs));
    expect(s.idleExpiresAt).toEqual(plus(SESSION_POLICY.idleTtlMs));
  });

  it("sessão pendente de 2FA dura só 10 minutos", () => {
    const s = newSessionTimes(t0, true);
    expect(s.expiresAt).toEqual(plus(10 * 60 * 1000));
  });

  it("expira por inatividade ou por prazo absoluto", () => {
    const s = newSessionTimes(t0);
    expect(isSessionExpired(s, plus(SESSION_POLICY.idleTtlMs - 1))).toBe(false);
    expect(isSessionExpired(s, plus(SESSION_POLICY.idleTtlMs))).toBe(true);
    expect(isSessionExpired({ ...s, idleExpiresAt: plus(SESSION_POLICY.absoluteTtlMs * 2) }, plus(SESSION_POLICY.absoluteTtlMs))).toBe(true);
  });

  it("janela deslizante não grava a cada requisição e nunca passa do prazo absoluto", () => {
    const s = newSessionTimes(t0);
    expect(slideSession(s, plus(60_000))).toBeNull();
    const slid = slideSession(s, plus(SESSION_POLICY.touchIntervalMs));
    expect(slid?.idleExpiresAt).toEqual(plus(SESSION_POLICY.touchIntervalMs + SESSION_POLICY.idleTtlMs));
    const late = { ...s, lastUsedAt: plus(SESSION_POLICY.absoluteTtlMs - 2 * 86400000) };
    expect(slideSession(late, plus(SESSION_POLICY.absoluteTtlMs - 86400000))?.idleExpiresAt).toEqual(s.expiresAt);
  });
});

describe("bloqueio por tentativas", () => {
  it("bloqueia após o máximo de falhas e zera o contador", () => {
    let state = { failedLoginCount: 0, lockedUntil: null as Date | null };
    for (let i = 0; i < LOCKOUT_POLICY.maxFailedAttempts - 1; i++) state = nextLockState(state.failedLoginCount, t0);
    expect(state.lockedUntil).toBeNull();
    state = nextLockState(state.failedLoginCount, t0);
    expect(state.lockedUntil).toEqual(plus(LOCKOUT_POLICY.lockMs));
    expect(state.failedLoginCount).toBe(0);
    expect(isLocked(state.lockedUntil, plus(LOCKOUT_POLICY.lockMs - 1))).toBe(true);
    expect(isLocked(state.lockedUntil, plus(LOCKOUT_POLICY.lockMs))).toBe(false);
  });
});

describe("política de senha", () => {
  it.each(["curta1A", "somenteminusculas123", "SOMENTEMAIUSCULAS123", "SemNumeroNemSimbolo"])("recusa %s", (p) => {
    expect(passwordSchema.safeParse(p).success).toBe(false);
  });
  it("aceita senha forte", () => {
    expect(passwordSchema.safeParse("Correta-Cavalo-Bateria").success).toBe(true);
  });
  it("exige confirmação igual e senha nova diferente", () => {
    expect(changePasswordSchema.safeParse({ currentPassword: "Abc-defghijkl1", newPassword: "Abc-defghijkl1", confirmPassword: "Abc-defghijkl1" }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "Nova-Senha-Forte1", confirmPassword: "Outra" }).success).toBe(false);
  });
});
