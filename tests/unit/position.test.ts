import { describe, expect, it } from "vitest";
import { computePosition, PositionError, valuePosition, yieldOnCost } from "@/modules/investments/domain/position";
import { isStale } from "@/modules/investments/domain/quote-freshness";

const f2 = (d: { toFixed(n: number): string } | null) => (d ? d.toFixed(2) : null);

describe("preço médio (exemplo do prompt: 100 PETR4 a R$ 15,00)", () => {
  const ops = [{ type: "BUY" as const, date: "2026-01-10", quantity: "100", unitPrice: "15" }];
  it("posição e custo", () => {
    const s = computePosition(ops);
    expect(s.quantity.toString()).toBe("100");
    expect(f2(s.avgPrice)).toBe("15.00");
    expect(f2(s.cost)).toBe("1500.00");
  });
  it("valorização a R$ 17 e desvalorização a R$ 13", () => {
    const s = computePosition(ops);
    const up = valuePosition(s, "17", "1");
    expect(f2(up.marketValue)).toBe("1700.00");
    expect(f2(up.unrealized)).toBe("200.00");
    expect(up.unrealizedPct!.times(100).toFixed(2)).toBe("13.33");
    const down = valuePosition(s, "13", "1");
    expect(f2(down.unrealized)).toBe("-200.00");
    expect(down.unrealizedPct!.times(100).toFixed(2)).toBe("-13.33");
  });
  it("sem cotação, nada é estimado", () => {
    const v = valuePosition(computePosition(ops), null, "1");
    expect(v.marketValue).toBeNull();
    expect(v.unrealized).toBeNull();
  });
});

describe("compras, vendas e taxas", () => {
  it("preço médio ponderado com taxas; venda não altera o médio", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-10", quantity: "100", unitPrice: "10", fees: "5" },
      { type: "BUY", date: "2026-02-10", quantity: "50", unitPrice: "16", fees: "5" },
      { type: "SELL", date: "2026-03-10", quantity: "60", unitPrice: "18", fees: "4" },
    ]);
    // custo = 1005 + 805 = 1810; médio = 12,0667
    // venda: custo vendido = 1810 × 60/150 = 724; líquido = 1080 − 4 = 1076; realizado = 352
    expect(s.quantity.toString()).toBe("90");
    expect(s.avgPrice!.toFixed(4)).toBe("12.0667");
    expect(f2(s.realized)).toBe("352.00");
    expect(f2(s.cost)).toBe("1086.00");
    expect(f2(s.invested)).toBe("1810.00");
  });
  it("zerar a posição zera o custo", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "10", unitPrice: "3" },
      { type: "SELL", date: "2026-01-02", quantity: "10", unitPrice: "3.333333" },
    ]);
    expect(s.quantity.isZero()).toBe(true);
    expect(s.cost.isZero()).toBe(true);
    expect(s.avgPrice).toBeNull();
  });
  it("recusa vender mais do que tem", () => {
    expect(() =>
      computePosition([
        { type: "BUY", date: "2026-01-01", quantity: "10", unitPrice: "3" },
        { type: "SELL", date: "2026-01-02", quantity: "11", unitPrice: "3" },
      ]),
    ).toThrow(PositionError);
  });
  it("ordena por data: venda lançada antes no sistema, mas com data posterior", () => {
    const s = computePosition([
      { type: "SELL", date: "2026-02-01", quantity: "5", unitPrice: "20" },
      { type: "BUY", date: "2026-01-01", quantity: "10", unitPrice: "10" },
    ]);
    expect(s.quantity.toString()).toBe("5");
    expect(f2(s.realized)).toBe("50.00");
  });
  it("aritmética sem ponto flutuante", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "3", unitPrice: "0.1" },
      { type: "BUY", date: "2026-01-02", quantity: "3", unitPrice: "0.2" },
    ]);
    expect(s.cost.toString()).toBe("0.9");
  });
});

describe("eventos corporativos", () => {
  it("desdobramento 1→2 dobra a quantidade e mantém o custo", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "100", unitPrice: "40" },
      { type: "SPLIT", date: "2026-02-01", factor: "2" },
    ]);
    expect(s.quantity.toString()).toBe("200");
    expect(f2(s.avgPrice)).toBe("20.00");
    expect(f2(s.cost)).toBe("4000.00");
  });
  it("grupamento 10→1", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "1000", unitPrice: "1" },
      { type: "REVERSE_SPLIT", date: "2026-02-01", factor: "10" },
    ]);
    expect(s.quantity.toString()).toBe("100");
    expect(f2(s.avgPrice)).toBe("10.00");
  });
  it("bonificação com custo atribuído", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "100", unitPrice: "20" },
      { type: "BONUS", date: "2026-02-01", quantity: "10", unitPrice: "5" },
    ]);
    expect(s.quantity.toString()).toBe("110");
    expect(f2(s.cost)).toBe("2050.00");
    expect(s.avgPrice!.toFixed(4)).toBe("18.6364");
  });
  it("amortização reduz o custo, não a quantidade", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "10", unitPrice: "100" },
      { type: "AMORTIZATION", date: "2026-06-01", amount: "200" },
    ]);
    expect(s.quantity.toString()).toBe("10");
    expect(f2(s.cost)).toBe("800.00");
  });
});

