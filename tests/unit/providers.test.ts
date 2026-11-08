import { describe, expect, it } from "vitest";
import { parseBrapi } from "@/integrations/quotes/brapi";
import { parseTwelveData } from "@/integrations/quotes/twelve-data";
import { parsePtax } from "@/integrations/fx/bcb-ptax";
import { brapiProvider } from "@/integrations/quotes/brapi";
import { quoteProviderFor } from "@/integrations/registry";

describe("brapi", () => {
  it("lê preço, horário, variação e marca o tipo configurado", () => {
    const r = parseBrapi("a1", { results: [{ symbol: "PETR4", regularMarketPrice: 37.12, regularMarketTime: "2026-11-27T17:05:00.000Z", regularMarketChangePercent: -1.23, currency: "BRL" }] }, "DELAYED");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.price.toString()).toBe("37.12");
      expect(r.kind).toBe("DELAYED");
      expect(r.asOf.toISOString()).toBe("2026-11-27T17:05:00.000Z");
      expect(r.dailyChangePct?.toString()).toBe("-1.23");
    }
  });
  it("sem resultado não inventa preço", () => {
    expect(parseBrapi("a1", { results: [] }, "DELAYED")).toMatchObject({ ok: false, reason: "NOT_FOUND" });
    expect(parseBrapi("a1", { error: true, message: "not found" }, "DELAYED")).toMatchObject({ ok: false });
  });
  it("sem token, responde NOT_CONFIGURED", async () => {
    delete process.env.BRAPI_TOKEN;
    const [r] = await brapiProvider.getQuotes([{ id: "x", ticker: "PETR4", market: "BR", category: "STOCK_BR", currency: "BRL" }]);
    expect(r).toMatchObject({ ok: false, reason: "NOT_CONFIGURED" });
  });
  it("escolhe o provedor pelo tipo de ativo", () => {
    expect(quoteProviderFor({ id: "1", ticker: "PETR4", market: "BR", category: "STOCK_BR", currency: "BRL" })?.id).toBe("brapi");
    expect(quoteProviderFor({ id: "2", ticker: "AAPL", market: "INTL", category: "STOCK_INTL", currency: "USD" })?.id).toBe("twelvedata");
    expect(quoteProviderFor({ id: "3", ticker: null, market: "BR", category: "CDB", currency: "BRL" })).toBeNull();
  });
});

describe("Twelve Data", () => {
  it("fechamento quando o mercado está fechado", () => {
    const r = parseTwelveData("a", { symbol: "AAPL", close: "231.4500", percent_change: "0.85", timestamp: 1795800000, is_market_open: false, currency: "USD" });
    expect(r).toMatchObject({ ok: true, kind: "CLOSE", currency: "USD" });
    if (r.ok) expect(r.price.toString()).toBe("231.45");
  });
  it("erro do provedor vira motivo, nunca preço", () => {
    expect(parseTwelveData("a", { status: "error", code: 429, message: "limit" })).toMatchObject({ ok: false, reason: "RATE_LIMITED" });
    expect(parseTwelveData("a", { status: "error", code: 404, message: "symbol not found" })).toMatchObject({ ok: false, reason: "NOT_FOUND" });
  });
});

describe("PTAX", () => {
  it("usa a venda do boletim de fechamento", () => {
    const r = parsePtax({
      value: [
        { cotacaoVenda: 5.41, dataHoraCotacao: "2026-11-26 10:08:00.000", tipoBoletim: "Abertura" },
        { cotacaoVenda: 5.4321, dataHoraCotacao: "2026-11-26 13:09:00.000", tipoBoletim: "Fechamento" },
      ],
    });
    expect(r?.rate.toString()).toBe("5.4321");
  });
  it("sem boletim, null", () => {
    expect(parsePtax({ value: [] })).toBeNull();
  });
});
