import "server-only";
import { cookies } from "next/headers";
import { isHttps } from "@/lib/env";

/**
 * Em HTTPS usamos o prefixo __Host- (exige Secure, Path=/ e nenhum Domain),
 * o que impede subdomínios de sobrescreverem o cookie.
 */
export const sessionCookieName = () => (isHttps() ? "__Host-pfh_session" : "pfh_session");

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(sessionCookieName(), token, {
    httpOnly: true,
    secure: isHttps(),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    priority: "high",
  });
}

export async function getSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(sessionCookieName())?.value;
}

export async function clearSessionCookie() {
  (await cookies()).delete(sessionCookieName());
}
