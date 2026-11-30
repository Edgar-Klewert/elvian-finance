import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as accounts from "@/modules/accounts/service";
import * as categories from "@/modules/categories/service";
import * as inv from "@/modules/investments/service";
import * as tx from "@/modules/transactions/service";

let userId = "";
let otherId = "";

async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE',
  );
}

const petr = {
  market: "BR",
  category: "STOCK_BR",
  ticker: "PETR4",
  name: "Petrobras PN [DEMO]",
  currency: "BRL",
  country: "BR",
};
const aapl = {
  market: "INTL",
  category: "STOCK_INTL",
  ticker: "AAPL",
  name: "Apple [DEMO]",
  currency: "USD",
  country: "US",
  exchange: "NASDAQ",
};

beforeEach(async () => {
  await reset();
  userId = (
    await db.user.create({
      data: { email: "owner@example.test", passwordHash: "x" },
    })
  ).id;
  otherId = (
    await db.user.create({
      data: { email: "outro@example.test", passwordHash: "x" },
    })
  ).id;
  delete process.env.BRAPI_TOKEN;
  delete process.env.TWELVE_DATA_API_KEY;
});
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("operações e posição", () => {
  it("compra → posição com preço médio; mesmo ativo em duas corretoras fica separado", async () => {
    const a = await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "XP Investimentos",
      type: "BUY",
      date: "2026-01-10",
      quantity: "100",
      unitPrice: "15,00",
    });
    await inv.recordOperation(db, userId, {
      positionId: a.positionId,
      type: "BUY",
      date: "2026-02-10",
      quantity: "100",
      unitPrice: "17,00",
    });
    const b = await inv.recordOperation(db, userId, {
      assetId: (await db.asset.findFirstOrThrow()).id,
      newBrokerName: "Rico",
      type: "BUY",
      date: "2026-02-11",
      quantity: "10",
      unitPrice: "20",
    });
    expect(b.positionId).not.toBe(a.positionId);
    expect(await db.asset.count()).toBe(1);

    const p = await inv.getPortfolio(db, userId, { market: "BR" });
    const xp = p.rows.find((r) => r.broker.name === "XP Investimentos")!;
    expect(xp.state.quantity.toString()).toBe("200");
    expect(xp.state.avgPrice!.toFixed(2)).toBe("16.00");
    // sem cotação: avaliado pelo custo e sinalizado
    expect(xp.valuedAtCost).toBe(true);
    expect(p.totals.positionsAtCost).toBe(2);
  });

  it("cotação manual atualiza valor e resultado; renda fixa por valor total", async () => {
    const a = await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "100",
      unitPrice: "15",
    });
    await inv.setManualPrice(db, userId, {
      positionId: a.positionId,
      mode: "UNIT",
      value: "17",
    });
    let row = (await inv.getPortfolio(db, userId)).rows[0]!;
    expect(row.valuation.unrealized!.toFixed(2)).toBe("200.00");
    expect(row.quote?.kind).toBe("MANUAL");

    const cdb = await inv.recordOperation(db, userId, {
      newAsset: {
        market: "BR",
        category: "CDB",
        name: "CDB Banco X 110% CDI [DEMO]",
        currency: "BRL",
        country: "BR",
      },
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "10.000,00",
    });
    await inv.setManualPrice(db, userId, {
      positionId: cdb.positionId,
      mode: "TOTAL",
      value: "10.450,00",
    });
    row = (await inv.getPortfolio(db, userId)).rows.find(
      (r) => r.asset.category === "CDB",
    )!;
    expect(row.valueBRL.toFixed(2)).toBe("10450.00");
  });

  it("não vende mais do que tem e não exclui compra que deixaria a venda inválida", async () => {
    const a = await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "10",
      unitPrice: "15",
    });
    await expect(
      inv.recordOperation(db, userId, {
        positionId: a.positionId,
        type: "SELL",
        date: "2026-01-11",
        quantity: "11",
        unitPrice: "15",
      }),
    ).rejects.toMatchObject({ code: "OVERSELL" });
    await inv.recordOperation(db, userId, {
      positionId: a.positionId,
      type: "SELL",
      date: "2026-01-11",
      quantity: "5",
      unitPrice: "16",
    });
    const buy = await db.investmentOperation.findFirstOrThrow({
      where: { type: "BUY" },
    });
    await expect(inv.deleteOperation(db, userId, buy.id)).rejects.toMatchObject(
      { code: "WOULD_BREAK" },
    );
  });

  it("só provento pode ter data futura (agenda), e não entra como recebido", async () => {
    const a = await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "100",
      unitPrice: "15",
    });
    await expect(
      inv.recordOperation(db, userId, {
        positionId: a.positionId,
        type: "BUY",
        date: "2099-01-01",
        quantity: "1",
        unitPrice: "1",
      }),
    ).rejects.toMatchObject({ code: "FUTURE" });
    await inv.recordOperation(db, userId, {
      positionId: a.positionId,
      type: "DIVIDEND",
      date: "2026-03-01",
      amount: "50",
    });
    await inv.recordOperation(db, userId, {
      positionId: a.positionId,
      type: "JCP",
      date: "2099-01-01",
      amount: "100",
      taxes: "15",
    });
    const row = (await inv.getPortfolio(db, userId)).rows[0]!;
    expect(row.state.incomeNet.toFixed(2)).toBe("50.00");
    expect(row.upcomingIncome.toFixed(2)).toBe("85.00");
    const rep = await inv.incomeReport(db, userId);
    expect(rep.upcoming).toHaveLength(1);
    expect(rep.yearly.find((y) => y.year === "2026")?.total.toFixed(2)).toBe(
      "50.00",
    );
  });
});

