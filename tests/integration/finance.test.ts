import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import * as accounts from "@/modules/accounts/service";
import * as categories from "@/modules/categories/service";
import * as tx from "@/modules/transactions/service";

let userId = "";
let otherUserId = "";

async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "ApiCredential", "BenchmarkPoint", "PriceAlert", "AllocationTarget", "NetWorthSnapshot", "DebtEntry", "Debt", "InvoicePayment", "CardInstallment", "CardPurchase", "CreditCard", "AssetNote", "PriceQuote", "InvestmentOperation", "Position", "Asset", "FxRate", "Transaction", "ImportBatch", "Account", "Institution", "Category", "AuditLog", "RecoveryCode", "Session", "UserSettings", "RateLimitBucket", "User" CASCADE',
  );
}

async function newAccount(name: string, opening = "1.000,00", extra: Record<string, string> = {}, uid = userId) {
  return accounts.createAccount(db, uid, {
    newInstitutionName: extra.institution ?? "Banco [DEMO]",
    name,
    type: "CHECKING",
    currency: extra.currency ?? "BRL",
    openingBalance: opening,
    openingDate: extra.openingDate ?? "2026-01-01",
  });
}

const balanceOf = async (id: string) => (await accounts.getAccountWithBalance(db, userId, id)).balance.toFixed(2);

beforeEach(async () => {
  await reset();
  userId = (await db.user.create({ data: { email: "owner@example.test", passwordHash: "x" } })).id;
  otherUserId = (await db.user.create({ data: { email: "intruso@example.test", passwordHash: "x" } })).id;
});

afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("contas", () => {
  it("saldo é derivado dos lançamentos, nunca editado", async () => {
    const a = await newAccount("Conta corrente");
    await tx.createTransaction(db, userId, { kind: "INCOME", accountId: a.id, amount: "5.000,00", date: "2026-02-05", description: "Salário [DEMO]" });
    await tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "1.234,56", date: "2026-02-06", description: "Aluguel [DEMO]" });
    expect(await balanceOf(a.id)).toBe("4765.44");
  });

  it("reaproveita a instituição pelo nome (sem duplicar) e usa a cor sugerida", async () => {
    await newAccount("A", "0", { institution: "nubank" });
    await newAccount("B", "0", { institution: "Nubank" });
    const insts = await accounts.listInstitutions(db, userId);
    expect(insts).toHaveLength(1);
    expect(insts[0]!.name).toBe("Nubank");
    expect(insts[0]!.color).toBe("#820ad1");
  });

  it("ajuste de saldo lança só a diferença", async () => {
    const a = await newAccount("Conta", "100,00");
    const r = await accounts.adjustBalance(db, userId, { accountId: a.id, informedBalance: "80,50", date: "2026-03-01" });
    expect(r.delta.toFixed(2)).toBe("-19.50");
    expect(await balanceOf(a.id)).toBe("80.50");
    const again = await accounts.adjustBalance(db, userId, { accountId: a.id, informedBalance: "80,50", date: "2026-03-01" });
    expect(again.created).toBe(false);
  });

  it("totais por moeda não misturam BRL e USD", async () => {
    await newAccount("BR", "100,00");
    await newAccount("US", "50.00", { currency: "USD" });
    const totals = accounts.totalsByCurrency(await accounts.listAccountsWithBalances(db, userId));
    expect(totals.map((t) => [t.currency, t.total.toFixed(2)])).toEqual([["BRL", "100.00"], ["USD", "50.00"]]);
  });

  it("só exclui conta vazia", async () => {
    const a = await newAccount("Conta");
    await tx.createTransaction(db, userId, { kind: "INCOME", accountId: a.id, amount: "1", date: "2026-02-01", description: "x" });
    await expect(accounts.deleteEmptyAccount(db, userId, a.id)).rejects.toMatchObject({ code: "HAS_TRANSACTIONS" });
  });
});

