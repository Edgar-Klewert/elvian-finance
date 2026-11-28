/**
 * Sugestões de bancos (onde ficam as contas). Corretoras são outro cadastro, em Investimentos,
 * mesmo quando pertencem ao mesmo grupo (ex.: Nubank é banco; Nu Invest é corretora).
 * Não limitam a lista: qualquer nome pode ser criado.
 */
export const BANK_SUGGESTIONS: { name: string; color: string }[] = [
  { name: "Nubank", color: "#820ad1" },
  { name: "Itaú", color: "#ec7000" },
  { name: "Banco do Brasil", color: "#f6d200" },
  { name: "Inter", color: "#ff7a00" },
  { name: "C6 Bank", color: "#3a3a3a" },
  { name: "Bradesco", color: "#cc092f" },
  { name: "Santander", color: "#ec0000" },
  { name: "Caixa", color: "#005ca9" },
  { name: "BTG Pactual", color: "#0d2e5c" },
  { name: "Mercado Pago", color: "#00b1ea" },
  { name: "PicPay", color: "#21c25e" },
  { name: "Sicoob", color: "#003641" },
  { name: "Sicredi", color: "#3fa110" },
  { name: "Banrisul", color: "#0055a4" },
  { name: "Banco Pan", color: "#00a0e1" },
  { name: "Neon", color: "#00e1ff" },
  { name: "Next", color: "#00ff5f" },
  { name: "Nomad", color: "#ffcc00" },
  { name: "Wise", color: "#9fe870" },
  { name: "Inter Global", color: "#ff7a00" },
]

export const ACCOUNT_TYPES = ["CHECKING", "SALARY", "SAVINGS", "PAYMENT", "INVESTMENT_CASH", "FGTS", "CASH", "OTHER"] as const;
export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABEL: Record<AccountTypeValue, string> = {
  CHECKING: "Conta corrente",
  SAVINGS: "Poupança",
  PAYMENT: "Conta de pagamento",
  INVESTMENT_CASH: "Saldo em corretora",
  CASH: "Dinheiro em espécie",
  OTHER: "Outra",
  SALARY: "Conta salário",
  FGTS: "FGTS",
};

/** Abas da página de contas. */
export const ACCOUNT_TABS = [
  { id: "todas", label: "Todas", types: null },
  { id: "contas", label: "Contas", types: ["CHECKING", "SAVINGS", "PAYMENT", "INVESTMENT_CASH", "CASH", "OTHER"] },
  { id: "salario", label: "Salário", types: ["SALARY"] },
  { id: "fgts", label: "FGTS", types: ["FGTS"] },
] as const satisfies readonly { id: string; label: string; types: readonly AccountTypeValue[] | null }[];

export const SUPPORTED_CURRENCIES = ["BRL", "USD", "EUR", "GBP", "CHF", "CAD", "JPY"] as const;

export const INSTITUTION_KIND_LABEL = { BANK: "Banco", BROKER: "Corretora", BOTH: "Banco e corretora (legado)", OTHER: "Outra" } as const;

const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "e"]);

/** Iniciais para a identificação visual: "Banco do Brasil" → "BB", "Nubank" → "NU". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => w && !STOPWORDS.has(w.toLowerCase()));
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}
