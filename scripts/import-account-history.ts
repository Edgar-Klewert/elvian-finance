/**
 * Importa o extrato de uma conta (vários meses) a partir de um arquivo JSON já classificado.
 *
 *   pnpm conta:import private/minha-conta.json            # simulação: mostra o resultado, não grava
 *   pnpm conta:import private/minha-conta.json --aplicar  # grava
 *
 * Pode rodar mais de uma vez: o que já foi importado é pulado.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { formatMoney } from "../src/lib/money";
import { formatDate } from "../src/lib/dates";
import { importAccountHistory } from "../src/modules/accounts/history-import";

async function main() {
  const path = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!path) throw new Error("Informe o arquivo: pnpm conta:import private/arquivo.json [--aplicar]");
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const user = await db.user.findUnique({ where: { email: env().ALLOWED_USER_EMAIL } });
  if (!user) throw new Error("Usuário não encontrado. Rode pnpm user:create antes.");

  const r = await importAccountHistory(db, user.id, raw, { apply: process.argv.includes("--aplicar") });
  console.log(`\nConta: ${r.account.name}${r.account.created ? " (criada agora)" : ""}`);
  if (r.account.previousOpening) console.log(`  Saldo inicial antes: ${formatMoney(r.account.previousOpening.balance)} em ${formatDate(r.account.previousOpening.date)} — trocado pelo do primeiro extrato.`);
  console.log(`Lançamentos novos: ${r.created} · já importados antes: ${r.alreadyImported} · iguais a lançamentos manuais (pulados): ${r.manualDuplicates}`);
  console.log(`Pagamentos de fatura ligados ao cartão: ${r.cardPaymentsLinked}`);
  if (r.cardPaymentsUnlinked.length) console.log(`  Sem fatura correspondente: ${r.cardPaymentsUnlinked.map((p) => `${formatDate(p.date)} ${formatMoney(p.amount)}`).join(", ")}`);
  for (const d of r.debtPayments) console.log(`Pagamento de dívida: ${formatDate(d.date)} ${formatMoney(d.amount)} → ${d.debt}${d.created ? " (dívida criada agora)" : ""} · saldo devedor depois: ${formatMoney(d.balanceAfter)}`);
  for (const d of r.debtPaymentsUnmatched) console.log(`  Sem dívida para "${d.match}" (${d.reason}): ${formatDate(d.date)} ${formatMoney(d.amount)} entrou como despesa.`);
  if (r.uncategorizedPaths.length) console.log(`Categorias não encontradas (ficaram sem categoria): ${r.uncategorizedPaths.join(", ")}`);
  console.log(`\nSaldo final calculado: ${formatMoney(r.finalBalance, r.currency)}${r.expectedFinalBalance ? ` · extrato: ${formatMoney(r.expectedFinalBalance, r.currency)} · ${r.ok ? "ok" : "DIFERENTE"}` : ""}`);
  console.log(r.applied ? "\nPronto: dados gravados." : "\nSimulação: nada foi gravado. Para gravar, rode de novo com --aplicar.");
  if (!r.ok) process.exitCode = 3;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
