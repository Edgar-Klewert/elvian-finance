import type { Db } from "@/lib/db";
import { decrypt, encrypt, hashIp, randomToken, sha256Hex } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { consumeRateLimit, RATE_LIMITS, resetRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import { authRepository } from "./repository";
import { isLocked, isSessionExpired, newSessionTimes, nextLockState, slideSession } from "./domain/policy";
import { getDummyHash, hashPassword, verifyPassword } from "./domain/password";
import { generateRecoveryCodes, generateTotpSecret, totpUri, verifyTotp } from "./domain/totp";

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  totpEnabled: boolean;
}

export interface ValidSession {
  sessionId: string;
  user: SessionUser;
  pendingTotp: boolean;
}

/** Mensagem única para qualquer falha de login: não revela se o e-mail existe. */
const INVALID_CREDENTIALS = "E-mail ou senha incorretos.";

async function issueSession(db: Db, userId: string, passwordVersion: number, meta: ClientMeta, pendingTotp: boolean, now: Date) {
  const token = randomToken(32);
  const id = sha256Hex(token);
  const times = newSessionTimes(now, pendingTotp);
  await authRepository(db).createSession({
    id,
    userId,
    passwordVersion,
    pendingTotp,
    userAgent: meta.userAgent,
    ipHash: hashIp(meta.ip),
    ...times,
  });
  return { token, expiresAt: times.expiresAt };
}

export type LoginResult =
  | { status: "ok"; token: string; expiresAt: Date }
  | { status: "totp_required"; token: string; expiresAt: Date };

export async function login(db: Db, input: { email: string; password: string }, meta: ClientMeta, now = new Date()): Promise<LoginResult> {
  const repo = authRepository(db);
  const ipKey = hashIp(meta.ip) ?? "unknown";

  await consumeRateLimit(db, `login:ip:${ipKey}`, RATE_LIMITS.loginByIp, now);
  await consumeRateLimit(db, `login:ip-email:${ipKey}:${sha256Hex(input.email)}`, RATE_LIMITS.loginByIpAndEmail, now);

  const user = await repo.findUserByEmail(input.email);
  if (!user) {
    await verifyPassword(await getDummyHash(), input.password);
    await repo.audit({ action: "auth.login.failure", ipHash: hashIp(meta.ip), metadata: { reason: "unknown_user" } });
    throw new AppError("INVALID_CREDENTIALS", INVALID_CREDENTIALS, 401);
  }

  if (isLocked(user.lockedUntil, now)) {
    await repo.audit({ userId: user.id, action: "auth.login.locked", ipHash: hashIp(meta.ip) });
    throw new AppError("LOCKED", "Conta temporariamente bloqueada por excesso de tentativas. Tente mais tarde.", 423);
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    await db.user.update({ where: { id: user.id }, data: nextLockState(user.failedLoginCount, now) });
    await repo.audit({ userId: user.id, action: "auth.login.failure", ipHash: hashIp(meta.ip), metadata: { reason: "bad_password" } });
    throw new AppError("INVALID_CREDENTIALS", INVALID_CREDENTIALS, 401);
  }

  await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
  await resetRateLimit(db, `login:ip-email:${ipKey}:${sha256Hex(input.email)}`);

  const pendingTotp = !!user.totpEnabledAt;
  const session = await issueSession(db, user.id, user.passwordVersion, meta, pendingTotp, now);

  if (pendingTotp) {
    await repo.audit({ userId: user.id, action: "auth.login.password_ok_totp_pending", ipHash: hashIp(meta.ip) });
    return { status: "totp_required", ...session };
  }

  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
  await repo.audit({ userId: user.id, action: "auth.login.success", ipHash: hashIp(meta.ip) });
  return { status: "ok", ...session };
}

/** Segunda etapa: troca a sessão pendente por uma sessão completa (rotação de token). */
export async function completeTotpLogin(db: Db, pendingToken: string, code: string, meta: ClientMeta, now = new Date()) {
  const repo = authRepository(db);
  const id = sha256Hex(pendingToken);
  await consumeRateLimit(db, `totp:${id}`, RATE_LIMITS.totp, now);

  const session = await repo.findSession(id);
  if (!session || !session.pendingTotp || isSessionExpired(session, now)) {
    throw new AppError("SESSION_EXPIRED", "A verificação expirou. Entre novamente.", 401);
  }
  const user = await repo.findUserById(session.userId);
  if (!user?.totpSecretEnc || !user.totpEnabledAt) throw new AppError("SESSION_EXPIRED", "Entre novamente.", 401);

  const accepted = await checkSecondFactor(db, user.id, decrypt(user.totpSecretEnc), user.totpLastStep, code, now);
  if (!accepted) {
    await repo.audit({ userId: user.id, action: "auth.totp.failure", ipHash: hashIp(meta.ip) });
    throw new AppError("INVALID_CODE", "Código inválido.", 401);
  }

  await repo.deleteSession(id);
  const full = await issueSession(db, user.id, user.passwordVersion, meta, false, now);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
  await repo.audit({ userId: user.id, action: "auth.login.success", ipHash: hashIp(meta.ip), metadata: { factor: accepted } });
  return full;
}

