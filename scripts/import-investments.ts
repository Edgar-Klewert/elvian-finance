/**
 * Importa o histórico de investimentos (compras, aplicações, proventos e cotações do app) de um arquivo JSON.
 *
 *   pnpm inv:import private/investimentos.json               # simulação: mostra as posições, não grava
 *   pnpm inv:import private/investimentos.json --aplicar     # grava
 *   ... --substituir   # apaga as operações lançadas à mão nas MESMAS posições e usa as do arquivo
 *
 * Pode rodar mais de uma vez: o que já foi importado é pulado.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { formatMoney } from "../src/lib/money";
import { importInvestmentHistory } from "../src/modules/investments/history-import";

async function main() {
  const path = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!path) throw new Error("Informe o arquivo: pnpm inv:import private/arquivo.json [--aplicar] [--substituir]");
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const user = await db.user.findUnique({ where: { email: env().ALLOWED_USER_EMAIL } });
  if (!user) throw new Error("Usuário não encontrado. Rode pnpm user:create antes.");

  const r = await importInvestmentHistory(db, user.id, raw, { apply: process.argv.includes("--aplicar"), replaceManual: process.argv.includes("--substituir") });

  console.log(`\nOperações novas: ${r.created} · já importadas antes: ${r.alreadyImported}`);
  if (r.fxMissing.length) console.log(`  Sem câmbio (PTAX indisponível agora; o custo em reais fica incompleto): ${r.fxMissing.join(", ")}. Rode de novo com internet.`);
  for (const m of r.moved) console.log(`  ${m.position}: movida de ${m.from} para ${m.to}.`);
  for (const c of r.manualConflicts) {
    console.log(
      c.replaced
        ? `  ${c.position}: ${c.operations} operação(ões) lançada(s) à mão foram substituídas pelas do arquivo.`
        : `  ${c.position}: já tem ${c.operations} operação(ões) lançada(s) à mão — posição PULADA. Rode com --substituir para trocar pelas do arquivo.`,
    );
  }
  console.log("\nPosição                          Corretora              Quantidade   Preço médio      Custo        Valor atual  Conferência");
  for (const p of r.positions) {
    console.log(
      `${p.label.slice(0, 32).padEnd(32)} ${p.broker.slice(0, 22).padEnd(22)} ${(p.byValue ? "-" : p.quantity).padStart(10)} ${(p.avgPrice && !p.byValue ? formatMoney(p.avgPrice, p.currency) : "-").padStart(13)} ${formatMoney(p.invested, p.currency).padStart(12)} ${(p.value ? formatMoney(p.value, p.currency) : p.quantity === "0" ? "encerrada" : "-").padStart(14)}  ${p.expected ? (p.ok ? "ok" : `DIFERENTE (esperado ${p.expected})`) : ""}`,
    );
  }
  console.log(r.applied ? "\nPronto: dados gravados." : "\nSimulação: nada foi gravado. Para gravar, rode de novo com --aplicar.");
  if (r.positions.some((p) => !p.ok)) process.exitCode = 3;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