describe("validação de propriedade", () => {
  it("não lê, não lança e não ajusta em conta de outro usuário", async () => {
    const theirs = await newAccount("Deles", "10", {}, otherUserId);
    await expect(accounts.getAccountWithBalance(db, userId, theirs.id)).rejects.toBeInstanceOf(AppError);
    await expect(tx.createTransaction(db, userId, { kind: "INCOME", accountId: theirs.id, amount: "1", date: "2026-02-01", description: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(accounts.adjustBalance(db, userId, { accountId: theirs.id, informedBalance: "0", date: "2026-02-01" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const mine = await newAccount("Minha");
    await expect(tx.createTransaction(db, userId, { kind: "TRANSFER", accountId: mine.id, toAccountId: theirs.id, amount: "1", date: "2026-02-01", description: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("não usa categoria de outro usuário nem do tipo errado", async () => {
    const a = await newAccount("Conta");
    await categories.ensureDefaultCategories(db, otherUserId);
    const theirCat = await db.category.findFirstOrThrow({ where: { userId: otherUserId, kind: "EXPENSE" } });
    await expect(tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "1", date: "2026-02-01", description: "x", categoryId: theirCat.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const tree = await categories.listCategoryTree(db, userId);
    const incomeCat = tree.find((c) => c.kind === "INCOME")!;
    await expect(tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "1", date: "2026-02-01", description: "x", categoryId: incomeCat.id })).rejects.toMatchObject({ code: "WRONG_KIND" });
  });
});

describe("transferências", () => {
  it("geram dois lados ligados, somam zero e não contam como receita/despesa", async () => {
    const a = await newAccount("Origem", "1.000,00");
    const b = await newAccount("Destino", "0");
    const r = await tx.createTransaction(db, userId, { kind: "TRANSFER", accountId: a.id, toAccountId: b.id, amount: "300,00", date: "2026-02-10", description: "Reserva" });
    expect(await balanceOf(a.id)).toBe("700.00");
    expect(await balanceOf(b.id)).toBe("300.00");
    const s = await tx.incomeExpenseSummary(db, userId, { month: "2026-02", months: 1 });
    expect(s.current.income.toFixed(2)).toBe("0.00");
    expect(s.current.expense.toFixed(2)).toBe("0.00");

    // editar um lado altera os dois
    const out = await db.transaction.findFirstOrThrow({ where: { transferGroupId: (r as { transferGroupId: string }).transferGroupId, kind: "TRANSFER_OUT" } });
    await tx.updateTransaction(db, userId, { id: out.id, date: "2026-02-11", description: "Reserva", amount: "250" });
    expect(await balanceOf(a.id)).toBe("750.00");
    expect(await balanceOf(b.id)).toBe("250.00");

    // excluir um lado exclui os dois
    await tx.deleteTransaction(db, userId, out.id);
    expect(await balanceOf(a.id)).toBe("1000.00");
    expect(await balanceOf(b.id)).toBe("0.00");
  });

  it("recusa mesma conta e moedas diferentes", async () => {
    const a = await newAccount("BR");
    const u = await newAccount("US", "0", { currency: "USD" });
    await expect(tx.createTransaction(db, userId, { kind: "TRANSFER", accountId: a.id, toAccountId: a.id, amount: "1", date: "2026-02-01", description: "x" })).rejects.toMatchObject({ code: "SAME_ACCOUNT" });
    await expect(tx.createTransaction(db, userId, { kind: "TRANSFER", accountId: a.id, toAccountId: u.id, amount: "1", date: "2026-02-01", description: "x" })).rejects.toMatchObject({ code: "CURRENCY" });
  });
});

describe("receitas e despesas", () => {
  it("resumo mensal por categoria, agrupando subcategorias na principal", async () => {
    const a = await newAccount("Conta", "0");
    const tree = await categories.listCategoryTree(db, userId);
    const alimentacao = tree.find((c) => c.name === "Alimentação")!;
    const mercado = alimentacao.children.find((c) => c.name === "Mercado")!;
    const salario = tree.find((c) => c.name === "Salário")!;
    await tx.createTransaction(db, userId, { kind: "INCOME", accountId: a.id, amount: "4000", date: "2026-03-05", description: "Salário", categoryId: salario.id });
    await tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "300", date: "2026-03-07", description: "Mercado", categoryId: mercado.id });
    await tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "50", date: "2026-03-08", description: "Padaria", categoryId: alimentacao.id });
    await tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "20", date: "2026-02-08", description: "Mês anterior" });
    await tx.createTransaction(db, userId, { kind: "ADJUSTMENT", accountId: a.id, amount: "5", direction: "DOWN", date: "2026-03-09", description: "Ajuste" });

    const s = await tx.incomeExpenseSummary(db, userId, { month: "2026-03", months: 2 });
    expect(s.current.income.toFixed(2)).toBe("4000.00");
    expect(s.current.expense.toFixed(2)).toBe("350.00");
    expect(s.series[0]!.expense.toFixed(2)).toBe("20.00");
    expect(s.expenseByCategory).toHaveLength(1);
    expect(s.expenseByCategory[0]).toMatchObject({ name: "Alimentação" });
    expect(s.expenseByCategory[0]!.total.toFixed(2)).toBe("350.00");

    // filtro por categoria principal inclui subcategorias
    const list = await tx.listTransactions(db, userId, { categoryId: alimentacao.id });
    expect(list.total).toBe(2);
    const byValue = await tx.listTransactions(db, userId, { min: "100", max: "1000" });
    expect(byValue.items.map((i) => i.description)).toEqual(["Mercado"]);
  });

  it("recusa data anterior ao saldo inicial", async () => {
    const a = await newAccount("Conta", "0", { openingDate: "2026-06-01" });
    await expect(tx.createTransaction(db, userId, { kind: "EXPENSE", accountId: a.id, amount: "1", date: "2026-05-31", description: "x" })).rejects.toMatchObject({ code: "BEFORE_OPENING" });
  });
});

describe("categorias", () => {
  it("padrões criados uma vez; só dois níveis; sem duplicar nome", async () => {
    await categories.ensureDefaultCategories(db, userId);
    await categories.ensureDefaultCategories(db, userId);
    const tree = await categories.listCategoryTree(db, userId);
    expect(tree.filter((c) => c.name === "Moradia")).toHaveLength(1);
    const moradia = tree.find((c) => c.name === "Moradia")!;
    const sub = moradia.children[0]!;
    await expect(categories.createCategory(db, userId, { name: "Neto", kind: "EXPENSE", parentId: sub.id })).rejects.toMatchObject({ code: "DEPTH" });
    await expect(categories.createCategory(db, userId, { name: "moradia", kind: "EXPENSE" })).rejects.toMatchObject({ code: "DUPLICATE" });
    await categories.setCategoryArchived(db, userId, moradia.id, true);
    const after = await categories.listCategoryTree(db, userId);
    expect(after.find((c) => c.name === "Moradia")).toBeUndefined();
  });
});

describe("importação CSV", () => {
  const csv = [
    "Data;Descrição;Valor;Categoria",
    "05/03/2026;Salário [DEMO];5.000,00;Salário",
    "06/03/2026;Café [DEMO];-8,50;Alimentação",
    "06/03/2026;Café [DEMO];-8,50;Alimentação",
    "07/03/2026;;-10,00;",
    "08/03/2026;Livro [DEMO];-45,90;Inexistente",
  ].join("\n");

  it("pré-visualiza, importa só o válido e detecta duplicatas na segunda vez", async () => {
    const a = await newAccount("Conta", "0");
    await categories.ensureDefaultCategories(db, userId);
    const p = await tx.previewImport(db, userId, a.id, csv);
    expect(p.counts).toEqual({ total: 5, new: 4, duplicate: 0, error: 1 });
    expect(p.rows[4]!.messages.join()).toMatch(/não encontrada/);
    expect(await db.transaction.count()).toBe(0); // pré-visualização não grava

    const r = await tx.commitImport(db, userId, a.id, csv, "extrato.csv");
    expect(r.imported).toBe(4);
    expect(await balanceOf(a.id)).toBe(String((5000 - 8.5 - 8.5 - 45.9).toFixed(2)));

    const again = await tx.previewImport(db, userId, a.id, csv);
    expect(again.counts.duplicate).toBe(4);
    await expect(tx.commitImport(db, userId, a.id, csv, "extrato.csv")).rejects.toMatchObject({ code: "NOTHING" });

    await tx.undoImport(db, userId, r.batchId);
    expect(await balanceOf(a.id)).toBe("0.00");
    expect((await tx.previewImport(db, userId, a.id, csv)).counts.new).toBe(4);
  });

  it("recusa arquivo sem as colunas obrigatórias e conta de outro usuário", async () => {
    const a = await newAccount("Conta", "0");
    await expect(tx.previewImport(db, userId, a.id, "foo;bar\n1;2")).rejects.toMatchObject({ code: "INVALID_FILE" });
    const theirs = await newAccount("Deles", "0", {}, otherUserId);
    await expect(tx.previewImport(db, userId, theirs.id, csv)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
