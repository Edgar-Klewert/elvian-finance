import { describe, expect, it } from "vitest";
import { parseMoneyInput } from "@/lib/money";
import { addMonths, monthRange, parseFlexibleDate, todayIso } from "@/lib/dates";
import { csvField, dedupeHash, detectColumns, parseCsv, parseStatement, withOccurrences } from "@/modules/transactions/domain/csv";
import { adjustmentDelta, computeBalance, isSignConsistent, signedAmount, summarize } from "@/modules/transactions/domain/rules";
import { initials } from "@/modules/accounts/domain/catalog";
import { Decimal } from "decimal.js";

describe("parseMoneyInput", () => {
  it.each([
    ["1.234,56", "1234.56"],
    ["1234,56", "1234.56"],
    ["R$ 1.234,56", "1234.56"],
    ["-R$ 10,00", "-10"],
    ["R$ -10,00", "-10"],
    ["(1.234,56)", "-1234.56"],
    ["10,00-", "-10"],
    ["1,234.56", "1234.56"],
    ["1234.56", "1234.56"],
    ["1.234", "1234"],
    ["1.234.567,89", "1234567.89"],
    ["0,1", "0.1"],
    ["12.5", "12.5"],
    ["15", "15"],
  ])("%s → %s", (input, expected) => {
    expect(parseMoneyInput(input)?.toString()).toBe(new Decimal(expected).toString());
  });
  it.each(["", "abc", "1,2,3,4.5.6x", "R$", "--"])("recusa %j", (input) => {
    expect(parseMoneyInput(input)).toBeNull();
  });
});

describe("datas", () => {
  it("interpreta formatos de extrato", () => {
    expect(parseFlexibleDate("31/12/2026")).toBe("2026-12-31");
    expect(parseFlexibleDate("1/2/26")).toBe("2026-02-01");
    expect(parseFlexibleDate("2026-02-30")).toBeNull();
    expect(parseFlexibleDate("31/02/2026")).toBeNull();
  });
  it("intervalos de mês", () => {
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-11", 3)).toBe("2027-02");
  });
  it("hoje no fuso de São Paulo, não no UTC", () => {
    expect(todayIso(new Date("2026-11-27T02:00:00Z"), "America/Sao_Paulo")).toBe("2026-11-26");
  });
});

describe("regras de lançamento", () => {
  it("sinal pelo tipo", () => {
    expect(signedAmount("INCOME", "10").toString()).toBe("10");
    expect(signedAmount("EXPENSE", "10").toString()).toBe("-10");
    expect(signedAmount("TRANSFER_OUT", "10").toString()).toBe("-10");
    expect(signedAmount("TRANSFER_IN", "10").toString()).toBe("10");
    expect(signedAmount("ADJUSTMENT", "-3").toString()).toBe("-3");
    expect(() => signedAmount("EXPENSE", "0")).toThrow();
    expect(() => signedAmount("INCOME", "-5")).toThrow();
  });
  it("invariante de sinal", () => {
    expect(isSignConsistent("EXPENSE", "-1")).toBe(true);
    expect(isSignConsistent("EXPENSE", "1")).toBe(false);
  });
  it("saldo e ajuste", () => {
    const bal = computeBalance("1000", ["-200.10", "50", "-0.9"]);
    expect(bal.toString()).toBe("849");
    expect(adjustmentDelta(bal, "900").toString()).toBe("51");
  });
  it("transferência não é receita nem despesa", () => {
    const s = summarize([
      { kind: "INCOME", amount: "5000" },
      { kind: "EXPENSE", amount: "-1200" },
      { kind: "TRANSFER_OUT", amount: "-3000" },
      { kind: "TRANSFER_IN", amount: "3000" },
      { kind: "ADJUSTMENT", amount: "-10" },
    ]);
    expect(s.income.toString()).toBe("5000");
    expect(s.expense.toString()).toBe("1200");
    expect(s.result.toString()).toBe("3800");
  });
});

describe("CSV", () => {
  it("aspas, ponto e vírgula e quebras de linha", () => {
    const rows = parseCsv('data;descrição;valor\r\n01/11/2026;"Mercado; ""bairro""";-120,50\n02/11/2026;"Linha\nquebrada";10\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual(["01/11/2026", 'Mercado; "bairro"', "-120,50"]);
    expect(rows[2]![1]).toBe("Linha\nquebrada");
  });
  it("detecta cabeçalhos com variações", () => {
    expect(detectColumns(["Data Lançamento", "Histórico", "Valor (R$)", "Categoria"])).toEqual({ date: 0, description: 1, amount: 2, category: 3 });
    expect(detectColumns(["foo", "bar"])).toBeNull();
  });
  it("aponta erros por linha", () => {
    const { rows } = parseStatement("data,descricao,valor\n2026-11-01,Ok,10.5\n32/13/2026,,abc\n");
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[1]!.errors).toHaveLength(3);
    expect(rows[1]!.line).toBe(3);
  });
  it("duplicatas idênticas no mesmo arquivo recebem ocorrências diferentes", () => {
    const r = withOccurrences([
      { date: "2026-11-01", amount: new Decimal(-5), description: "Café" },
      { date: "2026-11-01", amount: new Decimal(-5), description: "CAFÉ " },
    ]);
    expect(r.map((x) => x.occurrence)).toEqual([1, 2]);
    expect(dedupeHash("a", "2026-11-01", new Decimal(-5), "Café", 1)).toBe(dedupeHash("a", "2026-11-01", new Decimal("-5.00"), "cafe", 1));
  });
  it("exportação neutraliza fórmulas", () => {
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField("-120.50")).toBe("-120.50");
    expect(csvField('a;"b"')).toBe('"a;""b"""');
  });
});

describe("instituições", () => {
  it("iniciais", () => {
    expect(initials("Banco do Brasil")).toBe("BB");
    expect(initials("Nubank")).toBe("NU");
    expect(initials("XP Investimentos")).toBe("XI");
  });
});
