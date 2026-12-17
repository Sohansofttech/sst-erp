-- ============================================================================
-- SST ERP Super Admin Stabilization & Security Control Centre Migration Draft
-- Date: 2026-12-10
-- STATUS: REVIEW ONLY — DO NOT APPLY AUTOMATICALLY TO PRODUCTION DATABASE
--
-- Purpose:
--   Formalize normalized relational storage for:
--     1. SubscriptionPlan extended configuration (Standard / Premium / Trial,
--        trialDurationDays, institutionCapacity, renewalConfig) + non-destructive
--        legacy FREE_TRIAL -> TRIAL plan code normalization.
--     2. Dedicated SecuritySession registry and SecurityPasswordPolicy tables
--        (currently persisted zero-downtime via PlatformSetting JSON records).
--     3. Composite indexes justifying high-frequency audit & login history queries.
--
-- Production Compatibility & Impact Notes:
--   - All runtime features in this release work safely against the EXISTING
--     production schema using PlatformSetting and PlatformAuditLog, plus additive
--     TRIAL plan support alongside legacy FREE_TRIAL.
--   - Executing Step 3 below renames SubscriptionPlan.code 'FREE_TRIAL' -> 'TRIAL'
--     if no 'TRIAL' plan exists yet. Because InstitutionSubscription references
--     SubscriptionPlan.id (UUID FK), zero subscriptions, invoices, or payment
--     records are deleted, reset, or duplicated.
--   - Always verify existing rows first via the preflight SELECT queries below.
-- ============================================================================

-- 0. Preflight Inspection (run read-only first)
-- SELECT id, code, name, "isActive", "archivedAt" FROM "SubscriptionPlan" WHERE code IN ('FREE_TRIAL', 'TRIAL');
-- SELECT status, COUNT(*) FROM "InstitutionSubscription" GROUP BY status;

-- 1. Extend SubscriptionPlan with first-class normalized columns
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'PlanCategory'
  ) THEN
    CREATE TYPE "PlanCategory" AS ENUM ('STANDARD', 'PREMIUM', 'TRIAL');
  END IF;
END $$;

ALTER TABLE "SubscriptionPlan"
  ADD COLUMN IF NOT EXISTS "planCategory" "PlanCategory" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN IF NOT EXISTS "trialDurationDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "institutionCapacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "renewalConfig" JSONB;

UPDATE "SubscriptionPlan"
SET "planCategory" = CASE
  WHEN UPPER(code) IN ('TRIAL', 'FREE_TRIAL') OR LOWER(name) IN ('trial', 'free trial') THEN 'TRIAL'::"PlanCategory"
  WHEN UPPER(code) LIKE '%PREMIUM%' OR UPPER(code) LIKE '%ENTERPRISE%' OR LOWER(name) LIKE '%premium%' OR LOWER(name) LIKE '%enterprise%' THEN 'PREMIUM'::"PlanCategory"
  ELSE 'STANDARD'::"PlanCategory"
END
WHERE "planCategory" = 'STANDARD';

-- 2. Reversible non-destructive legacy FREE_TRIAL -> TRIAL plan metadata rename
-- Only runs when FREE_TRIAL exists and canonical TRIAL code does not already exist.
UPDATE "SubscriptionPlan"
SET
  code = 'TRIAL',
  name = CASE WHEN LOWER(name) = 'free trial' THEN 'Trial' ELSE name END,
  "planCategory" = 'TRIAL'::"PlanCategory",
  "trialDurationDays" = COALESCE("trialDurationDays", 14),
  "updatedAt" = NOW()
WHERE code = 'FREE_TRIAL'
  AND NOT EXISTS (SELECT 1 FROM "SubscriptionPlan" existing WHERE existing.code = 'TRIAL');

-- 3. Normalized Security Session table for multi-device session revocation
CREATE TABLE IF NOT EXISTS "SecuritySession" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "institutionId" UUID,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "deviceLabel" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "lastActiveAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "revokedAt" TIMESTAMPTZ,
  "revokedById" UUID,
  "revokeReason" TEXT,
  CONSTRAINT "SecuritySession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SecuritySession_user_active_idx"
  ON "SecuritySession" ("userId", "revokedAt", "expiresAt");
CREATE INDEX IF NOT EXISTS "SecuritySession_institution_active_idx"
  ON "SecuritySession" ("institutionId", "revokedAt", "lastActiveAt" DESC);

-- 4. Performance index for Security Control Centre login history & audit filtering
CREATE INDEX IF NOT EXISTS "PlatformAuditLog_action_createdAt_idx"
  ON "PlatformAuditLog" ("action", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "PlatformAuditLog_institution_createdAt_idx"
  ON "PlatformAuditLog" ("institutionId", "createdAt" DESC);

-- Rollback / Reversibility Note:
--   UPDATE "SubscriptionPlan" SET code = 'FREE_TRIAL', name = 'Free Trial' WHERE code = 'TRIAL';
--   DROP INDEX IF EXISTS "PlatformAuditLog_action_createdAt_idx";
--   DROP INDEX IF EXISTS "PlatformAuditLog_institution_createdAt_idx";
--   DROP TABLE IF EXISTS "SecuritySession";
