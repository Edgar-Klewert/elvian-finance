import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { TOTP, Secret } from "otpauth";
import { db } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { AppError, RateLimitError } from "@/lib/errors";
import * as auth from "@/modules/auth/service";
import { LOCKOUT_POLICY } from "@/modules/auth/domain/policy";

const EMAIL = "owner@example.test";
const PASSWORD = "Senha-Forte-De-Teste-1";
const meta = (ip = "198.51.100.7") => ({ ip, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130" });

async function reset() {
  await db.$executeRawUnsafe('TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE');
}

beforeEach(async () => {
  await reset();
  await auth.createOwner(db, { email: EMAIL, name: "Titular Teste", password: PASSWORD }, EMAIL);
});

afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("usuário único", () => {
  it("recusa segundo usuário e e-mail não autorizado", async () => {
    await expect(auth.createOwner(db, { email: EMAIL, password: PASSWORD }, EMAIL)).rejects.toThrow(AppError);
    await reset();
    await expect(auth.createOwner(db, { email: "outro@example.test", password: PASSWORD }, EMAIL)).rejects.toThrow(/ALLOWED_USER_EMAIL/);
  });
});

describe("login e sessão", () => {
  it("login correto cria sessão e o token não é gravado em claro", async () => {
    const r = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta());
    expect(r.status).toBe("ok");
    const rows = await db.session.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(r.token);
    const s = await auth.validateSession(db, r.token);
    expect(s?.user.email).toBe(EMAIL);
  });

  it("mesma mensagem para usuário inexistente e senha errada", async () => {
    const a = await auth.login(db, { email: "nao@existe.test", password: "x" }, meta("10.0.0.1")).catch((e) => e);
    const b = await auth.login(db, { email: EMAIL, password: "errada" }, meta("10.0.0.2")).catch((e) => e);
    expect(a.message).toBe(b.message);
  });

  it("bloqueia a conta após falhas repetidas, mesmo vindo de IPs diferentes", async () => {
    for (let i = 0; i < LOCKOUT_POLICY.maxFailedAttempts; i++) {
      await auth.login(db, { email: EMAIL, password: "errada" }, meta(`10.1.0.${i}`)).catch(() => undefined);
    }
    await expect(auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.2.0.1"))).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("limita tentativas por IP + e-mail", async () => {
    for (let i = 0; i < 5; i++) await auth.login(db, { email: EMAIL, password: "errada" }, meta()).catch(() => undefined);
    await expect(auth.login(db, { email: EMAIL, password: PASSWORD }, meta())).rejects.toBeInstanceOf(RateLimitError);
  });

  it("logout invalida a sessão", async () => {
    const r = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta());
    await auth.logout(db, r.token);
    expect(await auth.validateSession(db, r.token)).toBeNull();
  });

  it("sessão expirada é removida", async () => {
    const r = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta());
    const future = new Date(Date.now() + 31 * 86400000);
    expect(await auth.validateSession(db, r.token, future)).toBeNull();
    expect(await db.session.count()).toBe(0);
  });

  it("encerrar outras sessões mantém só a atual", async () => {
    const a = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.3.0.1"));
    const b = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.3.0.2"));
    const current = (await auth.validateSession(db, a.token))!;
    expect(await auth.revokeOtherSessions(db, current.user.id, current.sessionId)).toBe(1);
    expect(await auth.validateSession(db, a.token)).not.toBeNull();
    expect(await auth.validateSession(db, b.token)).toBeNull();
  });

  it("encerra sessão específica pelo id público e não a de outro usuário", async () => {
    const a = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.4.0.1"));
    const b = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.4.0.2"));
    const current = (await auth.validateSession(db, a.token))!;
    const list = await auth.listSessions(db, current.user.id, current.sessionId);
    const other = list.find((s) => !s.current)!;
    await expect(auth.revokeSession(db, "outro-usuario", other.id, current.sessionId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await auth.revokeSession(db, current.user.id, other.id, current.sessionId);
    expect(await auth.validateSession(db, b.token)).toBeNull();
  });
});

describe("troca de senha", () => {
  it("exige a senha atual, invalida todas as sessões antigas e emite uma nova", async () => {
    const a = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.5.0.1"));
    const b = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.5.0.2"));
    const s = (await auth.validateSession(db, a.token))!;
    await expect(auth.changePassword(db, s.user.id, { currentPassword: "errada", newPassword: "Nova-Senha-Forte-2" }, meta())).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    const fresh = await auth.changePassword(db, s.user.id, { currentPassword: PASSWORD, newPassword: "Nova-Senha-Forte-2" }, meta());
    expect(await auth.validateSession(db, a.token)).toBeNull();
    expect(await auth.validateSession(db, b.token)).toBeNull();
    expect(await auth.validateSession(db, fresh.token)).not.toBeNull();
    await expect(auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.5.0.9"))).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });
});

describe("verificação em duas etapas", () => {
  it("fluxo completo: ativar, login pendente, código, recuperação de uso único", async () => {
    const r0 = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.6.0.1"));
    const s0 = (await auth.validateSession(db, r0.token))!;
    const { secret } = await auth.beginTotpSetup(db, s0.user.id);
    const stored = await db.user.findUniqueOrThrow({ where: { id: s0.user.id } });
    expect(stored.totpSecretEnc).not.toContain(secret);
    expect(decrypt(stored.totpSecretEnc!)).toBe(secret);

    const totp = new TOTP({ secret: Secret.fromBase32(secret) });
    const t1 = new Date(Date.now() - 60_000);
    const { recoveryCodes } = await auth.confirmTotpSetup(db, s0.user.id, totp.generate({ timestamp: t1.getTime() }), t1);
    expect(recoveryCodes).toHaveLength(10);

    const pending = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.6.0.2"));
    expect(pending.status).toBe("totp_required");
    expect(await auth.validateSession(db, pending.token)).toBeNull(); // pendente não acessa o app
    expect(await auth.validateSession(db, pending.token, new Date(), true)).not.toBeNull();

    await expect(auth.completeTotpLogin(db, pending.token, "000000", meta())).rejects.toMatchObject({ code: "INVALID_CODE" });
    const full = await auth.completeTotpLogin(db, pending.token, totp.generate(), meta());
    expect(full.token).not.toBe(pending.token);
    expect(await auth.validateSession(db, pending.token, new Date(), true)).toBeNull();
    expect(await auth.validateSession(db, full.token)).not.toBeNull();

    const p2 = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.6.0.3"));
    await auth.completeTotpLogin(db, p2.token, recoveryCodes[0]!, meta());
    const p3 = await auth.login(db, { email: EMAIL, password: PASSWORD }, meta("10.6.0.4"));
    await expect(auth.completeTotpLogin(db, p3.token, recoveryCodes[0]!, meta())).rejects.toMatchObject({ code: "INVALID_CODE" });
  });
});

describe("auditoria", () => {
  it("não grava valores sensíveis nos metadados", async () => {
    await auth.login(db, { email: EMAIL, password: "errada" }, meta()).catch(() => undefined);
    const logs = await db.auditLog.findMany();
    const text = JSON.stringify(logs);
    expect(text).not.toContain("errada");
    expect(text).not.toContain("198.51.100.7");
  });
});
