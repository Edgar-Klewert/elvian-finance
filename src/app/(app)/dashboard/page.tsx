import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { db } from "@/lib/db";
import {
  currentMonth,
  formatMonthLong,
  formatMonthName,
  todayIso,
} from "@/lib/dates";
import { requireSession } from "@/modules/auth";
import {
  listAccountsWithBalances,
  listInstitutions,
  totalsByCurrency,
} from "@/modules/accounts/service";
import {
  incomeExpenseSummary,
  recentTransactions,
} from "@/modules/transactions/service";
import { getFxNow, getPortfolio } from "@/modules/investments/service";
import { isTrackingOnly } from "@/modules/accounts/domain/catalog";
import { cardAlerts, listCards } from "@/modules/cards/service";
import { debtAlerts, debtsLiability } from "@/modules/debts/service";
import { checkAlerts, pendingAlerts } from "@/modules/investments/alerts";
import { DismissAlertButton } from "@/modules/investments/ui/alert-form";
import { BellRing } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { AlertTriangle, CalendarClock } from "lucide-react";
import { Decimal } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import {
  loadFormOptions,
  serializeRows,
} from "@/modules/transactions/page-data";
import { NewAccountButton } from "@/modules/accounts/ui/account-form";
import { NewTransactionButton } from "@/modules/transactions/ui/transaction-form";
import { TransactionTable } from "@/modules/transactions/ui/transaction-table";
import { Money } from "@/components/money/money";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Início" };

