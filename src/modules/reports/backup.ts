import type { Db } from "@/lib/db";

export const BACKUP_FORMAT = "personal-finance-hub/backup";
export const BACKUP_VERSION = 1;

/**
 * Backup completo dos dados do usuário em JSON (seção 14 do prompt).
 * Fica de fora o que é credencial: senha, segredo do 2FA, códigos de recuperação e sessões.
 * Valores decimais saem como texto (sem perda de precisão).
 */
export async function exportBackup(db: Db, userId: string) {
  const where = { userId };
  const [user, settings, institutions, accounts, categories, transactions, assets, positions, operations, assetNotes, quotes, fxRates, cards, purchases, installments, invoicePayments, debts, debtEntries, netWorthSnapshots] =
    await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, name: true, createdAt: true } }),
      db.userSettings.findUnique({ where }),
      db.institution.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.account.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.category.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.transaction.findMany({ where, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
      db.asset.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.position.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.investmentOperation.findMany({ where, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
      db.assetNote.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.priceQuote.findMany({ where: { asset: { userId } }, orderBy: { asOf: "asc" } }),
      db.fxRate.findMany({ orderBy: { date: "asc" } }),
      db.creditCard.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.cardPurchase.findMany({ where, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
      db.cardInstallment.findMany({ where: { purchase: { userId } }, orderBy: [{ invoiceMonth: "asc" }] }),
      db.invoicePayment.findMany({ where, orderBy: { date: "asc" } }),
      db.debt.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.debtEntry.findMany({ where, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
      db.netWorthSnapshot.findMany({ where, orderBy: { date: "asc" } }),
    ]);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    user,
    data: { settings, institutions, accounts, categories, transactions, assets, positions, operations, assetNotes, quotes, fxRates, cards, purchases, installments, invoicePayments, debts, debtEntries, netWorthSnapshots },
  };
}

/** JSON legível; decimais já saem como texto (Decimal.toJSON), sem perda de precisão. */
export function backupToJson(backup: unknown): string {
  return JSON.stringify(backup, null, 1);
}
