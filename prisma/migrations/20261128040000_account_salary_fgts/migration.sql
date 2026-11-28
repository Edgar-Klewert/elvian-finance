-- Novos tipos de conta: conta salário e FGTS.
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'SALARY';
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'FGTS';