type View = "geral" | "nacional" | "internacional";
const VIEWS: { id: View; label: string }[] = [
  { id: "geral", label: "Geral" },
  { id: "nacional", label: "Nacional" },
  { id: "internacional", label: "Internacional" },
];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ visao?: string }>;
}) {
  const { user } = await requireSession();
  const sp = await searchParams;
  const view: View = VIEWS.some((v) => v.id === sp.visao)
    ? (sp.visao as View)
    : "geral";
  const first = (user.name ?? "").split(" ")[0];
  const month = currentMonth();
  const today = todayIso();
  const scope =
    view === "nacional"
      ? ({ currency: "BRL" } as const)
      : view === "internacional"
        ? ({ currency: "FOREIGN" } as const)
        : undefined;
  const [
    accounts,
    institutions,
    summary,
    recent,
    { accountOptions, categoryOptions },
    portfolioBR,
    portfolioINTL,
    usd,
  ] = await Promise.all([
    listAccountsWithBalances(db, user.id),
    listInstitutions(db, user.id),
    incomeExpenseSummary(db, user.id, { month, months: 1 }),
    recentTransactions(db, user.id, 6, scope),
    loadFormOptions(user.id),
    getPortfolio(db, user.id, { market: "BR" }),
    getPortfolio(db, user.id, { market: "INTL" }),
    getFxNow(db, "USD"),
  ]);
  await checkAlerts(db, user.id);
  const [debtTotal, cards, cAlerts, dAlerts, pAlerts] = await Promise.all([
    debtsLiability(db, user.id),
    listCards(db, user.id),
    cardAlerts(db, user.id),
    debtAlerts(db, user.id),
    pendingAlerts(db, user.id),
  ]);
  const invoicesToPay = cards.reduce((a, c) => a.plus(c.toPay), new Decimal(0));
  const hasInvestments =
    portfolioBR.rows.length > 0 || portfolioINTL.rows.length > 0;
  // Conta salário e FGTS são só para acompanhamento: ficam fora dos totais.
  const totals = totalsByCurrency(accounts.filter((a) => !isTrackingOnly(a.type)));
  const hasAccounts =
    accounts.length > 0 ||
    hasInvestments ||
    cards.length > 0 ||
    debtTotal.gt(0);
  const m = summary.current;

  // Nacional: contas em reais + investimentos no Brasil.
  const brlAccounts =
    totals.find((t) => t.currency === "BRL")?.total ?? new Decimal(0);
  const investedBR = portfolioBR.totals.valueBRL;
  const national = brlAccounts.plus(investedBR);

  // Internacional: contas em moeda estrangeira + investimentos no exterior, na moeda original.
  const foreignAccounts = totals.filter((t) => t.currency !== "BRL");
  const intlCurrencies = [
    ...new Set([
      ...foreignAccounts.map((t) => t.currency),
      ...portfolioINTL.byCurrency.map((c) => c.currency),
    ]),
  ];
  const intlCcy =
    intlCurrencies.length === 1
      ? intlCurrencies[0]!
      : intlCurrencies.length === 0
        ? "USD"
        : null;
  const intlAccountsNative = intlCcy
    ? (foreignAccounts.find((t) => t.currency === intlCcy)?.total ??
      new Decimal(0))
    : null;
  const intlInvestNative = intlCcy
    ? (portfolioINTL.byCurrency.find((c) => c.currency === intlCcy) ?? null)
    : null;
  const intlNative = intlCcy
    ? intlAccountsNative!.plus(intlInvestNative?.value ?? 0)
    : null;
  const fxFor = (c: string) =>
    c === "USD" ? (usd?.rate ?? null) : (portfolioINTL.fx[c]?.rate ?? null);
  const missingFx = foreignAccounts
    .filter((t) => !t.total.isZero() && !fxFor(t.currency))
    .map((t) => t.currency);
  const intlBRL = foreignAccounts
    .reduce(
      (a, t) =>
        a.plus(fxFor(t.currency) ? t.total.times(fxFor(t.currency)!) : 0),
      new Decimal(0),
    )
    .plus(portfolioINTL.totals.valueBRL);
  const total = national.plus(intlBRL);

  const steps = [
    {
      title: "Cadastre suas contas",
      body: "Bancos e saldos iniciais. É a base do patrimônio.",
      href: "/contas",
      done: hasAccounts,
      stage: null,
    },
    {
      title: "Registre movimentações",
      body: "Lance entradas e saídas ou importe um extrato em CSV.",
      href: "/movimentacoes",
      done: recent.length > 0,
      stage: null,
    },
    {
      title: "Registre seus investimentos",
      body: "Corretoras, ativos e operações no Brasil e no exterior.",
      href: "/investimentos/nacional",
      done: hasInvestments,
      stage: null,
    },
    {
      title: "Adicione cartões e dívidas",
      body: "Faturas, parcelamentos e saldos devedores entram nos passivos.",
      href: "/cartoes",
      done: cards.length > 0 || debtTotal.gt(0),
      stage: null,
    },
  ];
  const allDone = steps.every((st) => st.done);
  const big =
    "font-[family-name:var(--font-figure)] text-[clamp(44px,7vw,76px)] leading-none font-medium tracking-tight";

  return (
    <div className="grid gap-10">
      <section aria-labelledby="total" className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <p className="text-muted">
            {first ? `Olá, ${first}.` : "Olá."}{" "}
            {view === "geral"
              ? "Você tem hoje"
              : view === "nacional"
                ? "No Brasil você tem"
                : "No exterior você tem"}
          </p>
          {hasAccounts ? (
            <nav
              aria-label="Visão"
              className="flex gap-1 rounded-lg border border-border bg-surface p-1"
            >
              {VIEWS.map((v) => (
                <Link
                  key={v.id}
                  href={
                    v.id === "geral" ? "/dashboard" : `/dashboard?visao=${v.id}`
                  }
                  aria-current={view === v.id ? "page" : undefined}
                  className={cn(
                    "h-8 rounded-md px-3 text-sm leading-8 text-muted hover:bg-surface-2",
                    view === v.id && "bg-surface-2 font-medium text-foreground",
                  )}
                >
                  {v.label}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>

        {!hasAccounts ? (
          <>
            <h1 id="total" className={cn(big, "text-muted/60")} data-sensitive>
              R$ —
            </h1>
            <p className="max-w-[65ch] text-muted">
              Ainda não há dados. O valor aparece assim que houver contas
              cadastradas — nada é estimado.
            </p>
            <div className="mt-1">
              <NewAccountButton
                institutions={institutions.map((i) => ({
                  id: i.id,
                  name: i.name,
                }))}
                today={today}
                label="Cadastrar primeira conta"
              />
            </div>
          </>
        ) : view === "geral" ? (
          <>
            <h1 id="total">
              <Money value={total} className={big} />
            </h1>
            <p className="max-w-[70ch] text-muted">
              Saldo das contas mais investimentos, no Brasil e no exterior
              {intlBRL.isZero()
                ? ""
                : " (exterior convertido pelo câmbio de hoje)"}
              . Faturas e dívidas aparecem separadas, abaixo.
            </p>
          </>
        ) : view === "nacional" ? (
          <>
            <h1 id="total">
              <Money value={national} className={big} />
            </h1>
            <p className="max-w-[70ch] text-muted">
              Contas em reais e investimentos no Brasil.
            </p>
          </>
        ) : (
          <>
            <h1 id="total">
              {intlNative && intlCcy ? (
                <Money value={intlNative} currency={intlCcy} className={big} />
              ) : (
                <Money value={intlBRL} className={big} />
              )}
            </h1>
            <p className="max-w-[70ch] text-muted">
              Contas e investimentos no exterior
              {intlNative && !intlBRL.isZero() ? (
                <>
                  , ≈ <Money value={intlBRL} /> no câmbio de hoje
                </>
              ) : null}
              .
              {usd
                ? ` Dólar: R$ ${usd.rate.toFixed(4).replace(".", ",")} (${usd.source}, ${formatDate(usd.date)}).`
                : ""}
            </p>
          </>
        )}
        {missingFx.length ? (
          <p className="text-sm text-[#c98436]">
            Sem câmbio de hoje para {missingFx.join(", ")}: essas contas não
            entram no total em reais.
          </p>
        ) : null}
        {(
          view === "geral"
            ? portfolioBR.totals.positionsAtCost +
              portfolioINTL.totals.positionsAtCost
            : view === "nacional"
              ? portfolioBR.totals.positionsAtCost
              : portfolioINTL.totals.positionsAtCost
        ) ? (
          <p className="text-sm text-muted">
            Investimentos sem cotação estão somados pelo custo.
          </p>
        ) : null}
      </section>

      {hasAccounts ? (
        <div className="grid gap-4">
          {view === "geral" ? (
            <section
              aria-label="Resumo"
              className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4"
            >
              <Kpi
                label="Nacional"
                value={national.toFixed(2)}
                href="/dashboard?visao=nacional"
              />
              <Kpi
                label="Internacional"
                value={(intlNative ?? intlBRL).toFixed(2)}
                currency={intlNative && intlCcy ? intlCcy : "BRL"}
                sub={
                  intlNative && !intlBRL.isZero() ? (
                    <>
                      ≈ <Money value={intlBRL} />
                    </>
                  ) : null
                }
                href="/dashboard?visao=internacional"
              />
              <Kpi
                label="Faturas a pagar"
                value={invoicesToPay.toFixed(2)}
                href="/cartoes"
              />
              <Kpi
                label="Dívidas"
                value={debtTotal.toFixed(2)}
                href="/dividas"
              />
            </section>
          ) : view === "nacional" ? (
            <section
              aria-label="Nacional"
              className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4"
            >
              <Kpi
                label="Em contas"
                value={brlAccounts.toFixed(2)}
                href="/contas"
              />
              <Kpi
                label="Investido"
                value={investedBR.toFixed(2)}
                href="/investimentos/nacional"
              />
              <Kpi
                label="Faturas a pagar"
                value={invoicesToPay.toFixed(2)}
                href="/cartoes"
              />
              <Kpi
                label="Dívidas"
                value={debtTotal.toFixed(2)}
                href="/dividas"
              />
            </section>
          ) : (
            <section
              aria-label="Internacional"
              className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4"
            >
              <Kpi
                label="Em contas"
                value={(intlAccountsNative ?? new Decimal(0)).toFixed(2)}
                currency={intlCcy ?? "USD"}
                href="/contas"
              />
              <Kpi
                label="Investido (valor atual)"
                value={(intlInvestNative?.value ?? new Decimal(0)).toFixed(2)}
                currency={intlCcy ?? "USD"}
                href="/investimentos/internacional"
              />
              <Kpi
                label="Rendimento"
                value={(intlInvestNative?.unrealized ?? new Decimal(0)).toFixed(
                  2,
                )}
                currency={intlCcy ?? "USD"}
                signed
                href="/investimentos/internacional"
              />
              <Kpi
                label="Proventos recebidos"
                value={(intlInvestNative?.income ?? new Decimal(0)).toFixed(2)}
                currency={intlCcy ?? "USD"}
                href="/investimentos/proventos"
              />
            </section>
          )}
          {view !== "internacional" ? (
            <section
              aria-label={`Resumo de ${formatMonthLong(month)}`}
              className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3"
            >
              <Kpi
                label={`Receitas em ${formatMonthName(month)}`}
                value={m.income.toFixed(2)}
                href="/receitas-despesas"
              />
              <Kpi
                label={`Despesas em ${formatMonthName(month)}`}
                value={m.expense.toFixed(2)}
                href="/receitas-despesas"
              />
              <Kpi
                label="Resultado do mês"
                value={m.result.toFixed(2)}
                signed
                href="/receitas-despesas"
              />
            </section>
          ) : null}
        </div>
      ) : null}

      {(view !== "internacional" && (cAlerts.length || dAlerts.length)) || pAlerts.length ? (
        <section
          aria-labelledby="alertas"
          className="rounded-lg border border-border bg-surface"
        >
          <h2
            id="alertas"
            className="border-b border-border px-5 py-3 text-[15px] font-semibold"
          >
            Alertas
          </h2>
          <ul className="divide-y divide-border">
            {pAlerts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-5 py-2 text-sm">
                <BellRing className="size-4 shrink-0 text-brass" aria-hidden />
                <Link href="/investimentos/alertas" className="flex-1 hover:underline">
                  {a.asset.ticker ?? a.asset.name} {a.direction === "BELOW" ? "caiu até" : "subiu até"} {formatMoney(a.triggeredPrice!, a.asset.currency)} (alvo {formatMoney(a.price, a.asset.currency)})
                </Link>
                <DismissAlertButton id={a.id} />
              </li>
            ))}
            {view === "internacional" ? null : cAlerts.map((a) => (
              <li key={`${a.cardId}-${a.month}`}>
                <Link
                  href={`/cartoes/${a.cardId}?fatura=${a.month}`}
                  className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-surface-2/60"
                >
                  {a.kind === "OVERDUE" ? (
                    <AlertTriangle
                      className="size-4 shrink-0 text-negative"
                      aria-hidden
                    />
                  ) : (
                    <CalendarClock
                      className="size-4 shrink-0 text-brass"
                      aria-hidden
                    />
                  )}
                  <span className="flex-1">
                    {a.kind === "OVERDUE"
                      ? "Fatura vencida"
                      : "Fatura vence em breve"}
                    : {a.cardName}, vencimento {formatDate(a.due)}
                  </span>
                  <Money value={a.remaining} className="font-medium" />
                </Link>
              </li>
            ))}
            {view === "internacional" ? null : dAlerts.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/dividas/${a.id}`}
                  className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-surface-2/60"
                >
                  <CalendarClock
                    className="size-4 shrink-0 text-brass"
                    aria-hidden
                  />
                  <span className="flex-1">
                    Parcela de {a.name} vence em {formatDate(a.due)}
                  </span>
                  {a.amount ? (
                    <Money value={a.amount} className="font-medium" />
                  ) : null}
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
                <Link
                  href="/movimentacoes"
                  className="self-center text-sm text-muted underline-offset-4 hover:underline"
                >
                  Ver todas
                </Link>
              ) : null}
              <NewTransactionButton
                accounts={accountOptions}
                categories={categoryOptions}
                today={today}
                variant="outline"
              />
            </div>
          </div>
          {recent.length ? (
            <TransactionTable
              rows={serializeRows(recent)}
              categories={categoryOptions}
            />
          ) : (
            <p className="rounded-lg border border-dashed border-border px-5 py-6 text-muted">
              Nenhuma movimentação ainda. Registre a primeira ou importe um
              extrato em Configurações → Importação.
            </p>
          )}
        </section>
      ) : null}

      {allDone ? null : (
        <section
          aria-labelledby="passos"
          className="rounded-lg border border-border bg-surface"
        >
          <h2
            id="passos"
            className="border-b border-border px-5 py-4 text-[15px] font-semibold"
          >
            Primeiros passos
          </h2>
          <ol className="divide-y divide-border">
            {steps.map((s, i) => (
              <li
                key={s.href}
                className="flex flex-wrap items-center gap-4 px-5 py-4"
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full border font-[family-name:var(--font-figure)]",
                    s.done
                      ? "border-positive/60 bg-positive/10 text-positive"
                      : "border-brass/50 text-brass",
                  )}
                >
                  {s.done ? (
                    <Check className="size-4" aria-label="Concluído" />
                  ) : (
                    i + 1
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <Link
                    href={s.href}
                    className={cn(
                      "font-medium underline-offset-4 hover:underline",
                      s.done && "text-muted line-through decoration-muted/50",
                    )}
                  >
                    {s.title}
                  </Link>
                  <p className="text-sm text-muted">{s.body}</p>
                </div>
                {s.stage ? (
                  <span className="basis-full pl-12 text-sm text-muted sm:basis-auto sm:pl-0">
                    Disponível na {s.stage}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  href,
  signed,
  currency = "BRL",
  sub,
}: {
  label: string;
  value: string;
  href: string;
  signed?: boolean;
  currency?: string;
  sub?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="bg-surface p-5 transition-colors hover:bg-surface-2/60"
    >
      <p className="text-sm text-muted">{label}</p>
      <Money
        value={value}
        currency={currency}
        signed={signed}
        tone={signed ? "auto" : "none"}
        className="mt-1 block text-2xl font-medium tracking-tight"
      />
      {sub ? <span className="block text-sm text-muted">{sub}</span> : null}
    </Link>
  );
}
