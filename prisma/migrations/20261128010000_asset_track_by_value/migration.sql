-- Ativo acompanhado pelo valor (aplicado e atual), sem quantidade de cotas: ex. ações fracionárias compradas por valor em dólar.
ALTER TABLE "Asset" ADD COLUMN "trackByValue" BOOLEAN NOT NULL DEFAULT false;
