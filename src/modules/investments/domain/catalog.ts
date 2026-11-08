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
export const isValuedByTotal = (c: AssetCategoryValue) => !ASSET_CATEGORIES[c].unitBased;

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

export const BROKER_SUGGESTIONS = ["XP Investimentos", "Rico", "BTG Pactual", "Nu Invest", "Inter", "Clear", "Itaú", "Bradesco", "Interactive Brokers", "Avenue", "Charles Schwab", "Binance", "Mercado Bitcoin"];
