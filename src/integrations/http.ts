import { logger } from "@/lib/logger";

/** GET JSON com tempo limite. Erros de rede viram null (o chamador decide a mensagem). */
export async function getJson(url: string, opts: { timeoutMs?: number; headers?: Record<string, string> } = {}): Promise<{ status: number; body: unknown } | null> {
  try {
    const res = await fetch(url, { headers: { accept: "application/json", ...opts.headers }, signal: AbortSignal.timeout(opts.timeoutMs ?? 8000), cache: "no-store" });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: res.status, body };
  } catch (e) {
    // Nunca registra a URL completa: ela pode conter a chave da API.
    logger.warn({ host: new URL(url).host, err: e instanceof Error ? e.name : "unknown" }, "provider request failed");
    return null;
  }
}
