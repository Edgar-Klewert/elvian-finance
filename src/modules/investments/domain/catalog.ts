export type MarketValue = "BR" | "INTL";
export type AssetGroup = "VARIABLE" | "FIXED" | "OTHER" | "INTL";

export const ASSET_CATEGORIES = {
  STOCK_BR: { label: "Ações", group: "VARIABLE", market: "BR", unitBased: true },
  FII: { label: "FIIs", group: "VARIABLE", market: "BR", unitBased: true },
  ETF_BR: { label: "ETFs", group: "VARIABLE", market: "BR", unitBased: true },
  BDR: { label: "BDRs", group: "VARIABLE", market: "BR", unitBased: true },
  OPTION: { label: "Opções", group: "VARIABLE", market: "BR", unitBased: true },
  OTHER_EXCHANGE_BR: { label: "Outros ativos em bolsa", group: "VARIABLE", market: "BR", unitBased: true },
  CDB: { label: "CDB", group: "FIXED", market: "BR", unitBased: false },
  RDB: { label: "RDB", group: "FIXED", market: "BR", unitBased: false },
  LCI: { label: "LCI", group: "FIXED", market: "BR", unitBased: false },
  LCA: { label: "LCA", group: "FIXED", market: "BR", unitBased: false },
  TESOURO_SELIC: { label: "Tesouro Selic", group: "FIXED", market: "BR", unitBased: true },
  TESOURO_PREFIXADO: { label: "Tesouro Prefixado", group: "FIXED", market: "BR", unitBased: true },
  TESOURO_IPCA: { label: "Tesouro IPCA+", group: "FIXED", market: "BR", unitBased: true },
  DEBENTURE: { label: "Debêntures", group: "FIXED", market: "BR", unitBased: true },
  CRI: { label: "CRI", group: "FIXED", market: "BR", unitBased: true },
  CRA: { label: "CRA", group: "FIXED", market: "BR", unitBased: true },
  LC: { label: "LC", group: "FIXED", market: "BR", unitBased: false },
  POUPANCA: { label: "Poupança", group: "FIXED", market: "BR", unitBased: false },
  OTHER_FIXED_BR: { label: "Outros títulos de renda fixa", group: "FIXED", market: "BR", unitBased: false },
  FUND_BR: { label: "Fundos de investimento", group: "OTHER", market: "BR", unitBased: true },
  PENSION: { label: "Previdência privada", group: "OTHER", market: "BR", unitBased: false },
  CRYPTO_BR: { label: "Criptomoedas", group: "OTHER", market: "BR", unitBased: true },
  COE: { label: "COE", group: "OTHER", market: "BR", unitBased: false },
  OTHER_BR: { label: "Outros ativos", group: "OTHER", market: "BR", unitBased: false },
  STOCK_INTL: { label: "Stocks", group: "INTL", market: "INTL", unitBased: true },
  ETF_INTL: { label: "ETFs internacionais", group: "INTL", market: "INTL", unitBased: true },
  REIT: { label: "REITs", group: "INTL", market: "INTL", unitBased: true },
  BOND: { label: "Bonds", group: "INTL", market: "INTL", unitBased: true },
  TREASURY: { label: "Treasuries", group: "INTL", market: "INTL", unitBased: true },
  ADR: { label: "ADRs", group: "INTL", market: "INTL", unitBased: true },
  CRYPTO_INTL: { label: "Criptomoedas", group: "INTL", market: "INTL", unitBased: true },
  FUND_INTL: { label: "Fundos internacionais", group: "INTL", market: "INTL", unitBased: true },
  OTHER_INTL: { label: "Outros ativos", group: "INTL", market: "INTL", unitBased: true },
} as const satisfies Record<string, { label: string; group: AssetGroup; market: MarketValue; unitBased: boolean }>;

export type AssetCategoryValue = keyof typeof ASSET_CATEGORIES;
export const CATEGORY_KEYS = Object.keys(ASSET_CATEGORIES) as AssetCategoryValue[];

export const GROUP_LABEL: Record<AssetGroup, string> = { VARIABLE: "Renda variável", FIXED: "Renda fixa", OTHER: "Outras modalidades", INTL: "Internacional" };

export const categoriesFor = (market: MarketValue) => CATEGORY_KEYS.filter((k) => ASSET_CATEGORIES[k].market === market);

