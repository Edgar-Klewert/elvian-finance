import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { addMonths, dateOnly, monthRange, toIsoDate } from "@/lib/dates";
import { D, Decimal, parseMoneyInput } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { assertAccountOwned } from "@/modules/accounts/service";
import { assertCategoryUsable } from "@/modules/categories/service";
import { isLinkedKind, signedAmount, type TxKind } from "./domain/rules";
import { dedupeHash, parseStatement, withOccurrences } from "./domain/csv";
import { transactionInputSchema, transactionUpdateSchema, type TransactionFilters } from "./schemas";

const dec = (v: Decimal) => new Prisma.Decimal(v.toFixed(4));

function assertDateAfterOpening(date: string, openingDate: Date) {
  if (date < toIsoDate(openingDate)) {
    throw new AppError("BEFORE_OPENING", `A data não pode ser anterior à data do saldo inicial da conta (${toIsoDate(openingDate).split("-").reverse().join("/")}).`);
  }
}

/** Entrada, saída, ajuste ou transferência (que gera dois lançamentos ligados). */
export async function createTransaction(db: Db, userId: string, raw: unknown) {
  const input = transactionInputSchema.parse(raw);
  const value = parseMoneyInput(input.amount)!;
  const account = await assertAccountOwned(db, userId, input.accountId);
  if (account.archivedAt) throw new AppError("ARCHIVED", "Esta conta está arquivada.");
  assertDateAfterOpening(input.date, account.openingDate);

  if (input.kind === "TRANSFER") {
    if (input.toAccountId === input.accountId) throw new AppError("SAME_ACCOUNT", "Escolha contas diferentes para a transferência.");
    const to = await assertAccountOwned(db, userId, input.toAccountId);
    if (to.archivedAt) throw new AppError("ARCHIVED", "A conta de destino está arquivada.");
    if (to.currency !== account.currency) {
      throw new AppError("CURRENCY", "Transferência entre moedas diferentes ainda não é suportada (chega com o câmbio, na Etapa 3).");
    }
    assertDateAfterOpening(input.date, to.openingDate);
    const group = randomUUID();
    await db.$transaction([
      db.transaction.create({
        data: { userId, accountId: account.id, kind: "TRANSFER_OUT", amount: dec(signedAmount("TRANSFER_OUT", value)), date: dateOnly(input.date), description: input.description, notes: input.notes, transferGroupId: group },
      }),
      db.transaction.create({
        data: { userId, accountId: to.id, kind: "TRANSFER_IN", amount: dec(signedAmount("TRANSFER_IN", value)), date: dateOnly(input.date), description: input.description, notes: input.notes, transferGroupId: group },
      }),
      db.auditLog.create({ data: { userId, action: "transaction.transfer", entity: "Transaction", entityId: group } }),
    ]);
    return { transferGroupId: group };
  }

  let categoryId: string | null = null;
  if ((input.kind === "INCOME" || input.kind === "EXPENSE") && input.categoryId) {
    categoryId = (await assertCategoryUsable(db, userId, input.categoryId, input.kind)).id;
  }
  const amount =
    input.kind === "ADJUSTMENT" ? signedAmount("ADJUSTMENT", input.direction === "UP" ? value : value.negated()) : signedAmount(input.kind, value);

  const tx = await db.transaction.create({
    data: { userId, accountId: account.id, kind: input.kind, amount: dec(amount), date: dateOnly(input.date), description: input.description, notes: input.notes, categoryId },
  });
  await db.auditLog.create({ data: { userId, action: `transaction.create`, entity: "Transaction", entityId: tx.id } });
  return { id: tx.id };
}

