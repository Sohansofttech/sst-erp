-- Align live PostgreSQL tables with Prisma schema optional institutionSnapshot columns.
-- Safe and idempotent: preserves all existing rows and allows prior deployments to run unmodified.

ALTER TABLE "InstitutionSubscription"
  ADD COLUMN IF NOT EXISTS "institutionSnapshot" JSONB;

ALTER TABLE "Invoice"
  ADD COLUMN IF NOT EXISTS "institutionSnapshot" JSONB;