/** Categorias sem cotação por unidade: o usuário informa o valor total atualizado da posição. */
/** Renda fixa por valor (CDB, RDB…) ou ativo marcado para acompanhar pelo valor (sem quantidade de cotas). */
export const isValuedByTotal = (c: AssetCategoryValue, trackByValue = false) => trackByValue || !ASSET_CATEGORIES[c].unitBased;

export const OPERATION_TYPES = ["BUY", "SELL", "DIVIDEND", "JCP", "INTEREST", "AMORTIZATION", "BONUS", "SPLIT", "REVERSE_SPLIT", "FEE"] as const;
export type OperationTypeValue = (typeof OPERATION_TYPES)[number];

export const OPERATION_LABEL: Record<OperationTypeValue, string> = {
  BUY: "Compra",
  SELL: "Venda",
  DIVIDEND: "Dividendo",
  JCP: "Juros sobre capital próprio",
  INTEREST: "Juros e rendimentos",
  AMORTIZATION: "Amortização",
  BONUS: "Bonificação",
  SPLIT: "Desdobramento",
  REVERSE_SPLIT: "Grupamento",
  FEE: "Taxa",
};

export const INCOME_TYPES = new Set<OperationTypeValue>(["DIVIDEND", "JCP", "INTEREST"]);

export const INTL_CURRENCIES = ["USD", "EUR", "GBP", "CHF", "CAD", "JPY", "AUD", "BRL"] as const;

/**
 * Sugestões de corretoras (custódia de investimentos). Separadas dos bancos:
 * ex.: Nu Invest (corretora) ≠ Nubank (banco); Inter Invest ≠ Inter.
 */
export const BROKER_SUGGESTIONS: { name: string; color: string; region: "BR" | "INTL" | "CRYPTO" }[] = [
  { name: "XP Investimentos", color: "#1d1d1b", region: "BR" },
  { name: "Rico", color: "#ff5a00", region: "BR" },
  { name: "Clear", color: "#00a3e0", region: "BR" },
  { name: "BTG Pactual Investimentos", color: "#0d2e5c", region: "BR" },
  { name: "Nu Invest", color: "#820ad1", region: "BR" },
  { name: "Inter Invest", color: "#ff7a00", region: "BR" },
  { name: "Itaú Corretora", color: "#ec7000", region: "BR" },
  { name: "Íon (Itaú)", color: "#ec7000", region: "BR" },
  { name: "Bradesco Corretora", color: "#cc092f", region: "BR" },
  { name: "Ágora Investimentos", color: "#cc092f", region: "BR" },
  { name: "Santander Corretora", color: "#ec0000", region: "BR" },
  { name: "BB Investimentos", color: "#f6d200", region: "BR" },
  { name: "C6 Invest", color: "#3a3a3a", region: "BR" },
  { name: "Toro Investimentos", color: "#12b886", region: "BR" },
  { name: "Genial Investimentos", color: "#0a2b5a", region: "BR" },
  { name: "Órama", color: "#1f4bd8", region: "BR" },
  { name: "Warren", color: "#e5004c", region: "BR" },
  { name: "Mercado Pago Investimentos", color: "#00b1ea", region: "BR" },
  { name: "Tesouro Direto", color: "#1f5f8b", region: "BR" },
  { name: "Nomad", color: "#ffcc00", region: "INTL" },
  { name: "Avenue", color: "#1e2b4b", region: "INTL" },
  { name: "Inter Global Investimentos", color: "#ff7a00", region: "INTL" },
  { name: "XP Internacional", color: "#1d1d1b", region: "INTL" },
  { name: "BTG Pactual Internacional", color: "#0d2e5c", region: "INTL" },
  { name: "Interactive Brokers", color: "#d81222", region: "INTL" },
  { name: "Charles Schwab", color: "#00a0df", region: "INTL" },
  { name: "Passfolio", color: "#5b4bdb", region: "INTL" },
  { name: "Binance", color: "#f0b90b", region: "CRYPTO" },
  { name: "Mercado Bitcoin", color: "#ff6b00", region: "CRYPTO" },
  { name: "Foxbit", color: "#ff7a1a", region: "CRYPTO" },
  { name: "Coinbase", color: "#0052ff", region: "CRYPTO" },
];

/** Sugestões na ordem mais útil para o mercado da tela (exterior primeiro na aba internacional). */
export function brokerSuggestionsFor(market?: MarketValue) {
  if (market === "INTL") return [...BROKER_SUGGESTIONS.filter((b) => b.region !== "BR"), ...BROKER_SUGGESTIONS.filter((b) => b.region === "BR")];
  return BROKER_SUGGESTIONS;
}