/** Edita data, descrição, valor, categoria e notas. Numa transferência, os dois lados mudam juntos. */
export async function updateTransaction(db: Db, userId: string, raw: unknown) {
  const input = transactionUpdateSchema.parse(raw);
  const current = await db.transaction.findFirst({ where: { id: input.id, userId, deletedAt: null }, include: { account: true, operation: { select: { id: true } }, invoicePayment: { select: { id: true } }, debtEntry: { select: { id: true } } } });
  if (!current) throw new AppError("NOT_FOUND", "Lançamento não encontrado.", 404);
  if (current.operation || current.invoicePayment || current.debtEntry || isLinkedKind(current.kind as TxKind)) throw new AppError("LINKED", "Este lançamento foi gerado por investimentos, cartões ou dívidas. Altere-o na tela de origem.");
  assertDateAfterOpening(input.date, current.account.openingDate);
  const value = parseMoneyInput(input.amount)!;
  const kind = current.kind as TxKind;

  if (current.transferGroupId) {
    const pair = await db.transaction.findMany({ where: { userId, transferGroupId: current.transferGroupId, deletedAt: null }, include: { account: true } });
    for (const p of pair) assertDateAfterOpening(input.date, p.account.openingDate);
    await db.$transaction(
      pair.map((p) =>
        db.transaction.update({
          where: { id: p.id },
          data: { date: dateOnly(input.date), description: input.description, notes: input.notes, amount: dec(signedAmount(p.kind as TxKind, value)) },
        }),
      ),
    );
    return;
  }

  let categoryId: string | null = current.categoryId;
  if (kind === "INCOME" || kind === "EXPENSE") {
    categoryId = input.categoryId ? (await assertCategoryUsable(db, userId, input.categoryId, kind)).id : null;
  }
  // No ajuste, o valor digitado é positivo e o sentido original é mantido.
  const amount = kind === "ADJUSTMENT" ? (D(current.amount).isNegative() ? value.negated() : value) : signedAmount(kind, value);
  await db.transaction.update({
    where: { id: current.id },
    data: { date: dateOnly(input.date), description: input.description, notes: input.notes, categoryId, amount: dec(amount) },
  });
  await db.auditLog.create({ data: { userId, action: "transaction.update", entity: "Transaction", entityId: current.id } });
}

/** Exclusão lógica (mantém histórico/auditoria). Transferências são excluídas nos dois lados. */
export async function deleteTransaction(db: Db, userId: string, id: string) {
  const current = await db.transaction.findFirst({ where: { id, userId, deletedAt: null }, include: { operation: { select: { id: true } }, invoicePayment: { select: { id: true } }, debtEntry: { select: { id: true } } } });
  if (!current) throw new AppError("NOT_FOUND", "Lançamento não encontrado.", 404);
  if (current.operation || current.invoicePayment || current.debtEntry || isLinkedKind(current.kind as TxKind)) throw new AppError("LINKED", "Este lançamento foi gerado por investimentos, cartões ou dívidas. Exclua-o na tela de origem.");
  const now = new Date();
  await db.transaction.updateMany({
    where: { userId, deletedAt: null, ...(current.transferGroupId ? { transferGroupId: current.transferGroupId } : { id }) },
    data: { deletedAt: now },
  });
  await db.auditLog.create({ data: { userId, action: "transaction.delete", entity: "Transaction", entityId: id } });
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

export const PAGE_SIZE = 50;

function buildWhere(userId: string, f: TransactionFilters): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { userId, deletedAt: null };
  const range = f.month ? monthRange(f.month) : { from: f.from, to: f.to };
  if (range.from || range.to) {
    where.date = { ...(range.from ? { gte: dateOnly(range.from) } : {}), ...(range.to ? { lte: dateOnly(range.to) } : {}) };
  }
  if (f.accountId) where.accountId = f.accountId;
  if (f.institutionId) where.account = { institutionId: f.institutionId };
  if (f.categoryId) where.OR = [{ categoryId: f.categoryId }, { category: { parentId: f.categoryId } }];
  if (f.kind === "TRANSFER") where.kind = { in: ["TRANSFER_IN", "TRANSFER_OUT"] };
  else if (f.kind === "INVESTMENT") where.kind = { in: ["INVESTMENT_OUT", "INVESTMENT_IN", "INVESTMENT_INCOME"] };
  else if (f.kind === "PAYMENTS") where.kind = { in: ["CARD_PAYMENT", "DEBT_PAYMENT"] };
  else if (f.kind) where.kind = f.kind;
  const min = f.min ? parseMoneyInput(f.min)?.abs() : null;
  const max = f.max ? parseMoneyInput(f.max)?.abs() : null;
  if (min || max) {
    // Filtro por valor absoluto (entradas e saídas)
    const conds: Prisma.TransactionWhereInput[] = [];
    if (min) conds.push({ OR: [{ amount: { gte: dec(min) } }, { amount: { lte: dec(min.negated()) } }] });
    if (max) conds.push({ amount: { lte: dec(max), gte: dec(max.negated()) } });
    where.AND = conds;
  }
  if (f.q) where.description = { contains: f.q, mode: "insensitive" };
  return where;
}