/** Aceita código TOTP (6 dígitos) ou código de recuperação (10 caracteres, uso único). */
async function checkSecondFactor(db: Db, userId: string, secret: string, lastStep: number | null, code: string, now: Date): Promise<"totp" | "recovery" | null> {
  if (/^\d{6}$/.test(code)) {
    const step = verifyTotp(secret, code, lastStep, now.getTime());
    if (step === null) return null;
    await db.user.update({ where: { id: userId }, data: { totpLastStep: step } });
    return "totp";
  }
  const codeHash = sha256Hex(code.toLowerCase());
  const { count } = await db.recoveryCode.updateMany({ where: { userId, codeHash, usedAt: null }, data: { usedAt: now } });
  return count === 1 ? "recovery" : null;
}

/**
 * Valida o token do cookie. Rejeita sessões expiradas, de versão de senha antiga
 * ou ainda pendentes de 2FA (a menos que allowPending).
 */
export async function validateSession(db: Db, token: string | undefined, now = new Date(), allowPending = false): Promise<ValidSession | null> {
  if (!token || token.length < 32 || token.length > 128) return null;
  const repo = authRepository(db);
  const id = sha256Hex(token);
  const session = await repo.findSession(id);
  if (!session) return null;

  if (isSessionExpired(session, now) || session.passwordVersion !== session.user.passwordVersion) {
    await repo.deleteSession(id);
    return null;
  }
  if (session.pendingTotp && !allowPending) return null;

  const slide = slideSession(session, now);
  if (slide) await repo.touchSession(id, slide);

  return {
    sessionId: id,
    pendingTotp: session.pendingTotp,
    user: { id: session.user.id, email: session.user.email, name: session.user.name, totpEnabled: !!session.user.totpEnabledAt },
  };
}

export async function logout(db: Db, token: string | undefined) {
  if (!token) return;
  const repo = authRepository(db);
  const id = sha256Hex(token);
  const s = await repo.findSession(id);
  await repo.deleteSession(id);
  if (s) await repo.audit({ userId: s.userId, action: "auth.logout" });
}

export async function listSessions(db: Db, userId: string, currentSessionId: string, now = new Date()) {
  const rows = await authRepository(db).listSessions(userId, now);
  return rows.map((r) => ({
    id: r.id.slice(0, 16), // id público curto; o completo nunca sai do servidor
    current: r.id === currentSessionId,
    device: describeUserAgent(r.userAgent),
    createdAt: r.createdAt,
    lastUsedAt: r.lastUsedAt,
    expiresAt: r.expiresAt,
  }));
}

export async function revokeSession(db: Db, userId: string, publicId: string, currentSessionId: string) {
  if (!/^[a-f0-9]{16}$/.test(publicId)) throw new AppError("NOT_FOUND", "Sessão não encontrada.", 404);
  const sessions = await db.session.findMany({ where: { userId, id: { startsWith: publicId } }, select: { id: true } });
  const target = sessions[0];
  if (!target) throw new AppError("NOT_FOUND", "Sessão não encontrada.", 404);
  if (target.id === currentSessionId) throw new AppError("CURRENT", "Para encerrar esta sessão, use Sair.", 400);
  await authRepository(db).deleteSessionOfUser(userId, target.id);
  await authRepository(db).audit({ userId, action: "auth.session.revoke", entity: "Session" });
}

export async function revokeOtherSessions(db: Db, userId: string, currentSessionId: string) {
  const { count } = await authRepository(db).deleteOtherSessions(userId, currentSessionId);
  await authRepository(db).audit({ userId, action: "auth.session.revoke_others", metadata: { count } });
  return count;
}

