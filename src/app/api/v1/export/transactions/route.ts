import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getCurrentSession } from "@/modules/auth";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { RateLimitError } from "@/lib/errors";
import { listTransactions, PAGE_SIZE } from "@/modules/transactions/service";
import { transactionFiltersSchema } from "@/modules/transactions/schemas";
import { csvField } from "@/modules/transactions/domain/csv";
import { KIND_LABEL } from "@/modules/transactions/domain/rules";

export const dynamic = "force-dynamic";

/** Exporta os lançamentos filtrados em CSV (pt-BR: ";" e vírgula decimal, UTF-8 com BOM para o Excel). */
export async function GET(req: NextRequest) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    await consumeRateLimit(db, `export:${session.user.id}`, RATE_LIMITS.import);
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    throw e;
  }

  const filters = transactionFiltersSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  const lines = ["Data;Descrição;Valor;Moeda;Tipo;Categoria;Subcategoria;Instituição;Conta;Observações"];
  const MAX_PAGES = Math.ceil(50_000 / PAGE_SIZE);
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { items, pages } = await listTransactions(db, session.user.id, { ...filters, page });
    for (const r of items) {
      const parent = r.category?.parentName ?? r.category?.name ?? "";
      const sub = r.category?.parentName ? r.category.name : "";
      lines.push(
        [
          r.date.split("-").reverse().join("/"),
          r.description,
          r.amount.toFixed(2).replace(".", ","),
          r.account.currency,
          KIND_LABEL[r.kind],
          parent,
          sub,
          r.account.institution.name,
          r.account.name,
          r.notes ?? "",
        ]
          .map((v) => csvField(String(v)))
          .join(";"),
      );
    }
    if (page >= pages) break;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="movimentacoes-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
