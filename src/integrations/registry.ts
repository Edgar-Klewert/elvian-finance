import type { AssetRef, QuoteProvider } from "./contracts/quotes";
import type { FxProvider } from "./contracts/fx";
import { brapiProvider } from "./quotes/brapi";
import { twelveDataProvider } from "./quotes/twelve-data";
import { bcbPtaxProvider } from "./fx/bcb-ptax";
import type { BenchmarkCode, BenchmarkProvider } from "./contracts/benchmarks";
import { cdiProvider, ipcaProvider } from "./benchmarks/bcb-sgs";
import { ibovProvider, sp500Provider } from "./benchmarks/indices";

/** Provedores disponíveis, em ordem de preferência. Novos provedores entram só aqui. */
export const QUOTE_PROVIDERS: QuoteProvider[] = [brapiProvider, twelveDataProvider];
export const FX_PROVIDERS: FxProvider[] = [bcbPtaxProvider];

export function quoteProviderFor(asset: AssetRef): QuoteProvider | null {
  return QUOTE_PROVIDERS.find((p) => p.supports(asset)) ?? null;
}

export function fxProviderFor(base: string): FxProvider | null {
  return FX_PROVIDERS.find((p) => p.supports(base)) ?? null;
}

export const BENCHMARK_PROVIDERS: Record<BenchmarkCode, BenchmarkProvider> = { CDI: cdiProvider, IPCA: ipcaProvider, IBOV: ibovProvider, SP500: sp500Provider };
