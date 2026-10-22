import { describe, expect, it } from "vitest";
import { D, formatMoney, roundMoney, sum } from "@/lib/money";

describe("dinheiro em decimal", () => {
  it("não sofre com ponto flutuante", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sum(["0.1", "0.2"]).equals("0.3")).toBe(true);
  });
  it("arredonda meio para o par (bancário)", () => {
    expect(roundMoney("2.345").toFixed(2)).toBe("2.34");
    expect(roundMoney("2.355").toFixed(2)).toBe("2.36");
  });
  it("formata em pt-BR preservando precisão de valores grandes", () => {
    expect(formatMoney("1234567890123.45").replace(/\s/g, " ")).toBe("R$ 1.234.567.890.123,45");
    expect(formatMoney(D("10").minus("0.01"))).toContain("9,99");
  });
});
