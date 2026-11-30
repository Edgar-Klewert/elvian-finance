import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { hashPassword } from "@/modules/auth/domain/password";
import * as keys from "@/modules/integrations/credentials";
import * as inv from "@/modules/investments/service";

let userId = "";
const SENHA = "Senha-De-Teste-Forte-1";
const CHAVE = "chave-ficticia-123456";

async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE',
  );
}
/** Simula a brapi: aceita só a chave fictícia e devolve um preço. */
function stubBrapi(seen: string[] = []) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.authorization ?? "";
      seen.push(auth);
      if (auth !== `Bearer ${CHAVE}`) return new Response(JSON.stringify({ error: true }), { status: 401 });
      return new Response(JSON.stringify({ results: [{ regularMarketPrice: 30.5, currency: "BRL" }] }), { status: 200 });
    }),
  );
  return seen;
}

beforeEach(async () => {
  await reset();
  userId = (await db.user.create({ data: { email: "owner@example.test", passwordHash: await hashPassword(SENHA) } })).id;
  delete process.env.BRAPI_TOKEN;
  delete process.env.TWELVE_DATA_API_KEY;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await reset();
  await db.$disconnect();
});

describe("chaves de API do usuário", () => {
  it("exige a senha, testa a chave, guarda criptografada e nunca expõe o valor", async () => {
    stubBrapi();
    await expect(keys.saveCredential(db, userId, { provider: "brapi", key: CHAVE, password: "errada" })).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await db.apiCredential.count()).toBe(0);
    await expect(keys.saveCredential(db, userId, { provider: "brapi", key: "chave-que-o-provedor-recusa", password: SENHA })).rejects.toMatchObject({ code: "KEY_REJECTED" });
    expect(await db.apiCredential.count()).toBe(0);

    expect(await keys.saveCredential(db, userId, { provider: "brapi", key: CHAVE, password: SENHA })).toEqual({ verified: true });
    const row = await db.apiCredential.findFirstOrThrow();
    expect(row.secretEnc).not.toContain(CHAVE);
    expect(row.secretEnc.startsWith("v1.")).toBe(true);

    const status = await keys.credentialStatus(db, userId);
    expect(JSON.stringify(status)).not.toContain(CHAVE);
    expect(status.find((s) => s.provider === "brapi")!.source).toBe("user");
    expect((await keys.getCredentials(db, userId)).brapi).toBe(CHAVE);

    const audit = await db.auditLog.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
    expect(audit.map((a) => a.action)).toEqual(["auth.apikey.failure", "auth.apikey.set"]);
    expect(JSON.stringify(audit)).not.toContain(CHAVE);
    vi.unstubAllGlobals();
  });

  it("a chave do usuário vale nas cotações e tem prioridade sobre a do .env; remover pede senha", async () => {
    process.env.BRAPI_TOKEN = "chave-do-env-qualquer";
    const seen = stubBrapi();
    await keys.saveCredential(db, userId, { provider: "brapi", key: CHAVE, password: SENHA });
    await inv.recordOperation(db, userId, { newAsset: { market: "BR", category: "STOCK_BR", ticker: "DEMO3", name: "Demo [DEMO]", currency: "BRL", country: "BR" }, newBrokerName: "Corretora Demo", type: "BUY", date: "2026-11-02", quantity: "1", unitPrice: "10" });
    const r = await inv.refreshQuotes(db, userId, "BR");
    expect(r.updated).toBe(1);
    expect(seen.at(-1)).toBe(`Bearer ${CHAVE}`);

    await expect(keys.deleteCredential(db, userId, { provider: "brapi", password: "errada" })).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
    await keys.deleteCredential(db, userId, { provider: "brapi", password: SENHA });
    expect((await keys.credentialStatus(db, userId)).find((s) => s.provider === "brapi")!.source).toBe("env");
    expect((await keys.getCredentials(db, userId)).brapi).toBe("chave-do-env-qualquer");
    vi.unstubAllGlobals();
    delete process.env.BRAPI_TOKEN;
  });

  it("provedor fora do ar: salva sem testar e avisa", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await keys.saveCredential(db, userId, { provider: "twelvedata", key: CHAVE, password: SENHA })).toEqual({ verified: false });
    vi.unstubAllGlobals();
  });
});
