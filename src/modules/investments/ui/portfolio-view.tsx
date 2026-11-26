import Link from "next/link";
import { TrendingUp } from "lucide-react";
import { db } from "@/lib/db";
import { todayIso } from "@/lib/dates";

const daysOld = (iso: string) =>
  Math.round(
    (new Date(`${todayIso()}T00:00:00Z`).getTime() -
      new Date(`${iso}T00:00:00Z`).getTime()) /
      86_400_000,
  );
import { Decimal, formatPercent } from "@/lib/money";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Money } from "@/components/money/money";
import { getPortfolio, type PortfolioRow } from "../service";
import {
  ASSET_CATEGORIES,
  GROUP_LABEL,
  isValuedByTotal,
  type AssetGroup,
} from "../domain/catalog";
import { loadOperationFormData } from "../page-data";
import { NewOperationButton } from "./operation-form";
import { AutoRefreshQuotes, RefreshQuotesButton } from "./position-actions";
import { NoQuote } from "./quote-badge";

/** Carteira de um mercado (Brasil ou exterior). Todos os números vêm do histórico de operações. */
export async function PortfolioView({
  userId,
  market,
  group,
}: {
  userId: string;
  market: "BR" | "INTL";
  group?: string;
}) {
  const [portfolio, form] = await Promise.all([
    getPortfolio(db, userId, { market }),
    loadOperationFormData(userId, market),
  ]);
  const { rows, totals, fx, closedRows, byCurrency } = portfolio;
  // No exterior, a carteira é mostrada na moeda dos ativos (ex.: dólar); reais ficam como referência.
  const native =
    market === "INTL" && byCurrency.length === 1 ? byCurrency[0]! : null;
  const groups =
    market === "BR" ? (["VARIABLE", "FIXED", "OTHER"] as AssetGroup[]) : [];
  const activeGroup = groups.includes(group as AssetGroup)
    ? (group as AssetGroup)
    : null;
  const visible = activeGroup
    ? rows.filter(
        (r) => ASSET_CATEGORIES[r.asset.category].group === activeGroup,
      )
    : rows;
  const title =
    market === "BR"
      ? "Investimentos nacionais"
      : "Investimentos internacionais";

  // Alocação por categoria (em reais)
  const alloc = new Map<string, Decimal>();
  for (const r of rows)
    alloc.set(
      r.asset.category,
      (alloc.get(r.asset.category) ?? new Decimal(0)).plus(
        native ? (r.valuation.marketValue ?? r.state.cost) : r.valueBRL,
      ),
    );
  const allocTotal = native ? native.value : totals.valueBRL;
  const allocList = [...alloc.entries()].sort((a, b) => b[1].comparedTo(a[1]));

  const actions = (
    <div className="flex flex-wrap gap-2">
      {rows.length ? (
        <>
          <AutoRefreshQuotes market={market} />
          <RefreshQuotesButton market={market} />
        </>
      ) : null}
      <NewOperationButton market={market} {...form} today={todayIso()} />
    </div>
  );

  if (!rows.length && !closedRows.length) {
    return (
      <>
        <PageHeader
          title={title}
          description={
            market === "BR"
              ? "Renda variável, renda fixa e outras modalidades no Brasil."
              : "Ativos no exterior, na moeda original e convertidos para reais."
          }
        />
        <EmptyState icon={TrendingUp} title="Nenhum investimento registrado">
          <p>
            Registre a primeira compra: escolha ou cadastre o ativo e a
            corretora onde ele está custodiado. Preço médio, posição e
            rentabilidade são calculados a partir das operações.
            {market === "INTL"
              ? " Cada operação guarda o câmbio do dia (PTAX), para separar a variação do ativo do efeito cambial."
              : ""}
          </p>
          <div className="mt-4">
            <NewOperationButton
              market={market}
              {...form}
              today={todayIso()}
              label="Registrar primeira operação"
            />
          </div>
        </EmptyState>
      </>
    );
  }

  const fxList = Object.entries(fx);

  return (
    <>
      <PageHeader title={title} actions={actions} />

      <section
        aria-label="Resumo"
        className="mb-8 grid gap-6 lg:grid-cols-[1.2fr_1fr]"
      >
        <div className="grid content-start gap-1">
          <p className="text-sm text-muted">Valor da carteira</p>
          {native ? (
            <>
              <Money
                value={native.value}
                currency={native.currency}
                className="font-[family-name:var(--font-figure)] text-5xl font-medium tracking-tight"
              />
              <p className="text-sm text-muted">
                ≈ <Money value={totals.valueBRL} /> no câmbio de hoje
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-4">
                <Stat label="Aplicado">
                  {<Money value={native.cost} currency={native.currency} />}
                </Stat>
                <Stat label="Rendimento">
                  {
                    <Money
                      value={native.unrealized}
                      currency={native.currency}
                      signed
                      tone="auto"
                    />
                  }
                </Stat>
                <Stat label="Realizado (vendas)">
                  {
                    <Money
                      value={native.realized}
                      currency={native.currency}
                      signed
                      tone="auto"
                    />
                  }
                </Stat>
                <Stat label="Proventos recebidos">
                  {<Money value={native.income} currency={native.currency} />}
                </Stat>
              </dl>
              <p className="mt-4 text-xs text-muted">
                Em reais, separando o que veio do ativo e o que veio do dólar
              </p>
            </>
          ) : (
            <Money
              value={totals.valueBRL}
              className="font-[family-name:var(--font-figure)] text-5xl font-medium tracking-tight"
            />
          )}
          <dl
            className={cn(
              "grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-4",
              native ? "mt-1" : "mt-4",
            )}
          >
            {native ? null : (
              <>
                <Stat label="Custo">{<Money value={totals.costBRL} />}</Stat>
                <Stat label="Não realizado">
                  {<Money value={totals.unrealizedBRL} signed tone="auto" />}
                </Stat>
                <Stat label="Realizado (vendas)">
                  {<Money value={totals.realizedBRL} signed tone="auto" />}
                </Stat>
                <Stat label="Proventos recebidos">
                  {<Money value={totals.incomeBRL} />}
                </Stat>
              </>
            )}
            {market === "INTL" ? (
              <>
                <Stat label="Variação dos ativos">
                  {<Money value={totals.priceEffectBRL} signed tone="auto" />}
                </Stat>
                <Stat label="Efeito cambial">
                  {<Money value={totals.fxEffectBRL} signed tone="auto" />}
                </Stat>
              </>
            ) : null}
          </dl>
          {totals.positionsAtCost ? (
            <p className="mt-3 text-sm text-[#c98436]">
              {totals.positionsAtCost} posição(ões) sem cotação estão somadas
              pelo custo, não pelo valor de mercado. Atualize as cotações ou
              informe o preço manualmente.
            </p>
          ) : null}
          {fxList.length ? (
            <p className="mt-1 text-sm text-muted">
              Câmbio usado:{" "}
              {fxList.map(([c, info], i) => (
                <span key={c}>
                  {i ? " · " : ""}
                  {info
                    ? `${c} R$ ${info.rate.toFixed(4).replace(".", ",")} (${info.source}, ${info.date.split("-").reverse().join("/")})`
                    : `${c} indisponível — valores em reais pelo câmbio histórico`}
                  {info && daysOld(info.date) > 4 ? (
                    <span className="text-[#c98436]">
                      {" "}
                      — desatualizado: não foi possível obter a PTAX recente
                    </span>
                  ) : null}
                </span>
              ))}
            </p>
          ) : null}
        </div>
        <div className="rounded-lg border border-border bg-surface p-5">
          <h2 className="mb-3 text-sm font-semibold">Alocação por categoria</h2>
          <ul className="grid gap-2.5">
            {allocList.map(([cat, v]) => {
              const pct = allocTotal.gt(0) ? v.div(allocTotal) : null;
              return (
                <li key={cat} className="grid gap-1">
                  <span className="flex justify-between text-sm">
                    <span>
                      {
                        ASSET_CATEGORIES[cat as keyof typeof ASSET_CATEGORIES]
                          .label
                      }
                    </span>
                    <span className="text-muted tabular">
                      {pct ? formatPercent(pct, 1) : "—"}
                    </span>
                  </span>
                  <span
                    className="h-1.5 overflow-hidden rounded-full bg-surface-2"
                    aria-hidden
                  >
                    <span
                      className="block h-full rounded-full bg-brass"
                      style={{
                        width: pct ? `${pct.times(100).toFixed(1)}%` : 0,
                      }}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {groups.length ? (
        <nav aria-label="Classe" className="mb-4 flex flex-wrap gap-1">
          <GroupLink
            href="?"
            active={!activeGroup}
            label={`Todos (${rows.length})`}
          />
          {groups.map((g) => {
            const n = rows.filter(
              (r) => ASSET_CATEGORIES[r.asset.category].group === g,
            ).length;
            return n ? (
              <GroupLink
                key={g}
                href={`?classe=${g}`}
                active={activeGroup === g}
                label={`${GROUP_LABEL[g]} (${n})`}
              />
            ) : null;
          })}
        </nav>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="border-b border-border bg-surface-2/60 text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Ativo</th>
              <th className="px-3 py-2.5 text-right font-medium">Quantidade</th>
              <th className="px-3 py-2.5 text-right font-medium">
                Preço médio
              </th>
              <th className="px-3 py-2.5 text-right font-medium">Cotação</th>
              <th className="px-3 py-2.5 text-right font-medium">
                {native ? `Valor (${native.currency})` : "Valor (R$)"}
              </th>
              <th className="px-3 py-2.5 text-right font-medium">Resultado</th>
              <th className="px-3 py-2.5 text-right font-medium">% carteira</th>
              <th className="px-3 py-2.5 text-right font-medium">Proventos</th>
              <th
                className="px-4 py-2.5 text-right font-medium"
                title="Proventos líquidos dos últimos 12 meses ÷ custo"
              >
                YoC
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <Row key={r.positionId} r={r} native={!!native} />
            ))}
          </tbody>
        </table>
      </div>

      {closedRows.length ? (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm text-muted">
            Posições encerradas ({closedRows.length})
          </summary>
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-surface">
            {closedRows.map((r) => (
              <li key={r.positionId}>
                <Link
                  href={`/investimentos/ativo/${r.positionId}`}
                  className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-surface-2/60"
                >
                  <span>
                    {r.asset.ticker ?? r.asset.name} · {r.broker.name}
                  </span>
                  <span className="text-muted">
                    Realizado{" "}
                    {native ? (
                      <Money
                        value={r.state.realized}
                        currency={r.asset.currency}
                        signed
                        tone="auto"
                      />
                    ) : (
                      <Money value={r.state.realizedBRL} signed tone="auto" />
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function Row({ r, native }: { r: PortfolioRow; native: boolean }) {
  const ccy = r.asset.currency;
  const pnl = r.valuation.unrealized;
  // Renda fixa por valor (CDB, RDB, Caixinha…): quantidade e preço por unidade não dizem nada; mostra aplicações e valor.
  const byValue = isValuedByTotal(r.asset.category, r.asset.trackByValue);
  return (
    <tr className="border-b border-border last:border-0 hover:bg-surface-2/40">
      <td className="px-4 py-3">
        <Link
          href={`/investimentos/ativo/${r.positionId}`}
          className="group block"
        >
          <span className="font-medium group-hover:underline">
            {r.asset.ticker ?? r.asset.name}
          </span>
          <span className="block max-w-64 truncate text-xs text-muted">
            {r.asset.ticker ? `${r.asset.name} · ` : ""}
            {ASSET_CATEGORIES[r.asset.category].label} · {r.broker.name}
          </span>
        </Link>
      </td>
      <td className="px-3 py-3 text-right tabular" data-sensitive>
        {byValue
          ? "—"
          : r.state.quantity.toDecimalPlaces(8).toString().replace(".", ",")}
      </td>
      <td className="px-3 py-3 text-right">
        {byValue ? (
          <>
            <Money value={r.state.cost} currency={ccy} />
            <span className="block text-xs text-muted">aplicado</span>
          </>
        ) : r.state.avgPrice ? (
          <Money value={r.state.avgPrice} currency={ccy} />
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-3 text-right">
        {r.quote && byValue ? (
          <span className="text-muted">—</span>
        ) : r.quote ? (
          // Fonte e horário ficam no tooltip, para a tabela ficar limpa.
          <span
            title={`${r.quote.source} · ${r.quote.asOf.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`}
          >
            <Money value={r.quote.price} currency={ccy} />
            {r.quote.dailyChangePct ? (
              <span
                className={cn(
                  "ml-1 text-xs tabular",
                  r.quote.dailyChangePct.isNegative()
                    ? "text-negative"
                    : "text-positive",
                )}
              >
                {r.quote.dailyChangePct.isNegative() ? "" : "+"}
                {r.quote.dailyChangePct.toFixed(2).replace(".", ",")}%
              </span>
            ) : null}
          </span>
        ) : (
          <NoQuote />
        )}
      </td>
      <td className="px-3 py-3 text-right">
        {native ? (
          <>
            <Money
              value={r.valuation.marketValue ?? r.state.cost}
              currency={ccy}
            />
            <span className="block text-xs text-muted">
              ≈ <Money value={r.valueBRL} />
            </span>
          </>
        ) : (
          <Money value={r.valueBRL} />
        )}
        {r.valuedAtCost ? (
          <span className="block text-xs text-[#c98436]">pelo custo</span>
        ) : null}
      </td>
      <td className="px-3 py-3 text-right">
        {pnl ? (
          <>
            {native || r.asset.currency === "BRL" ? (
              <Money value={pnl} currency={ccy} signed tone="auto" />
            ) : (
              <Money
                value={r.valuation.unrealizedBRL ?? pnl}
                signed
                tone="auto"
              />
            )}
            {r.valuation.unrealizedPct ? (
              <span
                className={cn(
                  "block text-xs tabular",
                  r.valuation.unrealizedPct.isNegative()
                    ? "text-negative"
                    : "text-positive",
                )}
              >
                {formatPercent(r.valuation.unrealizedPct)}
              </span>
            ) : null}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-3 text-right tabular">
        {r.weight ? formatPercent(r.weight, 1) : "—"}
      </td>
      <td className="px-3 py-3 text-right">
        {r.state.incomeNet.gt(0) ? (
          <Money value={r.state.incomeNet} currency={ccy} />
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="px-4 py-3 text-right tabular">
        {r.yoc && r.yoc.gt(0) ? (
          formatPercent(r.yoc)
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
    </tr>
  );
}

function Stat({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function GroupLink({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "h-8 rounded-md px-3 text-sm leading-8 text-muted hover:bg-surface-2",
        active && "bg-surface-2 font-medium text-foreground",
      )}
    >
      {label}
    </Link>
  );
}