export interface TransactionRow {
  id: string;
  kind: TxKind;
  amount: Decimal;
  date: string;
  description: string;
  notes: string | null;
  source: string;
  account: { id: string; name: string; currency: string; institution: { name: string; color: string } };
  category: { id: string; name: string; parentName: string | null; color: string | null } | null;
  counterpart: { id: string; name: string } | null;
}

export async function listTransactions(db: Db, userId: string, f: TransactionFilters, scope?: { currency: "BRL" | "FOREIGN" }) {
  const where = buildWhere(userId, f);
  if (scope) where.account = { ...(where.account as Prisma.AccountWhereInput | undefined), currency: scope.currency === "BRL" ? "BRL" : { not: "BRL" } };
  const page = f.page ?? 1;
  const [total, rows] = await Promise.all([
    db.transaction.count({ where }),
    db.transaction.findMany({
      where,
      include: {
        account: { select: { id: true, name: true, currency: true, institution: { select: { name: true, color: true } } } },
        category: { select: { id: true, name: true, color: true, parent: { select: { name: true, color: true } } } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  // Conta do outro lado das transferências mostradas
  const groups = rows.map((r) => r.transferGroupId).filter((g): g is string => !!g);
  const pairs = groups.length
    ? await db.transaction.findMany({ where: { userId, transferGroupId: { in: groups } }, select: { id: true, transferGroupId: true, account: { select: { id: true, name: true } } } })
    : [];

  const items: TransactionRow[] = rows.map((r) => {
    const other = r.transferGroupId ? pairs.find((p) => p.transferGroupId === r.transferGroupId && p.id !== r.id) : undefined;
    return {
      id: r.id,
      kind: r.kind as TxKind,
      amount: D(r.amount),
      date: toIsoDate(r.date),
      description: r.description,
      notes: r.notes,
      source: r.source,
      account: r.account,
      category: r.category
        ? { id: r.category.id, name: r.category.name, parentName: r.category.parent?.name ?? null, color: r.category.color ?? r.category.parent?.color ?? null }
        : null,
      counterpart: other ? other.account : null,
    };
  });
  return { items, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/**
 * Receitas e despesas por mês e por categoria. Só INCOME/EXPENSE entram;
 * transferências e ajustes ficam de fora para não distorcer o resultado.
 * Contas em moeda diferente da base não são somadas sem câmbio.
 */
/**
 * Fluxos de receitas e despesas: lançamentos de conta + compras no cartão (despesa na data da compra) + juros de dívidas.
 * Pagamento de fatura e amortização de dívida NÃO entram (evita contar a mesma despesa duas vezes). FGTS fica de fora.
 */
function cashFlowsSql(userId: string, currency: string, from: string, toDate: string) {
  return Prisma.sql`
    SELECT t."date" AS date, CASE WHEN t."kind" = 'INVESTMENT_INCOME' THEN 'INCOME' ELSE t."kind"::text END AS kind, t."amount" AS amount, t."categoryId" AS "categoryId", 'tx' AS src
    FROM "Transaction" t JOIN "Account" a ON a."id" = t."accountId"
    WHERE t."userId" = ${userId} AND t."deletedAt" IS NULL AND a."currency" = ${currency} AND a."type" <> 'FGTS'
      AND t."kind" IN ('INCOME', 'EXPENSE', 'INVESTMENT_INCOME')
      AND t."date" >= ${dateOnly(from)} AND t."date" <= ${dateOnly(toDate)}
    UNION ALL
    SELECT p."date", 'EXPENSE', -p."totalAmount", p."categoryId", 'card'
    FROM "CardPurchase" p
    WHERE p."userId" = ${userId} AND p."deletedAt" IS NULL AND p."isBalanceCarry" = false AND ${currency} = 'BRL'
      AND p."date" >= ${dateOnly(from)} AND p."date" <= ${dateOnly(toDate)}
    UNION ALL
    SELECT e."date", 'EXPENSE', -e."interest", NULL, 'debt'
    FROM "DebtEntry" e
    WHERE e."userId" = ${userId} AND e."kind" = 'PAYMENT' AND e."interest" > 0 AND ${currency} = 'BRL'
      AND e."date" >= ${dateOnly(from)} AND e."date" <= ${dateOnly(toDate)}`;
}

/** Receitas ou despesas por categoria principal e mês, num intervalo de meses (relatórios). */
export async function categoryByMonth(db: Db, userId: string, opts: { firstMonth: string; months: number; kind: "INCOME" | "EXPENSE"; currency?: string }) {
  const lastMonth = addMonths(opts.firstMonth, opts.months - 1);
  const rows = await db.$queryRaw<{ month: string; categoryId: string | null; name: string | null; color: string | null; total: Prisma.Decimal }[]>`
    SELECT to_char(f.date, 'YYYY-MM') AS month,
           COALESCE(p."id", c."id") AS "categoryId",
           COALESCE(p."name", c."name", CASE WHEN f.src = 'debt' THEN 'Juros e encargos de dívidas' END) AS name,
           COALESCE(p."color", c."color") AS color,
           SUM(f.amount) AS total
    FROM (${cashFlowsSql(userId, opts.currency ?? "BRL", monthRange(opts.firstMonth).from, monthRange(lastMonth).to)}) f
      LEFT JOIN "Category" c ON c."id" = f."categoryId"
      LEFT JOIN "Category" p ON p."id" = c."parentId"
    WHERE f.kind = ${opts.kind}
    GROUP BY 1, 2, 3, 4
  `;
  const months = Array.from({ length: opts.months }, (_, i) => addMonths(opts.firstMonth, i));
  const cats = new Map<string, { categoryId: string | null; name: string; color: string | null; byMonth: Record<string, Decimal>; total: Decimal }>();
  for (const r of rows) {
    const key = r.categoryId ?? `__${r.name ?? "none"}`;
    const cat = cats.get(key) ?? { categoryId: r.categoryId, name: r.name ?? "Sem categoria", color: r.color, byMonth: {}, total: new Decimal(0) };
    const v = D(r.total).abs();
    cat.byMonth[r.month] = (cat.byMonth[r.month] ?? new Decimal(0)).plus(v);
    cat.total = cat.total.plus(v);
    cats.set(key, cat);
  }
  return { months, categories: [...cats.values()].sort((a, b) => b.total.comparedTo(a.total)) };
}

export async function incomeExpenseSummary(db: Db, userId: string, opts: { month: string; months?: number; currency?: string }) {
  const currency = opts.currency ?? "BRL";
  const months = opts.months ?? 6;
  const firstMonth = addMonths(opts.month, -(months - 1));
  const { from, to } = monthRange(opts.month);
  const { from: seriesFrom } = monthRange(firstMonth);

  const flows = (from: string, toDate: string) => cashFlowsSql(userId, currency, from, toDate);

  const rows = await db.$queryRaw<{ month: string; kind: string; total: Prisma.Decimal }[]>`
    SELECT to_char(f.date, 'YYYY-MM') AS month, f.kind, SUM(f.amount) AS total
    FROM (${flows(seriesFrom, to)}) f
    GROUP BY 1, 2
  `;
  const series = Array.from({ length: months }, (_, i) => {
    const m = addMonths(firstMonth, i);
    const inc = rows.find((r) => r.month === m && r.kind === "INCOME");
    const exp = rows.find((r) => r.month === m && r.kind === "EXPENSE");
    const income = D(inc?.total ?? 0);
    const expense = D(exp?.total ?? 0).abs();
    return { month: m, income, expense, result: income.minus(expense) };
  });

  const byCat = await db.$queryRaw<{ categoryId: string | null; name: string | null; color: string | null; kind: string; total: Prisma.Decimal }[]>`
    SELECT COALESCE(p."id", c."id") AS "categoryId",
           COALESCE(p."name", c."name", CASE WHEN f.src = 'debt' THEN 'Juros e encargos de dívidas' END) AS name,
           COALESCE(p."color", c."color") AS color,
           f.kind, SUM(f.amount) AS total
    FROM (${flows(from, to)}) f
      LEFT JOIN "Category" c ON c."id" = f."categoryId"
      LEFT JOIN "Category" p ON p."id" = c."parentId"
    GROUP BY 1, 2, 3, 4
  `;
  const categories = (kind: "INCOME" | "EXPENSE") =>
    byCat
      .filter((r) => r.kind === kind)
      .map((r) => ({ categoryId: r.categoryId, name: r.name ?? "Sem categoria", color: r.color, total: D(r.total).abs() }))
      .sort((a, b) => b.total.comparedTo(a.total));

  const current = series[series.length - 1]!;
  return { currency, series, current, expenseByCategory: categories("EXPENSE"), incomeByCategory: categories("INCOME") };
}

export async function recentTransactions(db: Db, userId: string, take = 8, scope?: { currency: "BRL" | "FOREIGN" }) {
  const { items } = await listTransactions(db, userId, { page: 1 } as TransactionFilters, scope);
  return items.slice(0, take);
}

// ---------------------------------------------------------------------------
// Importação CSV (pré-visualização + confirmação)
// ---------------------------------------------------------------------------

export type PreviewStatus = "new" | "duplicate" | "error";

export interface PreviewRow {
  line: number;
  date: string | null;
  description: string;
  amount: string | null; // decimal com sinal, em string
  categoryName: string | null;
  categoryId: string | null;
  status: PreviewStatus;
  messages: string[];
}

/**
 * Lê o arquivo e marca cada linha como nova, duplicada (já existe na conta ou
 * repetida em importação anterior) ou com erro. Nada é gravado aqui.
 */
export async function previewImport(db: Db, userId: string, accountId: string, csvText: string) {
  const account = await assertAccountOwned(db, userId, accountId);
  const parsed = parseStatement(csvText);
  if (parsed.error) throw new AppError("INVALID_FILE", parsed.error);

  const cats = await db.category.findMany({ where: { userId, archivedAt: null }, select: { id: true, name: true, kind: true } });
  const findCat = (name: string | null, kind: "INCOME" | "EXPENSE") =>
    name ? (cats.find((c) => c.kind === kind && c.name.localeCompare(name, "pt-BR", { sensitivity: "base" }) === 0)?.id ?? null) : null;

  const valid = parsed.rows.filter((r) => r.errors.length === 0) as (typeof parsed.rows[number] & { date: string; amount: Decimal })[];
  const withOcc = withOccurrences(valid);
  const hashes = withOcc.map((r) => dedupeHash(account.id, r.date, r.amount, r.description, r.occurrence));
  const existing = new Set(
    (await db.transaction.findMany({ where: { userId, accountId: account.id, deletedAt: null, dedupeHash: { in: hashes } }, select: { dedupeHash: true } })).map((t) => t.dedupeHash),
  );

  // Também detecta lançamentos manuais equivalentes (mesma data e valor) — aviso, não bloqueio.
  const manualMatches = valid.length
    ? await db.transaction.findMany({
        where: { userId, accountId: account.id, deletedAt: null, dedupeHash: null, date: { in: [...new Set(valid.map((v) => dateOnly(v.date)))] } },
        select: { date: true, amount: true },
      })
    : [];

  const rows: PreviewRow[] = parsed.rows.map((r) => {
    if (r.errors.length) {
      return { line: r.line, date: r.date, description: r.description, amount: r.amount?.toFixed(2) ?? null, categoryName: r.categoryName, categoryId: null, status: "error", messages: r.errors };
    }
    const idx = withOcc.findIndex((w) => w.line === r.line);
    const hash = hashes[idx]!;
    const messages: string[] = [];
    let status: PreviewStatus = "new";
    if (existing.has(hash)) {
      status = "duplicate";
      messages.push("Já importado anteriormente");
    } else if (r.date! < toIsoDate(account.openingDate)) {
      status = "error";
      messages.push("Data anterior ao saldo inicial da conta");
    } else if (manualMatches.some((m) => toIsoDate(m.date) === r.date && D(m.amount).equals(r.amount!))) {
      messages.push("Há um lançamento manual com mesma data e valor — confira se não é o mesmo");
    }
    const kind = r.amount!.isNegative() ? "EXPENSE" : "INCOME";
    const categoryId = findCat(r.categoryName, kind);
    if (r.categoryName && !categoryId) messages.push(`Categoria "${r.categoryName}" não encontrada — ficará sem categoria`);
    return { line: r.line, date: r.date, description: r.description, amount: r.amount!.toFixed(2), categoryName: r.categoryName, categoryId, status, messages };
  });

  return {
    account: { id: account.id, name: account.name, currency: account.currency },
    rows,
    counts: {
      total: rows.length,
      new: rows.filter((r) => r.status === "new").length,
      duplicate: rows.filter((r) => r.status === "duplicate").length,
      error: rows.filter((r) => r.status === "error").length,
    },
  };
}

/** Grava as linhas novas. Reprocessa o arquivo no servidor: o cliente não decide o que é válido. */
export async function commitImport(db: Db, userId: string, accountId: string, csvText: string, filename: string) {
  const preview = await previewImport(db, userId, accountId, csvText);
  const toImport = preview.rows.filter((r) => r.status === "new");
  if (!toImport.length) throw new AppError("NOTHING", "Nenhuma linha nova para importar.");

  const valid = toImport.map((r) => ({ ...r, date: r.date!, amount: new Decimal(r.amount!) }));
  // Ocorrências precisam considerar todas as linhas válidas do arquivo, como na pré-visualização.
  const allValid = preview.rows.filter((r) => r.status !== "error").map((r) => ({ line: r.line, date: r.date!, amount: new Decimal(r.amount!), description: r.description }));
  const occ = new Map(withOccurrences(allValid).map((r) => [r.line, r.occurrence]));

  const batch = await db.$transaction(async (tx) => {
    const b = await tx.importBatch.create({
      data: { userId, accountId, filename: filename.slice(0, 200), totalRows: preview.counts.total, importedRows: valid.length, skippedRows: preview.counts.total - valid.length },
    });
    await tx.transaction.createMany({
      data: valid.map((r) => ({
        userId,
        accountId,
        kind: r.amount.isNegative() ? ("EXPENSE" as const) : ("INCOME" as const),
        amount: dec(r.amount),
        date: dateOnly(r.date),
        description: r.description,
        categoryId: r.categoryId,
        importBatchId: b.id,
        source: "IMPORT" as const,
        dedupeHash: dedupeHash(accountId, r.date, r.amount, r.description, occ.get(r.line) ?? 1),
      })),
    });
    await tx.auditLog.create({ data: { userId, action: "transaction.import", entity: "ImportBatch", entityId: b.id, metadata: { rows: valid.length } } });
    return b;
  });
  return { batchId: batch.id, imported: valid.length, skipped: preview.counts.total - valid.length };
}

/** Desfaz uma importação inteira (exclusão lógica dos lançamentos do lote). */
export async function undoImport(db: Db, userId: string, batchId: string) {
  const b = await db.importBatch.findFirst({ where: { id: batchId, userId } });
  if (!b) throw new AppError("NOT_FOUND", "Importação não encontrada.", 404);
  const { count } = await db.transaction.updateMany({ where: { userId, importBatchId: b.id, deletedAt: null }, data: { deletedAt: new Date(), dedupeHash: null } });
  await db.auditLog.create({ data: { userId, action: "transaction.import_undo", entity: "ImportBatch", entityId: b.id } });
  return count;
}
