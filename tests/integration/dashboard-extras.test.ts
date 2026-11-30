import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { D } from "@/lib/money";
import * as inv from "@/modules/investments/service";
import * as alerts from "@/modules/investments/alerts";
import * as allocation from "@/modules/investments/allocation";
import { compareWithBenchmarks } from "@/modules/benchmarks/service";

let userId = "";
async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE',
  );
}
const stock = { market: "BR", category: "STOCK_BR", ticker: "DEMO3", name: "Empresa Demo [DEMO]", currency: "BRL", country: "BR" };
const cdb = { market: "BR", category: "CDB", name: "CDB Demo [DEMO]", currency: "BRL", country: "BR" };

beforeEach(async () => {
  await reset();
  userId = (await db.user.create({ data: { email: "owner@example.test", passwordHash: "x" } })).id;
  delete process.env.BRAPI_TOKEN;
  delete process.env.TWELVE_DATA_API_KEY;
});
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("alertas de preço", () => {
  it("recusa alvo já atingido; dispara com cotação nova; reativa e dispensa", async () => {
    const a = await inv.recordOperation(db, userId, { newAsset: stock, newBrokerName: "Corretora Demo", type: "BUY", date: "2026-11-02", quantity: "10", unitPrice: "20" });
    await inv.setManualPrice(db, userId, { positionId: a.positionId, mode: "UNIT", value: "20" });
    const assetId = (await db.asset.findFirstOrThrow()).id;
    await expect(alerts.createAlert(db, userId, { assetId, direction: "ABOVE", price: "19,50" })).rejects.toMatchObject({ code: "ALREADY_HIT" });
    const al = await alerts.createAlert(db, userId, { assetId, direction: "BELOW", price: "18,00", note: "comprar mais" });
    expect(await alerts.checkAlerts(db, userId)).toBe(0);

    await new Promise((r) => setTimeout(r, 5));
    await inv.setManualPrice(db, userId, { positionId: a.positionId, mode: "UNIT", value: "17,80" });
    expect(await alerts.checkAlerts(db, userId)).toBe(1);
    const pending = await alerts.pendingAlerts(db, userId);
    expect(pending.map((p) => p.triggeredPrice!.toFixed(2))).toEqual(["17.80"]);

    await alerts.dismissAlert(db, userId, al.id);
    expect(await alerts.pendingAlerts(db, userId)).toHaveLength(0);
    await expect(alerts.reactivateAlert(db, userId, al.id)).rejects.toMatchObject({ code: "ALREADY_HIT" });

    // Outro usuário não mexe no alerta
    const other = (await db.user.create({ data: { email: "outro@example.test", passwordHash: "x" } })).id;
    await expect(alerts.deleteAlert(db, other, al.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("metas de alocação", () => {
  it("metas somando 100% e sugestão de aporte", async () => {
    const s = await inv.recordOperation(db, userId, { newAsset: stock, newBrokerName: "Corretora Demo", type: "BUY", date: "2026-11-02", quantity: "10", unitPrice: "20" });
    await inv.setManualPrice(db, userId, { positionId: s.positionId, mode: "UNIT", value: "20" });
    await inv.recordOperation(db, userId, { newAsset: cdb, newBrokerName: "Corretora Demo", type: "BUY", date: "2026-11-02", quantity: "1", unitPrice: "800" });

    await expect(allocation.setTargets(db, userId, { RENDA_FIXA: "50", ACOES_BR: "40" })).rejects.toMatchObject({ code: "TARGETS" });
    await allocation.setTargets(db, userId, { RENDA_FIXA: "50", ACOES_BR: "50,0" });
    const a = await allocation.getAllocation(db, userId, D(400));
    const by = Object.fromEntries(a.rows.map((r) => [r.key, [r.value.toFixed(2), r.contribution?.toFixed(2)]]));
    expect(by.RENDA_FIXA).toEqual(["800.00", "0.00"]);
    expect(by.ACOES_BR).toEqual(["200.00", "400.00"]);
    await allocation.setTargets(db, userId, {});
    expect((await allocation.getAllocation(db, userId)).hasTargets).toBe(false);
  });
});

describe("comparação com índices", () => {
  it("mesmo dinheiro nas mesmas datas no CDI e no Ibovespa; sem série, indisponível", async () => {
    const s = await inv.recordOperation(db, userId, { newAsset: stock, newBrokerName: "Corretora Demo", type: "BUY", date: "2026-11-02", quantity: "10", unitPrice: "10" });
    await inv.setManualPrice(db, userId, { positionId: s.positionId, mode: "UNIT", value: "12" });
    const days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09", "2026-11-10"];
    await db.benchmarkPoint.createMany({
      data: [
        ...days.map((d) => ({ code: "CDI", date: new Date(`${d}T00:00:00Z`), value: "0.05", source: "teste" })),
        { code: "IBOV", date: new Date("2026-11-02T00:00:00Z"), value: "100", source: "teste" },
        { code: "IBOV", date: new Date("2026-11-10T00:00:00Z"), value: "110", source: "teste" },
      ],
    });
    // Sem rede nos testes: o BCB "fora do ar" não pode virar número inventado.
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    const r = await compareWithBenchmarks(db, userId, "2026-11-10");
    vi.unstubAllGlobals();
    const line = (code: string) => r.national.lines.find((l) => l.code === code)!;
    expect(r.national.value.toFixed(2)).toBe("120.00");
    expect(line("IBOV").value!.toFixed(2)).toBe("110.00");
    expect(line("IBOV").difference!.toFixed(2)).toBe("10.00");
    // 6 dias de CDI a 0,05% (02 a 09/11)
    expect(line("CDI").value!.toFixed(4)).toBe(D(100).times(D("1.0005").pow(6)).toFixed(4));
    expect(line("IPCA").value).toBeNull();
    expect(r.statuses.find((x) => x.code === "SP500")!.problem).toMatch(/não configurada/);
    expect(r.statuses.find((x) => x.code === "IPCA")!.problem).toMatch(/indisponível/);
    expect(r.national.positions).toHaveLength(1);
  });
});
