import "server-only";
import { db } from "@/lib/db";
import { listAccountsWithBalances } from "@/modules/accounts/service";
import { listAssetsForForm, listBrokers } from "./service";
import type { AssetOption, BrokerOption, CashAccountOption } from "./ui/operation-form";

export async function loadOperationFormData(userId: string, market: "BR" | "INTL") {
  const [assets, brokers, accounts] = await Promise.all([listAssetsForForm(db, userId), listBrokers(db, userId), listAccountsWithBalances(db, userId)]);
  return {
    assets: assets.filter((a) => a.market === market).map((a): AssetOption => ({ id: a.id, ticker: a.ticker, name: a.name, category: a.category, currency: a.currency, trackByValue: a.trackByValue })),
    brokers: brokers.map((b): BrokerOption => ({ id: b.id, name: b.name })),
    accounts: accounts.map((a): CashAccountOption => ({ id: a.id, name: a.name, currency: a.currency, institutionName: a.institution.name })),
  };
}
