import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as accounts from "@/modules/accounts/service";
import * as cards from "@/modules/cards/service";
import * as debts from "@/modules/debts/service";
import { backupToJson, exportBackup } from "@/modules/reports/backup";
import { categoryByMonth } from "@/modules/transactions/service";
import { getNetWorth, netWorthHistory, recordSnapshot } from "@/modules/networth/service";

let userId = "";
async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE',
  );
}
beforeEach(async () => {
  await reset();
  userId = (await db.user.create({ data: { email: "owner@example.test", passwordHash: "x" } })).id;
});
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("patrimônio", () => {
  it("contas − cartões − dívidas; pagar a fatura não muda o patrimônio; salário e FGTS ficam de fora", async () => {
    const acc = await accounts.createAccount(db, userId, { newInstitutionName: "Banco Demo", name: "Conta [DEMO]", type: "CHECKING", currency: "BRL", openingBalance: "1000", openingDate: "2026-09-01" });
    await accounts.createAccount(db, userId, { newInstitutionName: "Caixa Demo", name: "FGTS [DEMO]", type: "FGTS", currency: "BRL", openingBalance: "5000", openingDate: "2026-09-01" });
    const card = await cards.createCard(db, userId, { newIssuerName: "Emissor Demo", name: "Cartão [DEMO]", brand: "MASTERCARD", last4: "1234", limit: "5.000,00", closingDay: 3, dueDay: 10 });
    await cards.addPurchase(db, userId, { cardId: card.id, description: "TV [DEMO]", date: "2026-10-15", amountMode: "TOTAL", amount: "300", installments: 3 });
    await debts.createDebt(db, userId, { name: "Empréstimo [DEMO]", creditor: "Fulano [DEMO]", type: "PERSONAL", originalAmount: "400", balanceDate: "2026-10-01" });

    const before = await getNetWorth(db, userId);
    expect([before.assets, before.liabilities, before.net].map((v) => v.toFixed(2))).toEqual(["1000.00", "700.00", "300.00"]);

    await cards.payInvoice(db, userId, { cardId: card.id, invoiceMonth: "2026-11", amount: "100", date: "2026-11-08", accountId: acc.id });
    const after = await getNetWorth(db, userId);
    expect(after.net.toFixed(2)).toBe("300.00");
    expect(after.parts.cards.toFixed(2)).toBe("200.00");

    // Histórico reconstruído: setembro só a conta; outubro já com a compra e a dívida.
    const h = await netWorthHistory(db, userId, { months: 3, today: "2026-11-20" });
    expect(h.map((p) => [p.month, p.net.toFixed(2), p.basis])).toEqual([
      ["2026-09", "1000.00", "estimate"],
      ["2026-10", "300.00", "estimate"],
      ["2026-11", "300.00", "estimate"],
    ]);

    // Foto gravada substitui a estimativa do mês e é única por dia.
    await recordSnapshot(db, userId, after, "2026-10-31");
    await recordSnapshot(db, userId, after, "2026-10-31");
    expect(await db.netWorthSnapshot.count()).toBe(1);
    const h2 = await netWorthHistory(db, userId, { months: 3, today: "2026-11-20" });
    expect(h2[1]!.basis).toBe("snapshot");
  });

  it("despesas por categoria e mês somam conta + cartão; backup sem credenciais", async () => {
    await db.user.update({ where: { id: userId }, data: { totpSecretEnc: "segredo-cifrado" } });
    const acc = await accounts.createAccount(db, userId, { newInstitutionName: "Banco Demo", name: "Conta [DEMO]", type: "CHECKING", currency: "BRL", openingBalance: "0", openingDate: "2026-09-01" });
    const cat = await db.category.create({ data: { userId, kind: "EXPENSE", name: "Mercado [DEMO]", color: "#888888" } });
    await db.transaction.create({ data: { userId, accountId: acc.id, kind: "EXPENSE", amount: "-50.25", date: new Date("2026-10-02T00:00:00Z"), description: "Feira", categoryId: cat.id } });
    const card = await cards.createCard(db, userId, { newIssuerName: "Emissor Demo", name: "Cartão [DEMO]", brand: "VISA", last4: "9999", limit: "1.000,00", closingDay: 3, dueDay: 10 });
    await cards.addPurchase(db, userId, { cardId: card.id, description: "Supermercado", date: "2026-11-05", amountMode: "TOTAL", amount: "100", installments: 2, categoryId: cat.id });

    const r = await categoryByMonth(db, userId, { firstMonth: "2026-10", months: 2, kind: "EXPENSE" });
    expect(r.categories.map((c) => [c.name, c.byMonth["2026-10"]?.toFixed(2), c.byMonth["2026-11"]?.toFixed(2), c.total.toFixed(2)])).toEqual([["Mercado [DEMO]", "50.25", "100.00", "150.25"]]);

    const json = backupToJson(await exportBackup(db, userId));
    expect(json).not.toMatch(/passwordHash|totpSecretEnc|segredo-cifrado/);
    const parsed = JSON.parse(json);
    expect(parsed.data.transactions[0].amount).toBe("-50.25");
    expect(parsed.data.purchases).toHaveLength(1);
  });
});
