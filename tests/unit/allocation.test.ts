import { describe, expect, it } from "vitest";
import { D } from "@/lib/money";
import { buildAllocation, classOf, splitContribution, validateTargets } from "@/modules/investments/domain/allocation";

describe("alocação", () => {
  it("classifica categorias", () => {
    expect([classOf("CDB"), classOf("STOCK_BR"), classOf("FII"), classOf("ETF_INTL"), classOf("PENSION"), classOf("TESOURO_IPCA")]).toEqual(["RENDA_FIXA", "ACOES_BR", "FII", "EXTERIOR", "OUTROS_BR", "RENDA_FIXA"]);
  });
  it("aporte cobre primeiro o que falta, proporcionalmente", () => {
    // carteira 1000: RF 800, ações 200; meta 50/50; aporte 400 → total 1400, ideal 700/700; falta 0 em RF e 500 em ações → tudo em ações
    const s = splitContribution({ RF: D(800), AC: D(200) }, { RF: D(50), AC: D(50) }, D(400));
    expect([s.RF!.toFixed(2), s.AC!.toFixed(2)]).toEqual(["0.00", "400.00"]);
  });
  it("aporte maior que o necessário distribui a sobra pelas metas, com centavos exatos", () => {
    const s = splitContribution({ RF: D(800), AC: D(200) }, { RF: D(50), AC: D(50) }, D("1000.01"));
    // total 2000,01 → ideal 1000,005 cada; falta 200,005 em RF e 800,005 em ações (soma 1000,01)
    expect(s.RF!.plus(s.AC!).toFixed(2)).toBe("1000.01");
    expect(s.AC!.gt(s.RF!)).toBe(true);
  });
  it("linhas com % atual, meta e diferença", () => {
    const rows = buildAllocation({ RENDA_FIXA: "750", ACOES_BR: "250" }, { RENDA_FIXA: "60", ACOES_BR: "40" }, D(100));
    const rf = rows.find((r) => r.key === "RENDA_FIXA")!;
    expect([rf.pct.toFixed(0), rf.gap!.toFixed(2), rf.contribution!.toFixed(2)]).toEqual(["75", "-150.00", "0.00"]);
    expect(rows.find((r) => r.key === "ACOES_BR")!.contribution!.toFixed(2)).toBe("100.00");
    expect(buildAllocation({ RENDA_FIXA: "1" }, {})[0]!.target).toBeNull();
  });
  it("metas precisam somar 100%", () => {
    expect(validateTargets({ a: D(60), b: D(40) })).toBeNull();
    expect(validateTargets({ a: D(0), b: D(0) })).toBeNull();
    expect(validateTargets({ a: D(60), b: D(30) })).toMatch(/somam 90%/);
  });
});
