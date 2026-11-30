/**
 * Chaves de API dos provedores. Os provedores nunca leem o ambiente diretamente: recebem as chaves
 * de quem chama (chave cadastrada pelo usuário, criptografada no banco, ou a do .env do servidor).
 */
export const CREDENTIAL_PROVIDERS = {
  brapi: { label: "brapi.dev", envVar: "BRAPI_TOKEN", signup: "https://brapi.dev", usedFor: "Cotações da B3 (ações, FIIs, ETFs, BDRs) e Ibovespa" },
  twelvedata: { label: "Twelve Data", envVar: "TWELVE_DATA_API_KEY", signup: "https://twelvedata.com", usedFor: "Cotações do exterior (stocks, ETFs, REITs) e S&P 500" },
} as const;

export type CredentialProvider = keyof typeof CREDENTIAL_PROVIDERS;
export const CREDENTIAL_PROVIDER_IDS = Object.keys(CREDENTIAL_PROVIDERS) as CredentialProvider[];
export type ProviderCredentials = Partial<Record<CredentialProvider, string>>;

/** Chaves do .env do servidor (usadas quando o usuário não cadastrou a sua). */
export function envCredentials(): ProviderCredentials {
  const out: ProviderCredentials = {};
  for (const id of CREDENTIAL_PROVIDER_IDS) {
    const v = process.env[CREDENTIAL_PROVIDERS[id].envVar];
    if (v && v.trim()) out[id] = v.trim();
  }
  return out;
}