/** Troca a senha, invalida todas as outras sessões e emite uma nova sessão para este dispositivo. */
export async function changePassword(db: Db, userId: string, input: { currentPassword: string; newPassword: string }, meta: ClientMeta, now = new Date()) {
  await consumeRateLimit(db, `pwchange:${userId}`, RATE_LIMITS.passwordChange, now);
  const user = await authRepository(db).findUserById(userId);
  if (!user) throw new AppError("NOT_FOUND", "Usuário não encontrado.", 404);
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    await authRepository(db).audit({ userId, action: "auth.password.change_failure" });
    throw new AppError("INVALID_PASSWORD", "Senha atual incorreta.", 400);
  }
  const passwordHash = await hashPassword(input.newPassword);
  const updated = await db.$transaction(async (tx) => {
    const u = await tx.user.update({ where: { id: userId }, data: { passwordHash, passwordVersion: { increment: 1 } } });
    await tx.session.deleteMany({ where: { userId } });
    return u;
  });
  const session = await issueSession(db, userId, updated.passwordVersion, meta, false, now);
  await authRepository(db).audit({ userId, action: "auth.password.change" });
  return session;
}

// ---------- 2FA ----------

export async function beginTotpSetup(db: Db, userId: string) {
  const user = await authRepository(db).findUserById(userId);
  if (!user) throw new AppError("NOT_FOUND", "Usuário não encontrado.", 404);
  if (user.totpEnabledAt) throw new AppError("ALREADY_ENABLED", "A verificação em duas etapas já está ativa.");
  const secret = generateTotpSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecretEnc: encrypt(secret), totpLastStep: null } });
  return { secret, uri: totpUri(secret, user.email) };
}

export async function confirmTotpSetup(db: Db, userId: string, code: string, now = new Date()) {
  await consumeRateLimit(db, `totp-setup:${userId}`, RATE_LIMITS.totp, now);
  const user = await authRepository(db).findUserById(userId);
  if (!user?.totpSecretEnc || user.totpEnabledAt) throw new AppError("NO_PENDING", "Inicie a configuração novamente.");
  const step = verifyTotp(decrypt(user.totpSecretEnc), code, null, now.getTime());
  if (step === null) throw new AppError("INVALID_CODE", "Código inválido. Confira o horário do celular.");

  const codes = generateRecoveryCodes();
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { totpEnabledAt: now, totpLastStep: step } }),
    db.recoveryCode.deleteMany({ where: { userId } }),
    db.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: sha256Hex(c) })) }),
  ]);
  await authRepository(db).audit({ userId, action: "auth.totp.enable" });
  return { recoveryCodes: codes };
}

export async function disableTotp(db: Db, userId: string, password: string, now = new Date()) {
  await consumeRateLimit(db, `totp-disable:${userId}`, RATE_LIMITS.totp, now);
  const user = await authRepository(db).findUserById(userId);
  if (!user) throw new AppError("NOT_FOUND", "Usuário não encontrado.", 404);
  if (!(await verifyPassword(user.passwordHash, password))) throw new AppError("INVALID_PASSWORD", "Senha incorreta.");
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { totpEnabledAt: null, totpSecretEnc: null, totpLastStep: null } }),
    db.recoveryCode.deleteMany({ where: { userId } }),
  ]);
  await authRepository(db).audit({ userId, action: "auth.totp.disable" });
}

// ---------- Administração (CLI) ----------

/** Cria o único usuário permitido. Usado apenas pelo script de linha de comando. */
export async function createOwner(db: Db, input: { email: string; name?: string; password: string }, allowedEmail: string) {
  const email = input.email.trim().toLowerCase();
  if (email !== allowedEmail.trim().toLowerCase()) {
    throw new AppError("NOT_ALLOWED", "Este e-mail não é o ALLOWED_USER_EMAIL configurado.");
  }
  if ((await authRepository(db).countUsers()) > 0) {
    throw new AppError("EXISTS", "Já existe um usuário. Esta versão permite apenas um.");
  }
  const user = await db.user.create({
    data: { email, name: input.name, passwordHash: await hashPassword(input.password), settings: { create: {} } },
  });
  await authRepository(db).audit({ userId: user.id, action: "auth.owner.create" });
  logger.info({ userId: user.id }, "owner created");
  return user;
}

export async function resetOwnerPassword(db: Db, email: string, password: string) {
  const user = await authRepository(db).findUserByEmail(email.trim().toLowerCase());
  if (!user) throw new AppError("NOT_FOUND", "Usuário não encontrado.");
  await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(password), passwordVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null },
    }),
    db.session.deleteMany({ where: { userId: user.id } }),
  ]);
  await authRepository(db).audit({ userId: user.id, action: "auth.password.reset_cli" });
}

function describeUserAgent(ua: string | null): string {
  if (!ua) return "Dispositivo desconhecido";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}
