import { describe, expect, it } from "vitest";
import { D } from "@/lib/money";
import { change, composeNetWorth, monthEnds } from "@/modules/networth/domain/networth";

describe("patrimônio (domínio)", () => {
  it("soma ativos e passivos separadamente", () => {
    const nw = composeNetWorth({ accountsBRL: "100.10", investmentsBR: "50", cards: "30", debts: "20.05" });
    expect([nw.assets.toFixed(2), nw.liabilities.toFixed(2), nw.net.toFixed(2)]).toEqual(["150.10", "50.05", "100.05"]);
  });
  it("fim de cada mês, com o mês atual terminando hoje", () => {
    expect(monthEnds("2026-11", 3, "2026-11-30")).toEqual([
      { month: "2026-09", date: "2026-09-30" },
      { month: "2026-10", date: "2026-10-31" },
      { month: "2026-11", date: "2026-11-30" },
    ]);
    expect(monthEnds("2026-02", 1, "2026-02-10")).toEqual([{ month: "2026-02", date: "2026-02-10" }]);
  });
  it("variação percentual só com base positiva", () => {
    expect(change(D(100), D(110))!.pct!.toFixed(2)).toBe("0.10");
    expect(change(D(-100), D(10))!.pct).toBeNull();
    expect(change(null, D(1))).toBeNull();
  });
});

import { resolvePeriod } from "@/modules/reports/domain/period";
describe("período do relatório", () => {
  it("últimos 12 meses por padrão; ano corrente até o mês atual; ano passado inteiro", () => {
    expect(resolvePeriod(undefined, "2026-11")).toMatchObject({ id: "12m", firstMonth: "2025-12", months: 12 });
    expect(resolvePeriod("2026", "2026-11")).toMatchObject({ firstMonth: "2026-01", months: 11 });
    expect(resolvePeriod("2025", "2026-11")).toMatchObject({ firstMonth: "2025-01", months: 12 });
    expect(resolvePeriod("2030", "2026-11").id).toBe("12m");
  });
});
