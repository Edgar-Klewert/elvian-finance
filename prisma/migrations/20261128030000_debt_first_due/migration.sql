-- Vencimento da 1ª parcela: base do cronograma de parcelas (pagas, atrasadas e a vencer).
ALTER TABLE "Debt" ADD COLUMN "firstDueDate" DATE;
