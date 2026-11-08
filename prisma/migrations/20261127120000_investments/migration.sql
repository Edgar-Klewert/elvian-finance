-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TransactionKind" ADD VALUE 'INVESTMENT_OUT';
ALTER TYPE "TransactionKind" ADD VALUE 'INVESTMENT_IN';
ALTER TYPE "TransactionKind" ADD VALUE 'INVESTMENT_INCOME';

-- CreateEnum
CREATE TYPE "Market" AS ENUM ('BR', 'INTL');

-- CreateEnum
CREATE TYPE "AssetCategory" AS ENUM ('STOCK_BR', 'FII', 'ETF_BR', 'BDR', 'OPTION', 'OTHER_EXCHANGE_BR', 'CDB', 'RDB', 'LCI', 'LCA', 'TESOURO_SELIC', 'TESOURO_PREFIXADO', 'TESOURO_IPCA', 'DEBENTURE', 'CRI', 'CRA', 'LC', 'POUPANCA', 'OTHER_FIXED_BR', 'FUND_BR', 'PENSION', 'CRYPTO_BR', 'COE', 'OTHER_BR', 'STOCK_INTL', 'ETF_INTL', 'REIT', 'BOND', 'TREASURY', 'ADR', 'CRYPTO_INTL', 'FUND_INTL', 'OTHER_INTL');

-- CreateEnum
CREATE TYPE "OperationType" AS ENUM ('BUY', 'SELL', 'DIVIDEND', 'JCP', 'INTEREST', 'AMORTIZATION', 'BONUS', 'SPLIT', 'REVERSE_SPLIT', 'FEE');

-- CreateEnum
CREATE TYPE "QuoteKind" AS ENUM ('REALTIME', 'DELAYED', 'CLOSE', 'MANUAL');

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "market" "Market" NOT NULL,
    "category" "AssetCategory" NOT NULL,
    "ticker" TEXT,
    "name" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "country" CHAR(2) NOT NULL,
    "exchange" TEXT,
    "sector" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'MANUAL',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Position" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "brokerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentOperation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "type" "OperationType" NOT NULL,
    "date" DATE NOT NULL,
    "quantity" DECIMAL(28,10),
    "unitPrice" DECIMAL(28,10),
    "amount" DECIMAL(19,4),
    "fees" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "taxes" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "factor" DECIMAL(28,10),
    "fxRate" DECIMAL(28,10),
    "fxSource" TEXT,
    "notes" TEXT,
    "cashTransactionId" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'MANUAL',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestmentOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceQuote" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "price" DECIMAL(28,10) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "kind" "QuoteKind" NOT NULL,
    "source" TEXT NOT NULL,
    "dailyChangePct" DECIMAL(12,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FxRate" (
    "id" TEXT NOT NULL,
    "base" CHAR(3) NOT NULL,
    "quote" CHAR(3) NOT NULL,
    "rate" DECIMAL(28,10) NOT NULL,
    "date" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Asset_userId_market_idx" ON "Asset"("userId", "market");

-- CreateIndex
CREATE INDEX "Asset_userId_ticker_idx" ON "Asset"("userId", "ticker");

-- CreateIndex
CREATE INDEX "Position_userId_idx" ON "Position"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Position_assetId_brokerId_key" ON "Position"("assetId", "brokerId");

-- CreateIndex
CREATE UNIQUE INDEX "InvestmentOperation_cashTransactionId_key" ON "InvestmentOperation"("cashTransactionId");

-- CreateIndex
CREATE INDEX "InvestmentOperation_positionId_date_idx" ON "InvestmentOperation"("positionId", "date");

-- CreateIndex
CREATE INDEX "InvestmentOperation_userId_type_date_idx" ON "InvestmentOperation"("userId", "type", "date");

-- CreateIndex
CREATE INDEX "PriceQuote_assetId_asOf_idx" ON "PriceQuote"("assetId", "asOf");

-- CreateIndex
CREATE INDEX "FxRate_base_quote_date_idx" ON "FxRate"("base", "quote", "date");

-- CreateIndex
CREATE UNIQUE INDEX "FxRate_base_quote_date_source_key" ON "FxRate"("base", "quote", "date", "source");

-- CreateIndex
CREATE INDEX "AssetNote_assetId_idx" ON "AssetNote"("assetId");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_brokerId_fkey" FOREIGN KEY ("brokerId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentOperation" ADD CONSTRAINT "InvestmentOperation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentOperation" ADD CONSTRAINT "InvestmentOperation_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "Position"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentOperation" ADD CONSTRAINT "InvestmentOperation_cashTransactionId_fkey" FOREIGN KEY ("cashTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceQuote" ADD CONSTRAINT "PriceQuote_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetNote" ADD CONSTRAINT "AssetNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetNote" ADD CONSTRAINT "AssetNote_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
