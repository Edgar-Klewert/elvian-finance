import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { db } from "@/lib/db";
import { currentMonth, formatMonthLong, formatMonthName, todayIso } from "@/lib/dates";
import { requireSession } from "@/modules/auth";
import { listAccountsWithBalances, listInstitutions, totalsByCurrency } from "@/modules/accounts/service";
import { incomeExpenseSummary, recentTransactions } from "@/modules/transactions/service";
import { getPortfolio } from "@/modules/investments/service";
import { cardAlerts, cardsLiability, listCards } from "@/modules/cards/service";
import { debtAlerts, debtsLiability } from "@/modules/debts/service";
import { AlertTriangle, CalendarClock } from "lucide-react";
import { Decimal } from "@/lib/money";
import { formatDate } from "@/lib/dates";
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
  const [cardDebt, debtTotal, cards, cAlerts, dAlerts] = await Promise.all([cardsLiability(db, user.id), debtsLiability(db, user.id), listCards(db, user.id), cardAlerts(db, user.id), debtAlerts(db, user.id)]);
  const invoicesToPay = cards.reduce((a, c) => a.plus(c.toPay), new Decimal(0));
  const liabilities = cardDebt.plus(debtTotal);
  const invested = portfolio.totals.valueBRL;
  const hasInvestments = portfolio.rows.length > 0;
  const totals = totalsByCurrency(accounts);
  const brl = totals.find((t) => t.currency === "BRL");
  const others = totals.filter((t) => t.currency !== "BRL");
  const hasAccounts = accounts.length > 0 || hasInvestments || cards.length > 0 || debtTotal.gt(0);
  const netWorth = (brl?.total ?? new Decimal(0)).plus(invested).minus(liabilities);
  const m = summary.current;

  const steps = [
    { title: "Cadastre suas contas", body: "Bancos e saldos iniciais. É a base do patrimônio.", href: "/contas", done: hasAccounts, stage: null },
    { title: "Registre movimentações", body: "Lance entradas e saídas ou importe um extrato em CSV.", href: "/movimentacoes", done: recent.length > 0, stage: null },
    { title: "Registre seus investimentos", body: "Corretoras, ativos e operações no Brasil e no exterior.", href: "/investimentos/nacional", done: hasInvestments, stage: null },
    { title: "Adicione cartões e dívidas", body: "Faturas, parcelamentos e saldos devedores entram nos passivos.", href: "/cartoes", done: cards.length > 0 || debtTotal.gt(0), stage: null },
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
            ? `Ativos (contas em reais + investimentos) menos passivos (cartões, incluindo parcelas futuras, e dívidas).${portfolio.totals.positionsAtCost ? ` ${portfolio.totals.positionsAtCost} investimento(s) sem cotação somado(s) pelo custo.` : ""}`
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
        <div className="grid gap-4">
          <section aria-label="Patrimônio" className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Em contas" value={brl?.total.toFixed(2) ?? "0"} href="/contas" />
            <Kpi label="Investido" value={invested.toFixed(2)} href="/investimentos/nacional" />
            <Kpi label="Faturas a pagar" value={invoicesToPay.toFixed(2)} href="/cartoes" />
            <Kpi label="Dívidas" value={debtTotal.toFixed(2)} href="/dividas" />
          </section>
          <section aria-label={`Resumo de ${formatMonthLong(month)}`} className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
            <Kpi label={`Receitas em ${formatMonthName(month)}`} value={m.income.toFixed(2)} href="/receitas-despesas" />
            <Kpi label={`Despesas em ${formatMonthName(month)}`} value={m.expense.toFixed(2)} href="/receitas-despesas" />
            <Kpi label="Resultado do mês" value={m.result.toFixed(2)} signed href="/receitas-despesas" />
          </section>
        </div>
      ) : null}

      {cAlerts.length || dAlerts.length ? (
        <section aria-labelledby="alertas" className="rounded-lg border border-border bg-surface">
          <h2 id="alertas" className="border-b border-border px-5 py-3 text-[15px] font-semibold">
            Alertas
          </h2>
          <ul className="divide-y divide-border">
            {cAlerts.map((a) => (
              <li key={`${a.cardId}-${a.month}`}>
                <Link href={`/cartoes/${a.cardId}?fatura=${a.month}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-surface-2/60">
                  {a.kind === "OVERDUE" ? <AlertTriangle className="size-4 shrink-0 text-negative" aria-hidden /> : <CalendarClock className="size-4 shrink-0 text-brass" aria-hidden />}
                  <span className="flex-1">
                    {a.kind === "OVERDUE" ? "Fatura vencida" : "Fatura vence em breve"}: {a.cardName}, vencimento {formatDate(a.due)}
                  </span>
                  <Money value={a.remaining} className="font-medium" />
                </Link>
              </li>
            ))}
            {dAlerts.map((a) => (
              <li key={a.id}>
                <Link href={`/dividas/${a.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-surface-2/60">
                  <CalendarClock className="size-4 shrink-0 text-brass" aria-hidden />
                  <span className="flex-1">
                    Parcela de {a.name} vence em {formatDate(a.due)}
                  </span>
                  {a.amount ? <Money value={a.amount} className="font-medium" /> : null}
                </Link>
              </li>
            ))}
          </ul>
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
