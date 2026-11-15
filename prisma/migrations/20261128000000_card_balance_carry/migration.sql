-- Saldo de fatura não pago levado para a fatura seguinte: entra na fatura, mas não é despesa nova.
ALTER TABLE "CardPurchase" ADD COLUMN "isBalanceCarry" BOOLEAN NOT NULL DEFAULT false;

-- Observação do pagamento (ex.: "valor levado para a fatura seguinte", "data presumida").
ALTER TABLE "InvoicePayment" ADD COLUMN "note" VARCHAR(300);

-- Pagamento antecipado (feito antes do fechamento). NULL = deduz pela data e pelo dia de fechamento do cartão.
ALTER TABLE "InvoicePayment" ADD COLUMN "isAdvance" BOOLEAN;
