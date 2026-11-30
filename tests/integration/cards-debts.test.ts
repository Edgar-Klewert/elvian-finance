import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as accounts from "@/modules/accounts/service";
import * as categories from "@/modules/categories/service";
import * as cards from "@/modules/cards/service";
import * as debts from "@/modules/debts/service";
import * as tx from "@/modules/transactions/service";
import { importAccountHistory } from "@/modules/accounts/history-import";

let userId = "";
let otherId = "";
async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE',
  );
}
beforeEach(async () => {
  await reset();
  userId = (await db.user.create({ data: { email: "owner@example.test", passwordHash: "x" } })).id;
  otherId = (await db.user.create({ data: { email: "outro@example.test", passwordHash: "x" } })).id;
});
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

const newCard = (uid = userId) => cards.createCard(db, uid, { newIssuerName: "Nubank", name: "Roxinho [DEMO]", brand: "MASTERCARD", last4: "1234", limit: "5.000,00", closingDay: 3, dueDay: 10 });

describe("cartões", () => {
  it("compra parcelada vira despesa única na data; parcelas vão para as faturas certas; limite usado", async () => {
    const card = await newCard();
    await categories.ensureDefaultCategories(db, userId);
    const cat = (await categories.listCategoryTree(db, userId)).find((c) => c.name === "Compras")!;
    // 02/11 (antes do fechamento dia 3) → fatura 2026-11; 3 parcelas de 100
    await cards.addPurchase(db, userId, { cardId: card.id, description: "Fone [DEMO]", date: "2026-11-02", amountMode: "TOTAL", amount: "300", installments: 3, categoryId: cat.id });
    // 03/11 (dia do fechamento) → fatura 2026-12
    await cards.addPurchase(db, userId, { cardId: card.id, description: "Mercado [DEMO]", date: "2026-11-03", amountMode: "TOTAL", amount: "50", installments: 1 });

    const inv = await cards.listInvoices(db, userId, card.id, "2026-11-05");
    const by = Object.fromEntries(inv.map((i) => [i.month, i.total.toFixed(2)]));
    expect(by).toMatchObject({ "2026-11": "100.00", "2026-12": "150.00", "2027-01": "100.00" });
    expect(inv.find((i) => i.month === "2026-11")!.status).toBe("CLOSED");

    const usage = await cards.cardLimitUsage(db, userId, card.id);
    expect(usage.used.toFixed(2)).toBe("350.00");
    expect(usage.available.toFixed(2)).toBe("4650.00");

    // despesa no mês da compra, pelo valor total (competência)
    const s = await tx.incomeExpenseSummary(db, userId, { month: "2026-11", months: 1 });
    expect(s.current.expense.toFixed(2)).toBe("350.00");
    expect(s.expenseByCategory.find((c) => c.name === "Compras")?.total.toFixed(2)).toBe("300.00");
  });

  it("pagar a fatura debita a conta mas NÃO cria nova despesa; libera limite", async () => {
    const card = await newCard();
    const acc = await accounts.createAccount(db, userId, { newInstitutionName: "Nubank", name: "Conta", type: "CHECKING", currency: "BRL", openingBalance: "1000", openingDate: "2026-01-01" });
    await cards.addPurchase(db, userId, { cardId: card.id, description: "Jantar", date: "2026-11-01", amountMode: "TOTAL", amount: "200", installments: 1 });
    await cards.payInvoice(db, userId, { cardId: card.id, invoiceMonth: "2026-11", amount: "200", date: "2026-11-08", accountId: acc.id });

    expect((await accounts.getAccountWithBalance(db, userId, acc.id)).balance.toFixed(2)).toBe("800.00");
    const s = await tx.incomeExpenseSummary(db, userId, { month: "2026-11", months: 1 });
    expect(s.current.expense.toFixed(2)).toBe("200.00"); // só a compra, não o pagamento
    const inv = (await cards.listInvoices(db, userId, card.id, "2026-11-20")).find((i) => i.month === "2026-11")!;
    expect(inv.status).toBe("PAID");
    expect((await cards.cardLimitUsage(db, userId, card.id)).used.toFixed(2)).toBe("0.00");

    // o lançamento do pagamento é vinculado: não se exclui por Movimentações
    const t = await db.transaction.findFirstOrThrow({ where: { kind: "CARD_PAYMENT" } });
    await expect(tx.deleteTransaction(db, userId, t.id)).rejects.toMatchObject({ code: "LINKED" });
    // excluir o pagamento estorna a conta
    const pay = await db.invoicePayment.findFirstOrThrow();
    await cards.deleteInvoicePayment(db, userId, pay.id);
    expect((await accounts.getAccountWithBalance(db, userId, acc.id)).balance.toFixed(2)).toBe("1000.00");
  });

  it("valor da parcela informado e fatura vencida; compra excluída sai de tudo", async () => {
    const card = await newCard();
    const p = await cards.addPurchase(db, userId, { cardId: card.id, description: "Curso", date: "2026-09-01", amountMode: "INSTALLMENT", amount: "99,90", installments: 2 });
    let inv = await cards.listInvoices(db, userId, card.id, "2026-11-27");
    expect(inv.find((i) => i.month === "2026-09")!.status).toBe("OVERDUE");
    expect(await cards.cardsLiability(db, userId)).toEqual(expect.anything());
    expect((await cards.cardsLiability(db, userId)).toFixed(2)).toBe("199.80");
    const alerts = await cards.cardAlerts(db, userId, "2026-11-27");
    expect(alerts.filter((a) => a.kind === "OVERDUE")).toHaveLength(2);

    await cards.deletePurchase(db, userId, p.id);
    inv = await cards.listInvoices(db, userId, card.id, "2026-11-27");
    expect(inv.every((i) => i.total.isZero())).toBe(true);
    expect((await cards.cardsLiability(db, userId)).toFixed(2)).toBe("0.00");
  });

  it("guarda só os 4 últimos dígitos e protege cartões de outro usuário", async () => {
    await expect(cards.createCard(db, userId, { newIssuerName: "X", name: "Y", brand: "VISA", last4: "4111111111111111", limit: "1", closingDay: 1, dueDay: 10 })).rejects.toThrow();
    const theirs = await newCard(otherId);
    await expect(cards.addPurchase(db, userId, { cardId: theirs.id, description: "x", date: "2026-11-01", amountMode: "TOTAL", amount: "1", installments: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(cards.payInvoice(db, userId, { cardId: theirs.id, invoiceMonth: "2026-11", amount: "1", date: "2026-11-01" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("dívidas", () => {
  const newDebt = (uid = userId) =>
    debts.createDebt(db, uid, {
      name: "Financiamento carro [DEMO]",
      creditor: "Banco X",
      type: "FINANCING",
      originalAmount: "40.000,00",
      currentBalance: "10.000,00",
      balanceDate: "2026-10-01",
      monthlyRate: "2",
      totalInstallments: "48",
      paidInstallments: "40",
      installmentAmount: "800,00",
      dueDay: "10",
    });

  it("pagamento divide juros e amortização; só juros contam como despesa", async () => {
    const d = await newDebt();
    const acc = await accounts.createAccount(db, userId, { newInstitutionName: "Banco", name: "Conta", type: "CHECKING", currency: "BRL", openingBalance: "5000", openingDate: "2026-01-01" });
    const r = await debts.addDebtPayment(db, userId, { debtId: d.id, date: "2026-10-10", amount: "800", accountId: acc.id, countsInstallment: true });
    expect(r).toMatchObject({ interest: "200.00", principal: "600.00" });
    const detail = await debts.getDebtDetail(db, userId, d.id);
    expect(detail.summary.balance.toFixed(2)).toBe("9400.00");
    expect(detail.summary.paidInstallments).toBe(41);
    expect(detail.summary.pendingInstallments).toBe(7);
    expect((await accounts.getAccountWithBalance(db, userId, acc.id)).balance.toFixed(2)).toBe("4200.00");
    const s = await tx.incomeExpenseSummary(db, userId, { month: "2026-10", months: 1 });
    expect(s.current.expense.toFixed(2)).toBe("200.00");
    expect(s.expenseByCategory[0]?.name).toBe("Juros e encargos de dívidas");
  });

  it("ajuste pelo saldo informado e recusa amortizar mais que o saldo", async () => {
    const d = await newDebt();
    await debts.adjustDebtBalance(db, userId, { debtId: d.id, date: "2026-11-01", informedBalance: "9.950,00" });
    expect((await debts.getDebtDetail(db, userId, d.id)).summary.balance.toFixed(2)).toBe("9950.00");
    await expect(debts.addDebtPayment(db, userId, { debtId: d.id, date: "2026-11-10", amount: "20000", interest: "0", countsInstallment: true })).rejects.toMatchObject({ code: "OVERPAY" });
    expect((await debts.debtsLiability(db, userId)).toFixed(2)).toBe("9950.00");
  });

  it("protege dívidas de outro usuário", async () => {
    const theirs = await newDebt(otherId);
    await expect(debts.addDebtPayment(db, userId, { debtId: theirs.id, date: "2026-11-10", amount: "1", countsInstallment: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(debts.getDebtDetail(db, userId, theirs.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("importação do extrato liga pagamentos de dívida (cria a dívida se pedido; sem dívida vira despesa)", async () => {
    await debts.createDebt(db, userId, { name: "Empréstimo [DEMO]", creditor: "Fulano [DEMO]", type: "PERSONAL", originalAmount: "300", balanceDate: "2026-11-01" });
    const file = {
      version: 1,
      keyPrefix: "demo-conta",
      account: { institution: "Banco Demo", name: "Conta [DEMO]", type: "CHECKING", openingBalance: "1000.00", openingDate: "2026-11-01" },
      transactions: [
        { date: "2026-11-30", kind: "DEBT_PAYMENT", amount: "-100.00", description: "Pix – Fulano", debt: { match: "fulano" } },
        { date: "2026-11-30", kind: "DEBT_PAYMENT", amount: "-55.50", description: "Pagamento de título", debt: { match: "Banco X", create: { name: "Crédito [DEMO]", creditor: "Banco X [DEMO]", type: "LOAN", originalAmount: "55.50", startBalance: "55.50", startDate: "2026-11-30" } } },
        { date: "2026-11-30", kind: "DEBT_PAYMENT", amount: "-20.00", description: "Pix – Ciclano", debt: { match: "ciclano" } },
      ],
      expectedFinalBalance: "824.50",
    };
    const dry = await importAccountHistory(db, userId, file, { apply: false });
    expect(dry.ok).toBe(true);
    expect(await db.debt.count({ where: { userId } })).toBe(1);
    const r = await importAccountHistory(db, userId, file, { apply: true });
    expect(r.debtPayments.map((d) => [d.balanceAfter, d.created])).toEqual([["200.00", false], ["0.00", true]]);
    expect(r.debtPaymentsUnmatched).toEqual([{ date: "2026-11-30", amount: "20.00", match: "ciclano", reason: "dívida não encontrada" }]);
    const kinds = (await db.transaction.findMany({ where: { userId }, orderBy: { amount: "asc" } })).map((t) => t.kind);
    expect(kinds).toEqual(["DEBT_PAYMENT", "DEBT_PAYMENT", "EXPENSE"]);
    // Rodar de novo não duplica nada
    const again = await importAccountHistory(db, userId, file, { apply: true });
    expect([again.created, again.alreadyImported]).toEqual([0, 3]);
    expect(await db.debtEntry.count({ where: { userId } })).toBe(2);
  });
});
