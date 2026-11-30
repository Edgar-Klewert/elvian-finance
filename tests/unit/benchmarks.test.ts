import { describe, expect, it } from "vitest";
import { D } from "@/lib/money";
import { accumulatedPct, closeOnOrBefore, dailyRateFactor, monthlyRateFactor, operationFlows, priceFactor, simulate } from "@/modules/benchmarks/domain/benchmark";
import { parseSgs } from "@/integrations/benchmarks/bcb-sgs";
import { parseBrapiHistory, parseTwelveSeries } from "@/integrations/benchmarks/indices";

const pts = (rows: [string, string][]) => rows.map(([date, v]) => ({ date, value: D(v) }));

describe("índices de referência", () => {
  it("CDI compõe as taxas diárias do dia do aporte até antes de hoje", () => {
    const cdi = pts([["2026-11-02", "0.05"], ["2026-11-03", "0.05"], ["2026-11-04", "0.05"]]);
    const f = dailyRateFactor(cdi);
    expect(f("2026-11-02", "2026-11-04")!.toFixed(8)).toBe("1.00100025");
    expect(f("2026-11-04", "2026-11-04")!.toFixed(2)).toBe("1.00");
    expect(f("2026-10-01", "2026-11-04")).toBeNull(); // série não cobre o início
    expect(f("2026-11-02", "2026-12-30")).toBeNull(); // série desatualizada
  });
  it("IPCA conta a partir do mês seguinte ao aporte, só meses divulgados", () => {
    const ipca = pts([["2026-09-01", "0.50"], ["2026-10-01", "0.20"], ["2026-11-01", "0.10"]]);
    const f = monthlyRateFactor(ipca);
    expect(f("2026-09-15", "2026-11-30")!.toFixed(6)).toBe("1.003002");
    expect(f("2026-08-10", "2026-11-30")).toBeNull();
  });
  it("índice de preço usa o último pregão até a data (com folga para feriado)", () => {
    const ibov = pts([["2026-11-27", "100"], ["2026-11-30", "110"]]);
    expect(closeOnOrBefore(ibov, "2026-11-29")!.value.toFixed(0)).toBe("100");
    expect(priceFactor(ibov)("2026-11-28", "2026-11-30")!.toFixed(2)).toBe("1.10");
    expect(priceFactor(ibov)("2026-10-01", "2026-11-30")).toBeNull();
    expect(accumulatedPct(priceFactor(ibov), "2026-11-27", "2026-11-30")!.toFixed(1)).toBe("10.0");
  });
  it("simula aportes e retiradas nas mesmas datas", () => {
    const ibov = pts([["2026-11-02", "100"], ["2026-11-16", "120"], ["2026-11-30", "150"]]);
    const flows = operationFlows([
      { type: "BUY", date: "2026-11-02", quantity: "10", unitPrice: "10", fees: "0" },
      { type: "SELL", date: "2026-11-16", quantity: "5", unitPrice: "12", fees: "0" },
      { type: "DIVIDEND", date: "2026-11-20", amount: "1", taxes: "0" },
      { type: "DIVIDEND", date: "2026-12-20", amount: "9" }, // futuro: ignorado
    ]);
    // 100 × 1,5 − 60 × 1,25 − 1 × 1,25 = 150 − 75 − 1,25
    expect(simulate(flows, priceFactor(ibov), "2026-11-30")!.toFixed(2)).toBe("73.75");
  });
  it("lê as respostas do BCB, da brapi e da Twelve Data", () => {
    expect(parseSgs([{ data: "02/01/2026", valor: "0.055131" }, { data: "x", valor: "1" }], false)).toEqual([{ date: "2026-01-02", value: D("0.055131") }]);
    expect(parseSgs([{ data: "01/10/2026", valor: "0.09" }], true)![0]!.date).toBe("2026-10-01");
    expect(parseSgs({ erro: "x" }, false)).toBeNull();
    const b = parseBrapiHistory({ results: [{ historicalDataPrice: [{ date: 1795960800, close: 158000.5 }] }] })!;
    expect(b[0]!.value.toFixed(1)).toBe("158000.5");
    expect(parseTwelveSeries({ status: "ok", values: [{ datetime: "2026-11-27", close: "601.1" }, { datetime: "2026-11-26", close: "600" }] })!.map((p) => p.date)).toEqual(["2026-11-26", "2026-11-27"]);
    expect(parseTwelveSeries({ status: "error", code: 401 })).toBeNull();
  });
});