describe("caixa vinculado (sem dupla contagem)", () => {
  it("compra debita a conta como aplicação, não como despesa; provento entra como receita", async () => {
    const acc = await accounts.createAccount(db, userId, {
      newInstitutionName: "Banco [DEMO]",
      name: "Conta",
      type: "CHECKING",
      currency: "BRL",
      openingBalance: "5.000,00",
      openingDate: "2026-01-01",
    });
    await categories.ensureDefaultCategories(db, userId);
    const a = await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "100",
      unitPrice: "15",
      fees: "4,90",
      accountId: acc.id,
    });
    await inv.recordOperation(db, userId, {
      positionId: a.positionId,
      type: "DIVIDEND",
      date: "2026-01-20",
      amount: "30",
      accountId: acc.id,
    });
    const bal = (await accounts.getAccountWithBalance(db, userId, acc.id))
      .balance;
    expect(bal.toFixed(2)).toBe((5000 - 1504.9 + 30).toFixed(2));

    const s = await tx.incomeExpenseSummary(db, userId, {
      month: "2026-01",
      months: 1,
    });
    expect(s.current.expense.toFixed(2)).toBe("0.00"); // aporte não é despesa
    expect(s.current.income.toFixed(2)).toBe("30.00"); // provento é receita
    expect(s.incomeByCategory[0]?.name).toBe("Dividendos");

    // lançamento vinculado não pode ser editado nem excluído pela tela de movimentações
    const linked = await db.transaction.findFirstOrThrow({
      where: { kind: "INVESTMENT_OUT" },
    });
    await expect(
      tx.deleteTransaction(db, userId, linked.id),
    ).rejects.toMatchObject({ code: "LINKED" });

    // excluir a operação estorna o caixa
    const div = await db.investmentOperation.findFirstOrThrow({
      where: { type: "DIVIDEND" },
    });
    await inv.deleteOperation(db, userId, div.id);
    expect(
      (
        await accounts.getAccountWithBalance(db, userId, acc.id)
      ).balance.toFixed(2),
    ).toBe("3495.10");
  });

  it("internacional com conta em reais converte pelo câmbio informado", async () => {
    const acc = await accounts.createAccount(db, userId, {
      newInstitutionName: "Banco [DEMO]",
      name: "Conta",
      type: "CHECKING",
      currency: "BRL",
      openingBalance: "10000",
      openingDate: "2026-01-01",
    });
    await expect(
      inv.recordOperation(db, userId, {
        newAsset: aapl,
        newBrokerName: "Avenue",
        type: "BUY",
        date: "2026-01-10",
        quantity: "10",
        unitPrice: "100",
      }),
    ).rejects.toMatchObject({ code: "FX_REQUIRED" });
    await inv.recordOperation(db, userId, {
      newAsset: aapl,
      newBrokerName: "Avenue",
      type: "BUY",
      date: "2026-01-10",
      quantity: "10",
      unitPrice: "100",
      fxRate: "5,00",
      fxSource: "Manual",
      accountId: acc.id,
    });
    expect(
      (
        await accounts.getAccountWithBalance(db, userId, acc.id)
      ).balance.toFixed(2),
    ).toBe("5000.00");
    // câmbio atual e cotação manual → separa efeito do ativo e do câmbio
    await inv.saveManualFx(
      db,
      "USD",
      (await import("@/lib/dates")).todayIso(),
      new (await import("@/lib/money")).Decimal("5.5"),
    );
    const pos = await db.position.findFirstOrThrow();
    await inv.setManualPrice(db, userId, {
      positionId: pos.id,
      mode: "UNIT",
      value: "110",
    });
    const p = await inv.getPortfolio(db, userId, { market: "INTL" });
    expect(p.totals.valueBRL.toFixed(2)).toBe("6050.00");
    expect(p.totals.priceEffectBRL.toFixed(2)).toBe("550.00");
    expect(p.totals.fxEffectBRL.toFixed(2)).toBe("500.00");
  });
});

