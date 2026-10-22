import { Secret, TOTP } from "otpauth";
import { randomBytes } from "node:crypto";

const PERIOD = 30;

export function generateTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function totpUri(secretBase32: string, account: string, issuer = "Personal Finance Hub"): string {
  return new TOTP({ issuer, label: account, secret: Secret.fromBase32(secretBase32), period: PERIOD, digits: 6, algorithm: "SHA1" }).toString();
}

/**
 * Valida o código aceitando ±1 passo de relógio.
 * Retorna o passo usado (para impedir reutilização) ou null.
 */
export function verifyTotp(secretBase32: string, code: string, lastStep: number | null, now = Date.now()): number | null {
  const totp = new TOTP({ secret: Secret.fromBase32(secretBase32), period: PERIOD, digits: 6, algorithm: "SHA1" });
  const delta = totp.validate({ token: code, timestamp: now, window: 1 });
  if (delta === null) return null;
  const step = Math.floor(now / 1000 / PERIOD) + delta;
  if (lastStep !== null && step <= lastStep) return null;
  return step;
}

/** 10 códigos de recuperação de 10 caracteres (exibidos uma única vez). */
export function generateRecoveryCodes(count = 10, length = 10): string[] {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const max = 256 - (256 % alphabet.length); // amostragem por rejeição: sem viés
  return Array.from({ length: count }, () => {
    let out = "";
    while (out.length < length) {
      for (const b of randomBytes(length * 2)) {
        if (b < max && out.length < length) out += alphabet[b % alphabet.length];
      }
    }
    return out;
  });
}
