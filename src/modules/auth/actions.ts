"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { AppError, fail, ok, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getRequestMeta } from "@/lib/request";
import { changePasswordSchema, loginSchema, totpCodeSchema } from "./domain/policy";
import * as auth from "./service";
import { clearSessionCookie, getSessionToken, setSessionCookie } from "./session-cookie";
import { requireSession } from "./current-user";
import { z } from "zod";

function handle(e: unknown): ActionResult<never> {
  if (e instanceof AppError) return fail(e.message);
  logger.error({ err: e instanceof Error ? { name: e.name, message: e.message } : "unknown" }, "auth action failed");
  return fail("Algo deu errado. Tente novamente.");
}

function fieldErrors(error: z.ZodError) {
  return fail("Confira os campos destacados.", error.flatten().fieldErrors as Record<string, string[]>);
}

export async function loginAction(_: unknown, formData: FormData): Promise<ActionResult<{ next: "dashboard" | "totp" }>> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    const result = await auth.login(db, parsed.data, await getRequestMeta());
    await setSessionCookie(result.token, result.expiresAt);
    return ok({ next: result.status === "ok" ? "dashboard" : "totp" });
  } catch (e) {
    return handle(e);
  }
}

export async function totpLoginAction(_: unknown, formData: FormData): Promise<ActionResult<null>> {
  const parsed = totpCodeSchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) return fieldErrors(parsed.error);
  const token = await getSessionToken();
  if (!token) return fail("A verificação expirou. Entre novamente.");
  try {
    const session = await auth.completeTotpLogin(db, token, parsed.data.code, await getRequestMeta());
    await setSessionCookie(session.token, session.expiresAt);
    return ok(null);
  } catch (e) {
    return handle(e);
  }
}

export async function logoutAction() {
  await auth.logout(db, await getSessionToken());
  await clearSessionCookie();
  redirect("/login");
}

export async function revokeSessionAction(publicId: string): Promise<ActionResult<null>> {
  const s = await requireSession();
  try {
    await auth.revokeSession(db, s.user.id, String(publicId), s.sessionId);
    revalidatePath("/configuracoes/seguranca");
    return ok(null, "Sessão encerrada.");
  } catch (e) {
    return handle(e);
  }
}

export async function revokeOtherSessionsAction(): Promise<ActionResult<{ count: number }>> {
  const s = await requireSession();
  try {
    const count = await auth.revokeOtherSessions(db, s.user.id, s.sessionId);
    revalidatePath("/configuracoes/seguranca");
    return ok({ count }, count ? `${count} sessão(ões) encerrada(s).` : "Não havia outras sessões ativas.");
  } catch (e) {
    return handle(e);
  }
}

export async function changePasswordAction(_: unknown, formData: FormData): Promise<ActionResult<null>> {
  const s = await requireSession();
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    const session = await auth.changePassword(db, s.user.id, parsed.data, await getRequestMeta());
    await setSessionCookie(session.token, session.expiresAt);
    revalidatePath("/configuracoes/seguranca");
    return ok(null, "Senha alterada. As outras sessões foram encerradas.");
  } catch (e) {
    return handle(e);
  }
}

export async function beginTotpSetupAction(): Promise<ActionResult<{ secret: string; qrDataUrl: string }>> {
  const s = await requireSession();
  try {
    const { secret, uri } = await auth.beginTotpSetup(db, s.user.id);
    const QRCode = await import("qrcode");
    const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
    return ok({ secret, qrDataUrl });
  } catch (e) {
    return handle(e);
  }
}

export async function confirmTotpSetupAction(_: unknown, formData: FormData): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  const s = await requireSession();
  const parsed = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Digite os 6 dígitos") }).safeParse({ code: formData.get("code") });
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    const r = await auth.confirmTotpSetup(db, s.user.id, parsed.data.code);
    revalidatePath("/configuracoes/seguranca");
    return ok(r);
  } catch (e) {
    return handle(e);
  }
}

export async function disableTotpAction(_: unknown, formData: FormData): Promise<ActionResult<null>> {
  const s = await requireSession();
  const parsed = z.object({ password: z.string().min(1, "Informe a senha").max(256) }).safeParse({ password: formData.get("password") });
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    await auth.disableTotp(db, s.user.id, parsed.data.password);
    revalidatePath("/configuracoes/seguranca");
    return ok(null, "Verificação em duas etapas desativada.");
  } catch (e) {
    return handle(e);
  }
}