describe("propriedade e provedores", () => {
  it("não opera em posição, ativo ou conta de outro usuário", async () => {
    const theirs = await inv.recordOperation(db, otherId, {
      newAsset: petr,
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "1",
    });
    await expect(
      inv.recordOperation(db, userId, {
        positionId: theirs.positionId,
        type: "BUY",
        date: "2026-01-10",
        quantity: "1",
        unitPrice: "1",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const theirAsset = await db.asset.findFirstOrThrow({
      where: { userId: otherId },
    });
    await expect(
      inv.recordOperation(db, userId, {
        assetId: theirAsset.id,
        newBrokerName: "XP",
        type: "BUY",
        date: "2026-01-10",
        quantity: "1",
        unitPrice: "1",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      inv.setManualPrice(db, userId, {
        positionId: theirs.positionId,
        mode: "UNIT",
        value: "1",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const op = await db.investmentOperation.findFirstOrThrow({
      where: { userId: otherId },
    });
    await expect(inv.deleteOperation(db, userId, op.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("sem chave de API, a atualização informa que a fonte não está configurada e não grava preço", async () => {
    await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "XP",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "1",
    });
    const r = await inv.refreshQuotes(db, userId);
    expect(r.updated).toBe(0);
    expect(r.notConfigured).toEqual(["brapi.dev (B3)"]);
    expect(await db.priceQuote.count()).toBe(0);
  });
});

describe("bancos e corretoras são cadastros separados", () => {
  it("banco não aparece como corretora e não pode ser usado como custódia", async () => {
    const acc = await accounts.createAccount(db, userId, {
      newInstitutionName: "Nubank",
      name: "Conta",
      type: "CHECKING",
      currency: "BRL",
      openingBalance: "0",
      openingDate: "2026-01-01",
    });
    const bank = await db.institution.findFirstOrThrow({
      where: { id: acc.institutionId },
    });
    expect(bank.kind).toBe("BANK");
    expect(await inv.listBrokers(db, userId)).toHaveLength(0);
    await expect(
      inv.recordOperation(db, userId, {
        newAsset: petr,
        brokerId: bank.id,
        type: "BUY",
        date: "2026-01-10",
        quantity: "1",
        unitPrice: "1",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Nu Invest (corretora) é outro cadastro; com cor da sugestão
    await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "nu invest",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "1",
    });
    const brokers = await inv.listBrokers(db, userId);
    expect(brokers.map((b) => [b.name, b.kind, b.color])).toEqual([
      ["Nu Invest", "BROKER", "#820ad1"],
    ]);
    expect(
      (await accounts.listInstitutions(db, userId)).map((i) => i.name),
    ).toEqual(["Nubank"]);
  });

  it("mesmo nome pode existir como banco e como corretora (ex.: Nomad)", async () => {
    await accounts.createAccount(db, userId, {
      newInstitutionName: "Nomad",
      name: "Conta em dólar",
      type: "PAYMENT",
      currency: "USD",
      openingBalance: "100",
      openingDate: "2026-01-01",
    });
    await inv.recordOperation(db, userId, {
      newAsset: aapl,
      newBrokerName: "Nomad",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "200",
      fxRate: "5",
    });
    const all = await db.institution.findMany({
      where: { userId, name: "Nomad" },
      orderBy: { kind: "asc" },
    });
    expect(all.map((i) => i.kind)).toEqual(["BANK", "BROKER"]);
  });
});

describe("renomear corretora", () => {
  it("renomeia, aplica a cor da sugestão e recusa duplicado", async () => {
    await inv.recordOperation(db, userId, {
      newAsset: petr,
      newBrokerName: "Itaú",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "1",
    });
    await inv.recordOperation(db, userId, {
      newAsset: aapl,
      newBrokerName: "Nomad",
      type: "BUY",
      date: "2026-01-10",
      quantity: "1",
      unitPrice: "1",
      fxRate: "5",
    });
    const itau = (await inv.listBrokers(db, userId)).find(
      (b) => b.name === "Itaú",
    )!;
    await inv.renameBroker(db, userId, itau.id, { name: "itaú corretora" });
    expect(
      (await db.institution.findUniqueOrThrow({ where: { id: itau.id } })).name,
    ).toBe("Itaú Corretora");
    await expect(
      inv.renameBroker(db, userId, itau.id, { name: "Nomad" }),
    ).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(
      inv.renameBroker(db, otherId, itau.id, { name: "X" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("ativo acompanhado pelo valor (sem quantidade)", () => {
  it("corrige o valor informado pela variação do preço de mercado", async () => {
    const { importInvestmentHistory } =
      await import("@/modules/investments/history-import");
    await importInvestmentHistory(
      db,
      userId,
      {
        version: 1,
        keyPrefix: "teste",
        positions: [
          {
            key: "tstx",
            broker: "Corretora Teste [DEMO]",
            asset: {
              market: "INTL",
              category: "STOCK_INTL",
              ticker: "TSTX",
              name: "Ativo Teste [DEMO]",
              currency: "USD",
              trackByValue: true,
            },
            operations: [
              {
                type: "BUY",
                date: "2026-10-09",
                quantity: "1",
                unitPrice: "40",
                fxRate: "5",
              },
            ],
            quote: {
              totalValue: "50",
              asOf: "2026-11-27T21:00:00-03:00",
              source: "Teste",
            },
          },
        ],
      },
      { apply: true },
    );
    process.env.TWELVE_DATA_API_KEY = "chave-teste";
    let close = "20";
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          close,
          currency: "USD",
          is_market_open: false,
          percent_change: "1.5",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;
    try {
      // 1ª rodada: o preço de agora vira a referência do valor informado (US$ 50); nada muda.
      await inv.refreshQuotes(db, userId, "INTL");
      let p = await inv.getPortfolio(db, userId, { market: "INTL" });
      expect(p.rows[0]!.valuation.marketValue!.toFixed(2)).toBe("50.00");
      // 2ª rodada: preço sobe 10% (20 → 22) → valor 55.
      close = "22";
      await inv.refreshQuotes(db, userId, "INTL");
      p = await inv.getPortfolio(db, userId, { market: "INTL" });
      expect(p.rows[0]!.valuation.marketValue!.toFixed(2)).toBe("55.00");
      expect(p.rows[0]!.quote!.source).toContain("variação do preço");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
