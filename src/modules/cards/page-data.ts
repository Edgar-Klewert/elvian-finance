import "server-only";
import { db } from "@/lib/db";
import { listAccountsWithBalances, listInstitutions } from "@/modules/accounts/service";
import { listCategoryTree } from "@/modules/categories/service";

export async function loadCardFormData(userId: string) {
  const [banks, tree, accounts] = await Promise.all([listInstitutions(db, userId), listCategoryTree(db, userId), listAccountsWithBalances(db, userId)]);
  return {
    banks: banks.map((b) => ({ id: b.id, name: b.name })),
    categories: tree.filter((c) => c.kind === "EXPENSE").map((c) => ({ id: c.id, name: c.name, children: c.children.map((ch) => ({ id: ch.id, name: ch.name })) })),
    payAccounts: accounts.filter((a) => a.currency === "BRL").map((a) => ({ id: a.id, label: `${a.institution.name} · ${a.name}` })),
  };
}
