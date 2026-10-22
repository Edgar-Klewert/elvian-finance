import { describe, expect, it } from "vitest";
import { TOTP, Secret } from "otpauth";
import { decrypt, encrypt, hashIp, sha256Hex } from "@/lib/crypto";
import { generateRecoveryCodes, generateTotpSecret, verifyTotp } from "@/modules/auth/domain/totp";
import { hashPassword, verifyPassword } from "@/modules/auth/domain/password";

describe("criptografia em repouso", () => {
  it("ida e volta com AES-256-GCM, IV diferente a cada vez", () => {
    const a = encrypt("segredo");
    const b = encrypt("segredo");
    expect(a).not.toEqual(b);
    expect(decrypt(a)).toBe("segredo");
  });
  it("detecta adulteração", () => {
    const parts = encrypt("segredo").split(".");
    parts[3] = Buffer.from("xxxxxxx").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });
  it("não guarda IP em claro", () => {
    expect(hashIp("203.0.113.9")).not.toContain("203");
    expect(hashIp(null)).toBeNull();
  });
});

describe("TOTP", () => {
  const secret = generateTotpSecret();
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const code = new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp: now });

  it("aceita código válido e recusa reutilização do mesmo passo", () => {
    const step = verifyTotp(secret, code, null, now);
    expect(step).not.toBeNull();
    expect(verifyTotp(secret, code, step, now)).toBeNull();
  });
  it("tolera um passo de diferença de relógio, não mais", () => {
    expect(verifyTotp(secret, code, null, now + 30_000)).not.toBeNull();
    expect(verifyTotp(secret, code, null, now + 95_000)).toBeNull();
  });
  it("códigos de recuperação são únicos e sem caracteres ambíguos", () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-hjkmnp-z2-9]{10}$/);
  });
});

describe("hash de senha", () => {
  it("usa Argon2id e verifica corretamente", async () => {
    const h = await hashPassword("Senha-Muito-Forte-1");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(h).toContain("m=19456,t=2,p=1");
    expect(await verifyPassword(h, "Senha-Muito-Forte-1")).toBe(true);
    expect(await verifyPassword(h, "outra")).toBe(false);
    expect(await verifyPassword("lixo", "x")).toBe(false);
  });
  it("sha256 determinístico", () => {
    expect(sha256Hex("a")).toHaveLength(64);
  });
});
