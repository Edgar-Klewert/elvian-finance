import { createHash } from "node:crypto";
import { parseFlexibleDate } from "@/lib/dates";
import { Decimal, parseMoneyInput } from "@/lib/money";

/** Parser CSV (RFC 4180): aspas, aspas escapadas, quebras de linha dentro de aspas. */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const delim = delimiter ?? detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

/** Extratos brasileiros costumam usar ";" (porque "," é decimal). */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [";", ",", "\t"].map((d) => [d, firstLine.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![1] > 0 ? counts[0]![0] : ";";
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const HEADER_ALIASES = {
  date: ["data", "date", "datalancamento", "datamovimento", "dataoperacao", "dt"],
  description: ["descricao", "description", "historico", "lancamento", "memo", "titulo", "estabelecimento", "detalhes"],
  amount: ["valor", "amount", "valorrs", "valorr", "quantia", "montante"],
  category: ["categoria", "category"],
} as const;

export type ColumnMap = { date: number; description: number; amount: number; category: number | null };

export function detectColumns(header: string[]): ColumnMap | null {
  const h = header.map(norm);
  const find = (aliases: readonly string[]) => h.findIndex((x) => aliases.includes(x));
  const date = find(HEADER_ALIASES.date);
  const description = find(HEADER_ALIASES.description);
  const amount = find(HEADER_ALIASES.amount);
  const category = find(HEADER_ALIASES.category);
  if (date < 0 || description < 0 || amount < 0) return null;
  return { date, description, amount, category: category < 0 ? null : category };
}

export interface ParsedRow {
  line: number; // linha no arquivo (1 = cabeçalho)
  date: string | null;
  description: string;
  amount: Decimal | null; // com sinal: negativo = saída
  categoryName: string | null;
  errors: string[];
}

export const MAX_IMPORT_ROWS = 5000;

/**
 * Lê o CSV e devolve as linhas interpretadas, com erros por linha.
 * Valores negativos viram saídas, positivos viram entradas.
 */
export function parseStatement(text: string): { rows: ParsedRow[]; error?: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], error: "O arquivo não tem linhas de dados." };
  const cols = detectColumns(table[0]!);
  if (!cols) {
    return { rows: [], error: "Não encontrei as colunas obrigatórias. O cabeçalho precisa ter: data, descrição e valor." };
  }
  if (table.length - 1 > MAX_IMPORT_ROWS) return { rows: [], error: `Limite de ${MAX_IMPORT_ROWS} linhas por arquivo.` };

  const rows = table.slice(1).map((cells, i): ParsedRow => {
    const errors: string[] = [];
    const rawDate = cells[cols.date]?.trim() ?? "";
    const date = parseFlexibleDate(rawDate);
    if (!date) errors.push(`Data inválida: "${rawDate.slice(0, 20)}"`);
    const description = (cells[cols.description] ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
    if (!description) errors.push("Descrição vazia");
    const rawAmount = cells[cols.amount]?.trim() ?? "";
    const amount = parseMoneyInput(rawAmount);
    if (!amount) errors.push(`Valor inválido: "${rawAmount.slice(0, 20)}"`);
    else if (amount.isZero()) errors.push("Valor zero");
    const categoryName = cols.category !== null ? cells[cols.category]?.trim() || null : null;
    return { line: i + 2, date, description, amount, categoryName, errors };
  });
  return { rows };
}

/**
 * Hash para detectar duplicatas: conta + data + valor + descrição normalizada + ocorrência.
 * A ocorrência permite importar duas compras legítimas idênticas no mesmo dia.
 */
export function dedupeHash(accountId: string, date: string, amount: Decimal, description: string, occurrence: number): string {
  const key = [accountId, date, amount.toFixed(2), norm(description), occurrence].join("|");
  return createHash("sha256").update(key).digest("hex");
}

/** Atribui a ocorrência (1, 2, 3…) de linhas idênticas dentro do mesmo conjunto. */
export function withOccurrences<T extends { date: string; amount: Decimal; description: string }>(rows: T[]): (T & { occurrence: number })[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const k = `${r.date}|${r.amount.toFixed(2)}|${norm(r.description)}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return { ...r, occurrence: n };
  });
}

/** Escapa um campo para exportação CSV, neutralizando fórmulas (CSV injection). */
export function csvField(v: string): string {
  let s = v;
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
