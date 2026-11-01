/**
 * Datas de calendário (sem hora) são trafegadas como "AAAA-MM-DD" e gravadas em
 * colunas DATE. Nunca dependem do fuso do servidor.
 */
export const APP_TIMEZONE = process.env.APP_TIMEZONE ?? "America/Sao_Paulo";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(v: string): boolean {
  const m = ISO_DATE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}

/** "AAAA-MM-DD" → Date à meia-noite UTC (formato que o Prisma usa para @db.Date). */
export function dateOnly(v: string): Date {
  if (!isIsoDate(v)) throw new Error(`Data inválida: ${v}`);
  return new Date(`${v}T00:00:00.000Z`);
}

/** Date (meia-noite UTC) → "AAAA-MM-DD". */
export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Hoje no fuso da aplicação, como "AAAA-MM-DD". */
export function todayIso(now = new Date(), timeZone = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "AAAA-MM" do mês atual no fuso da aplicação. */
export function currentMonth(now = new Date()): string {
  return todayIso(now).slice(0, 7);
}

/** Primeiro e último dia de um mês "AAAA-MM". */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** Soma meses a "AAAA-MM". */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function isMonth(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

const fmtDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const fmtMonth = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "short", year: "2-digit" });
const fmtMonthLong = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" });

export const formatDate = (iso: string) => fmtDate.format(new Date(`${iso}T00:00:00Z`));
export const formatMonthShort = (month: string) => fmtMonth.format(new Date(`${month}-01T00:00:00Z`)).replace(".", "");
const capitalizeFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Novembro de 2026" (só a primeira letra maiúscula, como no português). */
export const formatMonthLong = (month: string) => capitalizeFirst(fmtMonthLong.format(new Date(`${month}-01T00:00:00Z`)));
/** "novembro" */
export const formatMonthName = (month: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long" }).format(new Date(`${month}-01T00:00:00Z`));

/**
 * Converte datas comuns em extratos: "31/12/2026", "31/12/26", "2026-12-31", "31-12-2026".
 * Retorna "AAAA-MM-DD" ou null.
 */
export function parseFlexibleDate(raw: string): string | null {
  const v = raw.trim();
  if (isIsoDate(v)) return v;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v);
  if (!m) return null;
  let year = +m[3]!;
  if (m[3]!.length === 2) year += year >= 70 ? 1900 : 2000;
  const iso = `${year}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}