describe("proventos", () => {
  it("dividendos e JCP líquidos de IR; não alteram custo", () => {
    const s = computePosition([
      { type: "BUY", date: "2026-01-01", quantity: "100", unitPrice: "30" },
      { type: "DIVIDEND", date: "2026-03-01", amount: "50" },
      { type: "JCP", date: "2026-04-01", amount: "100", taxes: "15" },
    ]);
    expect(f2(s.incomeGross)).toBe("150.00");
    expect(f2(s.incomeNet)).toBe("135.00");
    expect(f2(s.taxes)).toBe("15.00");
    expect(f2(s.cost)).toBe("3000.00");
    expect(yieldOnCost(s.incomeNet, s.cost)!.times(100).toFixed(2)).toBe("4.50");
  });
});

describe("internacional: preço × câmbio separados", () => {
  it("decompõe a variação em reais em efeito do ativo e efeito cambial", () => {
    // 10 ações a US$ 100 com dólar a R$ 5,00 → custo R$ 5.000
    const s = computePosition([{ type: "BUY", date: "2026-01-01", quantity: "10", unitPrice: "100", fxRate: "5" }], false);
    expect(f2(s.costBRL)).toBe("5000.00");
    // hoje: US$ 110 e dólar a R$ 5,50 → valor R$ 6.050
    const v = valuePosition(s, "110", "5.5");
    expect(f2(v.marketValueBRL)).toBe("6050.00");
    expect(f2(v.priceEffectBRL)).toBe("550.00"); // US$ 100 × 5,50
    expect(f2(v.fxEffectBRL)).toBe("500.00"); // US$ 1.000 × (5,50 − 5,00)
    expect(f2(v.unrealizedBRL)).toBe("1050.00");
    expect(f2(v.unrealizedBRL!.minus(v.marketValueBRL!.minus(s.costBRL)))).toBe("0.00");
  });
  it("venda internacional: resultado em reais usa o câmbio de cada data", () => {
    const s = computePosition(
      [
        { type: "BUY", date: "2026-01-01", quantity: "10", unitPrice: "100", fxRate: "5" },
        { type: "SELL", date: "2026-02-01", quantity: "5", unitPrice: "100", fxRate: "6" },
      ],
      false,
    );
    expect(f2(s.realized)).toBe("0.00"); // em dólar, empatou
    expect(f2(s.realizedBRL)).toBe("500.00"); // em reais, ganhou com o câmbio
    expect(s.missingFx).toBe(false);
  });
  it("sinaliza operação sem câmbio", () => {
    const s = computePosition([{ type: "BUY", date: "2026-01-01", quantity: "1", unitPrice: "1" }], false);
    expect(s.missingFx).toBe(true);
  });
});

describe("frescor da cotação", () => {
  it("atrasada vira desatualizada após 30 min; manual após 3 dias", () => {
    const now = new Date("2026-11-27T15:00:00Z");
    expect(isStale(new Date("2026-11-27T14:40:00Z"), "DELAYED", false, now)).toBe(false);
    expect(isStale(new Date("2026-11-27T14:20:00Z"), "DELAYED", false, now)).toBe(true);
    expect(isStale(new Date("2026-11-25T15:00:00Z"), "MANUAL", false, now)).toBe(false);
    expect(isStale(new Date("2026-11-23T15:00:00Z"), "MANUAL", false, now)).toBe(true);
  });
});

describe("valorização sem câmbio de compra", () => {
  it("não inventa efeito cambial quando falta o câmbio da compra", async () => {
    const { computePosition, valuePosition } = await import("@/modules/investments/domain/position");
    const s = computePosition([{ type: "BUY", date: "2026-10-09", quantity: "1", unitPrice: "30" }], false);
    expect(s.missingFx).toBe(true);
    const v = valuePosition(s, "28.20", "5");
    expect(v.fxEffectBRL).toBeNull();
    expect(v.unrealizedBRL!.toFixed(2)).toBe("-9.00");
  });
});
