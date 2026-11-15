/**
 * Importa o histórico de um cartão (compras, parceladas e pagamentos) a partir de um arquivo JSON.
 *
 *   pnpm card:import private/meu-cartao.json            # simulação: mostra o que faria, não grava nada
 *   pnpm card:import private/meu-cartao.json --aplicar  # grava
 *   ... --cartao "Nome exato do cartão"                 # se mais de um cartão combinar
 *
 * Pode rodar mais de uma vez: o que já foi importado é pulado.
 * Guarde arquivos com dados reais em private/ (fora do Git).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { formatMoney } from "../src/lib/money";
import { formatMonthLong } from "../src/lib/dates";
import { invoiceDueMonth } from "../src/modules/cards/domain/cycle";
import { importCardHistory } from "../src/modules/cards/history-import";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const path = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--cartao");
  if (!path) throw new Error('Informe o arquivo: pnpm card:import private/arquivo.json [--aplicar] [--cartao "Nome"]');
  const apply = process.argv.includes("--aplicar");
  const raw = JSON.parse(readFileSync(path, "utf8"));

  const user = await db.user.findUnique({ where: { email: env().ALLOWED_USER_EMAIL } });
  if (!user) throw new Error("Usuário não encontrado. Rode pnpm user:create antes.");

  const r = await importCardHistory(db, user.id, raw, { apply, cardName: arg("--cartao") });

  console.log(`\nCartão: ${r.card.name}${r.card.created ? " (criado agora)" : " (cadastro atualizado)"}`);
  console.log(`Compras novas: ${r.purchasesCreated} · já importadas antes: ${r.purchasesAlreadyImported}`);
  if (r.purchasesManualDuplicates.length) {
    console.log(`Puladas por já existirem lançadas à mão (mesma data e valor): ${r.purchasesManualDuplicates.length}`);
    for (const d of r.purchasesManualDuplicates) console.log(`  - ${d.date}  ${formatMoney(d.amount)}  ${d.description}`);
  }
  if (r.manualInstallmentEntriesReplaced.length) {
    console.log(`Lançamentos manuais com o valor de uma parcela, substituídos pela compra parcelada completa: ${r.manualInstallmentEntriesReplaced.length}`);
    for (const d of r.manualInstallmentEntriesReplaced) console.log(`  - ${d.date}  ${formatMoney(d.amount)}  ${d.description}`);
  }
  console.log(`Pagamentos novos: ${r.paymentsCreated} · já existentes: ${r.paymentsSkipped}`);
  if (r.manualPurchasesRecomputed) console.log(`Parcelas de compras manuais movidas para a fatura certa: ${r.manualPurchasesRecomputed}`);
  if (r.uncategorized.length) console.log(`Categorias não encontradas (compras ficaram sem categoria): ${r.uncategorized.join(", ")}`);

  console.log("\nFatura (mês do vencimento)        Compras        Pago     A pagar   Conferência");
  for (const inv of r.invoices) {
    const check = inv.expectedCharges || inv.expectedRemaining ? (inv.ok ? "ok" : `DIFERENTE (esperado ${inv.expectedCharges ? formatMoney(inv.expectedCharges) : ""}${inv.expectedRemaining ? ` / a pagar ${formatMoney(inv.expectedRemaining)}` : ""})`) : "";
    console.log(
      `${formatMonthLong(invoiceDueMonth(inv.month, raw.card.closingDay, raw.card.dueDay)).padEnd(30)} ${formatMoney(inv.charges).padStart(12)} ${formatMoney(inv.paid).padStart(11)} ${formatMoney(inv.remaining).padStart(11)}   ${check}`,
    );
  }
  console.log(r.applied ? "\nPronto: dados gravados." : "\nSimulação: nada foi gravado. Para gravar, rode de novo com --aplicar.");
  if (r.invoices.some((i) => !i.ok)) process.exitCode = 3;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
