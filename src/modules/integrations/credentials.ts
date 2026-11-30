/**
 * Chaves de API por usuário (ex.: token da brapi). Regras:
 * - guardadas só criptografadas (AES-256-GCM com ENCRYPTION_KEY); nunca voltam para o navegador nem vão para logs;
 * - cadastrar, trocar e remover exigem a senha da conta (e respeitam limite de tentativas);
 * - antes de salvar, a chave é testada no provedor: chave recusada não é salva;
 * - cada mudança fica na auditoria, sem o valor.
 * Sem chave do usuário, vale a do .env do servidor (se houver).
 */
import { z } from "zod";
import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { decrypt, encrypt } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { verifyPassword } from "@/modules/auth/domain/password";
import { CREDENTIAL_PROVIDER_IDS, envCredentials, type CredentialProvider, type ProviderCredentials } from "@/integrations/contracts/credentials";
import { brapiProvider } from "@/integrations/quotes/brapi";
import { twelveDataProvider } from "@/integrations/quotes/twelve-data";

const providerSchema = z.enum(CREDENTIAL_PROVIDER_IDS as [CredentialProvider, ...CredentialProvider[]]);
const password = z.string().min(1, "Informe sua senha").max(200);

export const saveCredentialSchema = z.object({
  provider: providerSchema,
  key: z
    .string()
    .trim()
    .min(8, "Chave muito curta")
    .max(200, "Chave muito longa")
    .regex(/^[\x21-\x7e]+$/, "A chave não pode ter espaços nem acentos"),
  password,
});
export const deleteCredentialSchema = z.object({ provider: providerSchema, password });

/** Chaves para os provedores: a do usuário (descriptografada só aqui, no servidor) ou a do .env. */
export async function getCredentials(db: Db, userId: string): Promise<ProviderCredentials> {
  const out = envCredentials();
  const rows = await db.apiCredential.findMany({ where: { userId } });
  for (const r of rows) {
    try {
      out[r.provider as CredentialProvider] = decrypt(r.secretEnc);
    } catch {
      // ENCRYPTION_KEY trocada: a chave guardada ficou ilegível. Não derruba a página; o status mostra.
      logger.warn({ provider: r.provider }, "api credential could not be decrypted");
    }
  }
  return out;
}

export type CredentialStatus = { provider: CredentialProvider; source: "user" | "env" | "none"; updatedAt: Date | null; unreadable: boolean };

/** Situação de cada chave, sem expor o valor (nem parte dele). */
export async function credentialStatus(db: Db, userId: string): Promise<CredentialStatus[]> {
  const env = envCredentials();
  const rows = await db.apiCredential.findMany({ where: { userId } });
  return CREDENTIAL_PROVIDER_IDS.map((provider) => {
    const r = rows.find((x) => x.provider === provider);
    let unreadable = false;
    if (r) {
      try {
        decrypt(r.secretEnc);
      } catch {
        unreadable = true;
      }
    }
    return { provider, source: r ? "user" : env[provider] ? "env" : "none", updatedAt: r?.updatedAt ?? null, unreadable };
  });
}

async function checkPassword(db: Db, userId: string, plain: string, action: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (!(await verifyPassword(user.passwordHash, plain))) {
    await db.auditLog.create({ data: { userId, action: "auth.apikey.failure", entity: "ApiCredential", metadata: { action } } });
    throw new AppError("INVALID_PASSWORD", "Senha incorreta.");
  }
}

/** Testa a chave no provedor. Recusada → erro. Provedor fora do ar → salva mesmo assim e avisa. */
async function testKey(provider: CredentialProvider, key: string): Promise<"ok" | "unverified"> {
  const [r] =
    provider === "brapi"
      ? await brapiProvider.getQuotes([{ id: "teste", ticker: "PETR4", market: "BR", category: "STOCK_BR", currency: "BRL" }], { brapi: key })
      : await twelveDataProvider.getQuotes([{ id: "teste", ticker: "AAPL", market: "INTL", category: "STOCK_INTL", currency: "USD" }], { twelvedata: key });
  if (r?.ok) return "ok";
  if (r?.reason === "NOT_CONFIGURED") throw new AppError("KEY_REJECTED", "O provedor recusou essa chave. Confira se copiou a chave inteira.");
  return "unverified";
}

export async function saveCredential(db: Db, userId: string, raw: unknown): Promise<{ verified: boolean }> {
  const i = saveCredentialSchema.parse(raw);
  await checkPassword(db, userId, i.password, "set");
  const verified = (await testKey(i.provider, i.key)) === "ok";
  const secretEnc = encrypt(i.key);
  const existing = await db.apiCredential.findUnique({ where: { userId_provider: { userId, provider: i.provider } } });
  await db.$transaction([
    db.apiCredential.upsert({ where: { userId_provider: { userId, provider: i.provider } }, create: { userId, provider: i.provider, secretEnc }, update: { secretEnc } }),
    db.auditLog.create({ data: { userId, action: existing ? "auth.apikey.update" : "auth.apikey.set", entity: "ApiCredential", metadata: { provider: i.provider, verified } } }),
  ]);
  return { verified };
}

export async function deleteCredential(db: Db, userId: string, raw: unknown) {
  const i = deleteCredentialSchema.parse(raw);
  await checkPassword(db, userId, i.password, "delete");
  const { count } = await db.apiCredential.deleteMany({ where: { userId, provider: i.provider } });
  if (!count) throw new AppError("NOT_FOUND", "Não há chave cadastrada para esse provedor.");
  await db.auditLog.create({ data: { userId, action: "auth.apikey.delete", entity: "ApiCredential", metadata: { provider: i.provider } } });
}
