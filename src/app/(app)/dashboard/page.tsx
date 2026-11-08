import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { db } from "@/lib/db";
import { currentMonth, formatMonthLong, formatMonthName, todayIso } from "@/lib/dates";
import { requireSession } from "@/modules/auth";
import { listAccountsWithBalances, listInstitutions, totalsByCurrency } from "@/modules/accounts/service";
import { incomeExpenseSummary, recentTransactions } from "@/modules/transactions/service";
import { getPortfolio } from "@/modules/investments/service";
import { loadFormOptions, serializeRows } from "@/modules/transactions/page-data";
import { NewAccountButton } from "@/modules/accounts/ui/account-form";
import { NewTransactionButton } from "@/modules/transactions/ui/transaction-form";
import { TransactionTable } from "@/modules/transactions/ui/transaction-table";
import { Money } from "@/components/money/money";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const { user } = await requireSession();
  const first = (user.name ?? "").split(" ")[0];
  const month = currentMonth();
  const today = todayIso();
  const [accounts, institutions, summary, recent, { accountOptions, categoryOptions }, portfolio] = await Promise.all([
    listAccountsWithBalances(db, user.id),
    listInstitutions(db, user.id),
    incomeExpenseSummary(db, user.id, { month, months: 1 }),
    recentTransactions(db, user.id, 6),
    loadFormOptions(user.id),
    getPortfolio(db, user.id),
  ]);
  const invested = portfolio.totals.valueBRL;
  const hasInvestments = portfolio.rows.length > 0;
  const totals = totalsByCurrency(accounts);
  const brl = totals.find((t) => t.currency === "BRL");
  const others = totals.filter((t) => t.currency !== "BRL");
  const hasAccounts = accounts.length > 0 || hasInvestments;
  const netWorth = (brl?.total ?? invested.minus(invested)).plus(invested);
  const m = summary.current;

  const steps = [
    { title: "Cadastre suas contas", body: "Bancos e saldos iniciais. É a base do patrimônio.", href: "/contas", done: hasAccounts, stage: null },
    { title: "Registre movimentações", body: "Lance entradas e saídas ou importe um extrato em CSV.", href: "/movimentacoes", done: recent.length > 0, stage: null },
    { title: "Registre seus investimentos", body: "Corretoras, ativos e operações no Brasil e no exterior.", href: "/investimentos/nacional", done: hasInvestments, stage: null },
    { title: "Adicione cartões e dívidas", body: "Faturas, parcelamentos e saldos devedores entram nos passivos.", href: "/cartoes", done: false, stage: "Etapa 4" },
  ];

  return (
    <div className="grid gap-10">
      <section aria-labelledby="pl" className="grid gap-2">
        <p className="text-muted">{first ? `Olá, ${first}.` : "Olá."} Seu patrimônio líquido</p>
        {hasAccounts ? (
          <h1 id="pl">
            <Money value={netWorth} className="font-[family-name:var(--font-figure)] text-[clamp(44px,7vw,76px)] leading-none font-medium tracking-tight" />
          </h1>
        ) : (
          <h1 id="pl" className="font-[family-name:var(--font-figure)] text-[clamp(44px,7vw,76px)] leading-none font-medium tracking-tight text-muted/60" data-sensitive>
            R$ —
          </h1>
        )}
        <p className="max-w-[65ch] text-muted">
          {hasAccounts
            ? `Contas em reais${hasInvestments ? " + investimentos" : ""}. Cartões e dívidas entram no cálculo na Etapa 4.${portfolio.totals.positionsAtCost ? ` ${portfolio.totals.positionsAtCost} investimento(s) sem cotação somado(s) pelo custo.` : ""}`
            : "Ainda não há dados. O valor aparece assim que houver contas cadastradas — nada é estimado."}
          {others.length ? ` Contas em ${others.map((o) => o.currency).join(", ")} aparecem em Contas até haver câmbio.` : ""}
        </p>
        {!hasAccounts ? (
          <div className="mt-3">
            <NewAccountButton institutions={institutions.map((i) => ({ id: i.id, name: i.name }))} today={today} label="Cadastrar primeira conta" />
          </div>
        ) : null}
      </section>

      {hasAccounts ? (
        <section aria-label={`Resumo de ${formatMonthLong(month)}`} className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-5">
          <Kpi label="Em contas" value={brl?.total.toFixed(2) ?? "0"} href="/contas" />
          <Kpi label="Investido" value={invested.toFixed(2)} href="/investimentos/nacional" />
          <Kpi label={`Receitas em ${formatMonthName(month)}`} value={m.income.toFixed(2)} href="/receitas-despesas" />
          <Kpi label={`Despesas em ${formatMonthName(month)}`} value={m.expense.toFixed(2)} href="/receitas-despesas" />
          <Kpi label="Resultado do mês" value={m.result.toFixed(2)} signed href="/receitas-despesas" />
        </section>
      ) : null}

      {hasAccounts ? (
        <section aria-labelledby="ultimas">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 id="ultimas" className="text-lg font-semibold">
              Últimas movimentações
            </h2>
            <div className="flex gap-2">
              {recent.length ? (
                <Link href="/movimentacoes" className="self-center text-sm text-muted underline-offset-4 hover:underline">
                  Ver todas
                </Link>
              ) : null}
              <NewTransactionButton accounts={accountOptions} categories={categoryOptions} today={today} variant="outline" />
            </div>
          </div>
          {recent.length ? (
            <TransactionTable rows={serializeRows(recent)} categories={categoryOptions} />
          ) : (
            <p className="rounded-lg border border-dashed border-border px-5 py-6 text-muted">Nenhuma movimentação ainda. Registre a primeira ou importe um extrato em Configurações → Importação.</p>
          )}
        </section>
      ) : null}

      <section aria-labelledby="passos" className="rounded-lg border border-border bg-surface">
        <h2 id="passos" className="border-b border-border px-5 py-4 text-[15px] font-semibold">
          Primeiros passos
        </h2>
        <ol className="divide-y divide-border">
          {steps.map((s, i) => (
            <li key={s.href} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-full border font-[family-name:var(--font-figure)]",
                  s.done ? "border-positive/60 bg-positive/10 text-positive" : "border-brass/50 text-brass",
                )}
              >
                {s.done ? <Check className="size-4" aria-label="Concluído" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <Link href={s.href} className={cn("font-medium underline-offset-4 hover:underline", s.done && "text-muted line-through decoration-muted/50")}>
                  {s.title}
                </Link>
                <p className="text-sm text-muted">{s.body}</p>
              </div>
              {s.stage ? <span className="basis-full pl-12 text-sm text-muted sm:basis-auto sm:pl-0">Disponível na {s.stage}</span> : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Kpi({ label, value, href, signed }: { label: string; value: string; href: string; signed?: boolean }) {
  return (
    <Link href={href} className="bg-surface p-5 transition-colors hover:bg-surface-2/60">
      <p className="text-sm text-muted">{label}</p>
      <Money value={value} signed={signed} tone={signed ? "auto" : "none"} className="mt-1 block text-2xl font-medium tracking-tight" />
    </Link>
  );
}
