/** Sugestões de instituições para agilizar o cadastro. Não limitam a lista: qualquer nome pode ser criado. */
export const INSTITUTION_SUGGESTIONS: { name: string; color: string; kind: "BANK" | "BROKER" | "BOTH" }[] = [
  { name: "Nubank", color: "#820ad1", kind: "BOTH" },
  { name: "Itaú", color: "#ec7000", kind: "BOTH" },
  { name: "Banco do Brasil", color: "#f6d200", kind: "BOTH" },
  { name: "Inter", color: "#ff7a00", kind: "BOTH" },
  { name: "C6 Bank", color: "#3a3a3a", kind: "BOTH" },
  { name: "Bradesco", color: "#cc092f", kind: "BOTH" },
  { name: "Santander", color: "#ec0000", kind: "BOTH" },
  { name: "Caixa", color: "#005ca9", kind: "BANK" },
  { name: "BTG Pactual", color: "#0d2e5c", kind: "BOTH" },
  { name: "XP Investimentos", color: "#1d1d1b", kind: "BROKER" },
  { name: "Rico", color: "#ff5a00", kind: "BROKER" },
  { name: "Nu Invest", color: "#820ad1", kind: "BROKER" },
  { name: "Clear", color: "#00a3e0", kind: "BROKER" },
  { name: "Mercado Pago", color: "#00b1ea", kind: "BANK" },
  { name: "PicPay", color: "#21c25e", kind: "BANK" },
  { name: "Sicoob", color: "#003641", kind: "BANK" },
  { name: "Sicredi", color: "#3fa110", kind: "BANK" },
  { name: "Interactive Brokers", color: "#d81222", kind: "BROKER" },
  { name: "Avenue", color: "#1e2b4b", kind: "BROKER" },
  { name: "Charles Schwab", color: "#00a0df", kind: "BROKER" },
  { name: "Wise", color: "#9fe870", kind: "BANK" },
];

export const ACCOUNT_TYPES = ["CHECKING", "SAVINGS", "PAYMENT", "INVESTMENT_CASH", "CASH", "OTHER"] as const;
export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABEL: Record<AccountTypeValue, string> = {
  CHECKING: "Conta corrente",
  SAVINGS: "Poupança",
  PAYMENT: "Conta de pagamento",
  INVESTMENT_CASH: "Saldo em corretora",
  CASH: "Dinheiro em espécie",
  OTHER: "Outra",
};

export const SUPPORTED_CURRENCIES = ["BRL", "USD", "EUR", "GBP", "CHF", "CAD", "JPY"] as const;

export const INSTITUTION_KIND_LABEL = { BANK: "Banco", BROKER: "Corretora", BOTH: "Banco e corretora", OTHER: "Outra" } as const;

const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "e"]);

/** Iniciais para a identificação visual: "Banco do Brasil" → "BB", "Nubank" → "NU". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => w && !STOPWORDS.has(w.toLowerCase()));
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}
