import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getCurrentSession } from "@/modules/auth";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { RateLimitError } from "@/lib/errors";
import { addMonths, currentMonth } from "@/lib/dates";
import { categoryByMonth, incomeExpenseSummary } from "@/modules/transactions/service";
import { resolvePeriod } from "@/modules/reports/domain/period";
import { csvField } from "@/modules/transactions/domain/csv";
import type { Decimal } from "@/lib/money";

export const dynamic = "force-dynamic";

const n = (v: Decimal | undefined) => (v ? v.toFixed(2).replace(".", ",") : "0,00");

/** Relatório do período em CSV (pt-BR): resumo mensal e despesas por categoria × mês. */
export async function GET(req: NextRequest) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    await consumeRateLimit(db, `export:${session.user.id}`, RATE_LIMITS.import);
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    throw e;
  }
  const period = resolvePeriod(req.nextUrl.searchParams.get("periodo") ?? undefined, currentMonth());
  const last = addMonths(period.firstMonth, period.months - 1);
  const [summary, exp] = await Promise.all([
    incomeExpenseSummary(db, session.user.id, { month: last, months: period.months }),
    categoryByMonth(db, session.user.id, { firstMonth: period.firstMonth, months: period.months, kind: "EXPENSE" }),
  ]);

  const lines: string[] = [];
  const row = (cells: string[]) => lines.push(cells.map(csvField).join(";"));
  row([`Relatório: ${period.label}`]);
  row([]);
  row(["Mês", "Receitas", "Despesas", "Resultado"]);
  for (const s of summary.series) row([s.month, n(s.income), n(s.expense), n(s.result)]);
  row([]);
  row(["Despesas por categoria", ...exp.months, "Total"]);
  for (const c of exp.categories) row([c.name, ...exp.months.map((m) => n(c.byMonth[m])), n(c.total)]);

  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="relatorio-${period.id}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
