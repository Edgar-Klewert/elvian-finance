-- Separa bancos (contas) de corretoras (custódia de investimentos).
-- O mesmo nome pode existir como banco e como corretora (ex.: "BTG Pactual").

-- DropIndex
DROP INDEX "Institution_userId_name_key";

-- Dados legados (tipo BOTH):
-- 1) com contas e posições → vira banco e ganha uma corretora própria com as posições
INSERT INTO "Institution" ("id", "userId", "name", "kind", "color", "createdAt", "updatedAt")
SELECT 'mig' || substr(md5(i."id" || 'broker'), 1, 22), i."userId", i."name", 'BROKER', i."color", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Institution" i
WHERE i."kind" = 'BOTH'
  AND EXISTS (SELECT 1 FROM "Account" a WHERE a."institutionId" = i."id")
  AND EXISTS (SELECT 1 FROM "Position" p WHERE p."brokerId" = i."id");

UPDATE "Position" p
SET "brokerId" = 'mig' || substr(md5(p."brokerId" || 'broker'), 1, 22)
FROM "Institution" i
WHERE p."brokerId" = i."id" AND i."kind" = 'BOTH'
  AND EXISTS (SELECT 1 FROM "Account" a WHERE a."institutionId" = i."id");

-- 2) só com posições → corretora
UPDATE "Institution" i SET "kind" = 'BROKER'
WHERE i."kind" = 'BOTH'
  AND EXISTS (SELECT 1 FROM "Position" p WHERE p."brokerId" = i."id")
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."institutionId" = i."id");

-- 3) demais → banco
UPDATE "Institution" SET "kind" = 'BANK' WHERE "kind" = 'BOTH';

-- 4) bancos que eram usados como custódia (BANK com posições) também ganham corretora própria
INSERT INTO "Institution" ("id", "userId", "name", "kind", "color", "createdAt", "updatedAt")
SELECT 'mig' || substr(md5(i."id" || 'broker'), 1, 22), i."userId", i."name", 'BROKER', i."color", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Institution" i
WHERE i."kind" = 'BANK'
  AND EXISTS (SELECT 1 FROM "Position" p WHERE p."brokerId" = i."id")
ON CONFLICT DO NOTHING;

UPDATE "Position" p
SET "brokerId" = 'mig' || substr(md5(p."brokerId" || 'broker'), 1, 22)
FROM "Institution" i
WHERE p."brokerId" = i."id" AND i."kind" = 'BANK';

-- CreateIndex
CREATE UNIQUE INDEX "Institution_userId_kind_name_key" ON "Institution"("userId", "kind", "name");
