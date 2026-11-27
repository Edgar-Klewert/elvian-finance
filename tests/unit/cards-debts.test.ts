import { describe, expect, it } from "vitest";
import { closingDate, dueDate, invoiceMonthFor, invoiceStatus, splitInstallments } from "@/modules/cards/domain/cycle";
import { debtBalance, nextDueDate, suggestSplit } from "@/modules/debts/domain/debt";

describe("ciclo da fatura", () => {
  it("compra antes do fechamento fica na fatura do mês; no dia do fechamento ou depois, na seguinte", () => {
    expect(invoiceMonthFor("2026-11-09", 10)).toBe("2026-11");
    expect(invoiceMonthFor("2026-11-10", 10)).toBe("2026-12");
    expect(invoiceMonthFor("2026-12-28", 10)).toBe("2027-01");
  });
  it("vencimento no mesmo mês ou no seguinte", () => {
    expect(dueDate("2026-11", 3, 10)).toBe("2026-11-10");
    expect(dueDate("2026-11", 25, 5)).toBe("2026-12-05");
  });
  it("dia 31 em fevereiro vira o último dia", () => {
    expect(closingDate("2027-02", 31)).toBe("2027-02-28");
    expect(invoiceMonthFor("2027-02-28", 31)).toBe("2027-03");
  });
  it("status da fatura", () => {
    const base = { month: "2026-11", closingDay: 3, dueDay: 10 };
    expect(invoiceStatus({ ...base, total: "100", paid: "0", today: "2026-11-02" })).toBe("OPEN");
    expect(invoiceStatus({ ...base, total: "100", paid: "0", today: "2026-11-05" })).toBe("CLOSED");
    expect(invoiceStatus({ ...base, total: "100", paid: "40", today: "2026-11-11" })).toBe("OVERDUE");
    expect(invoiceStatus({ ...base, total: "100", paid: "100", today: "2026-11-11" })).toBe("PAID");
    expect(invoiceStatus({ ...base, total: "0", paid: "0", today: "2026-11-11" })).toBe("EMPTY");
  });
});

describe("parcelas", () => {
  it("centavos exatos, diferença na primeira", () => {
    const p = splitInstallments("100", 3).map((d) => d.toFixed(2));
    expect(p).toEqual(["33.34", "33.33", "33.33"]);
    expect(splitInstallments("1000", 10).every((d) => d.toFixed(2) === "100.00")).toBe(true);
  });
  it("limites", () => {
    expect(() => splitInstallments("10", 0)).toThrow();
    expect(() => splitInstallments("10", 73)).toThrow();
  });
});

describe("dívidas", () => {
  it("juros pela taxa mensal e o restante amortiza", () => {
    const s = suggestSplit("10000", "2", "800");
    expect(s.interest.toFixed(2)).toBe("200.00");
    expect(s.principal.toFixed(2)).toBe("600.00");
  });
  it("sem taxa, tudo amortiza; juros nunca passam do pagamento", () => {
    expect(suggestSplit("500", null, "100").principal.toFixed(2)).toBe("100.00");
    expect(suggestSplit("100000", "5", "100").interest.toFixed(2)).toBe("100.00");
  });
  it("saldo devedor não fica negativo", () => {
    expect(debtBalance("1000", ["600", "300"]).toFixed(2)).toBe("100.00");
    expect(debtBalance("1000", ["1200"]).toFixed(2)).toBe("0.00");
  });
  it("próximo vencimento", () => {
    expect(nextDueDate("2026-11-27", 10)).toBe("2026-12-10");
    expect(nextDueDate("2026-11-05", 10)).toBe("2026-11-10");
  });
});

describe("nome da fatura pelo vencimento", () => {
  it("fecha 28/11 e vence 05/12 → fatura de dezembro", async () => {
    const { invoiceDueMonth, invoiceLabel } = await import("@/modules/cards/domain/cycle");
    expect(invoiceDueMonth("2026-11", 28, 5)).toBe("2026-12");
    expect(invoiceLabel("2026-11", 28, 5)).toBe("dezembro de 2026");
    expect(invoiceDueMonth("2026-11", 3, 10)).toBe("2026-11");
  });
});

describe("cronograma de parcelas de dívida", () => {
  it("marca pagas, atrasadas, próxima e a vencer", async () => {
    const { installmentSchedule } = await import("@/modules/debts/domain/debt");
    const s = installmentSchedule({ totalInstallments: 4, installmentAmount: null, originalAmount: "400", firstDueDate: "2026-10-31", dueDay: 31, startDate: "2026-10-01", paidInstallmentsStart: 0 }, 1, "2026-12-05");
    expect(s.map((p) => p.due)).toEqual(["2026-10-31", "2026-11-30", "2026-12-31", "2027-01-31"]);
    expect(s.map((p) => p.status)).toEqual(["PAID", "OVERDUE", "NEXT", "UPCOMING"]);
    expect(s[0]!.amount.toFixed(2)).toBe("100.00");
  });
});
