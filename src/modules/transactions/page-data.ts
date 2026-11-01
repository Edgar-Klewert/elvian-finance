import "server-only";
import { db } from "@/lib/db";
import { listAccountsWithBalances } from "@/modules/accounts/service";
import { listCategoryTree } from "@/modules/categories/service";
import type { AccountOption, CategoryOption } from "./ui/transaction-form";
import type { TransactionRow } from "./service";
import type { TxRowData } from "./ui/transaction-table";

/** Opções de conta e categoria para os formulários (somente dados do usuário). */
export async function loadFormOptions(userId: string) {
  const [accounts, tree] = await Promise.all([listAccountsWithBalances(db, userId), listCategoryTree(db, userId)]);
  const accountOptions: AccountOption[] = accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency, institutionName: a.institution.name }));
  const categoryOptions: CategoryOption[] = tree.map((c) => ({ id: c.id, name: c.name, kind: c.kind, children: c.children.map((ch) => ({ id: ch.id, name: ch.name })) }));
  return { accounts, accountOptions, categoryOptions, tree };
}

/** Decimal não atravessa a fronteira servidor → cliente: vira string. */
export function serializeRows(rows: TransactionRow[]): TxRowData[] {
  return rows.map((r) => ({ ...r, amount: r.amount.toFixed(2) }));
}
