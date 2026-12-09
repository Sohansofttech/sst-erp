-- Forward-only, idempotent SQL migration for Accountant Fee Entry, Receipt Configuration,
-- Per-Period Receipt Sequences, Deduplicated Signature Assets, Hierarchical Daily Cashier
-- Settlements (+ Post-Close Adjustments), and Notification Delivery Logs.
--
-- LIVE POSTGRESQL / PRISMA COMPATIBILITY NOTES:
--   Live identifier columns on `institutions(id)`, `users(id)`, `students(id)`,
--   `academic_years(id)`, `fee_invoices(id)`, `fee_payments(id)`, and `fee_receipts(id)`
--   are PostgreSQL `TEXT`, and existing rows contain non-UUID identifiers such as
--   `"ay_demo_2025_26"`, `"pay_sem5_part1"`, and `"inst_apex"`.
--   All new columns and FKs referencing these tables use `TEXT` in PostgreSQL SQL (and no
--   `::uuid` casts) so foreign-key creation and runtime `@prisma/adapter-pg` queries work safely.
--
-- Do NOT execute automatically without approval. No destructive DDL or automatic data backfill.

-- 1. Institution-configurable Fee Heads (particulars)
CREATE TABLE IF NOT EXISTS "fee_heads" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "defaultAmountPaise" BIGINT NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_heads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fee_heads_defaultAmountPaise_non_negative" CHECK ("defaultAmountPaise" >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "fee_heads_institutionId_code_key"
    ON "fee_heads" ("institutionId", "code");

CREATE INDEX IF NOT EXISTS "fee_heads_institutionId_isActive_sortOrder_idx"
    ON "fee_heads" ("institutionId", "isActive", "sortOrder");

DO $$ BEGIN
    ALTER TABLE "fee_heads"
        ADD CONSTRAINT "fee_heads_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "fee_heads"
        ADD CONSTRAINT "fee_heads_createdByUserId_fkey"
        FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Deduplicated institution-scoped signature assets
--    `fee_signature_assets_id_institutionId_key` enables composite tenant-scoped FKs from
--    fee_receipt_configs, fee_payments, and fee_receipts.
CREATE TABLE IF NOT EXISTS "fee_signature_assets" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "uploadedByUserId" TEXT,
    "label" TEXT,
    "mimeType" TEXT NOT NULL DEFAULT 'image/png',
    "byteLength" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL DEFAULT 'DB_DEDUPLICATED',
    "storageKey" TEXT,
    "imageBase64" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_signature_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fee_signature_assets_byteLength_positive" CHECK ("byteLength" > 0 AND "byteLength" <= 131072),
    CONSTRAINT "fee_signature_assets_mimeType_valid" CHECK ("mimeType" IN ('image/png', 'image/jpeg'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "fee_signature_assets_institutionId_sha256_key"
    ON "fee_signature_assets" ("institutionId", "sha256");

CREATE UNIQUE INDEX IF NOT EXISTS "fee_signature_assets_id_institutionId_key"
    ON "fee_signature_assets" ("id", "institutionId");

CREATE INDEX IF NOT EXISTS "fee_signature_assets_institutionId_isActive_idx"
    ON "fee_signature_assets" ("institutionId", "isActive");

DO $$ BEGIN
    ALTER TABLE "fee_signature_assets"
        ADD CONSTRAINT "fee_signature_assets_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "fee_signature_assets"
        ADD CONSTRAINT "fee_signature_assets_uploadedByUserId_fkey"
        FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Per-institution Fee Receipt Template & Numbering Policy (sequence counter lives in fee_receipt_sequences)
CREATE TABLE IF NOT EXISTS "fee_receipt_configs" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "receiptPrefix" TEXT NOT NULL DEFAULT 'REC',
    "includeAcademicYearInNumber" BOOLEAN NOT NULL DEFAULT true,
    "sequencePadding" INTEGER NOT NULL DEFAULT 6,
    "resetPerAcademicPeriod" BOOLEAN NOT NULL DEFAULT false,
    "defaultCopyMode" TEXT NOT NULL DEFAULT 'DUAL',
    "receiptHeading" TEXT NOT NULL DEFAULT 'Academic Fee',
    "headerSubtitle" TEXT,
    "copyLabelPrimary" TEXT NOT NULL DEFAULT 'COLLEGE COPY',
    "copyLabelSecondary" TEXT NOT NULL DEFAULT 'STUDENT COPY',
    "singleCopyTopLabel" TEXT NOT NULL DEFAULT 'STUDENT DUPLICATE COPY',
    "jurisdictionText" TEXT,
    "legalExemptionNote" TEXT,
    "computerGeneratedNote" TEXT,
    "signatoryLabel" TEXT,
    "showGeneratedBy" BOOLEAN NOT NULL DEFAULT true,
    "showWatermark" BOOLEAN NOT NULL DEFAULT true,
    "defaultSignatureAssetId" TEXT,
    "authorizedSignatureUpdatedAt" TIMESTAMP(3),
    "authorizedSignatureUpdatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_receipt_configs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fee_receipt_configs_sequencePadding_range" CHECK ("sequencePadding" BETWEEN 4 AND 10),
    CONSTRAINT "fee_receipt_configs_copyMode_valid" CHECK ("defaultCopyMode" IN ('SINGLE', 'DUAL'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "fee_receipt_configs_institutionId_key"
    ON "fee_receipt_configs" ("institutionId");

DO $$ BEGIN
    ALTER TABLE "fee_receipt_configs"
        ADD CONSTRAINT "fee_receipt_configs_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "fee_receipt_configs"
        ADD CONSTRAINT "fee_receipt_configs_defaultSignatureAssetId_institutionId_fkey"
        FOREIGN KEY ("defaultSignatureAssetId", "institutionId") REFERENCES "fee_signature_assets"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "fee_receipt_configs"
        ADD CONSTRAINT "fee_receipt_configs_authorizedSignatureUpdatedById_fkey"
        FOREIGN KEY ("authorizedSignatureUpdatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. Dedicated per-institution, per-period receipt sequences
--    Service protocol inside db.$transaction:
--      (a) lockFeeInvoiceForUpdate FIRST (consistent lock order)
--      (b) INSERT INTO "fee_receipt_sequences" ... ON CONFLICT ("institutionId", "periodKey") DO NOTHING
--      (c) SELECT ... FROM "fee_receipt_sequences" WHERE "institutionId" = $1 AND "periodKey" = $2 FOR UPDATE
--      (d) Increment "nextSequence" + insert FeeReceipt (UNIQUE("institutionId", "receiptNumber"))
--    Backdated receipts use their own periodKey without ever resetting another period's counter.
CREATE TABLE IF NOT EXISTS "fee_receipt_sequences" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "nextSequence" INTEGER NOT NULL DEFAULT 1,
    "lastAllocatedNumber" TEXT,
    "lastAllocatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_receipt_sequences_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fee_receipt_sequences_nextSequence_positive" CHECK ("nextSequence" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "fee_receipt_sequences_institutionId_periodKey_key"
    ON "fee_receipt_sequences" ("institutionId", "periodKey");

DO $$ BEGIN
    ALTER TABLE "fee_receipt_sequences"
        ADD CONSTRAINT "fee_receipt_sequences_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Additive unique tenant keys on existing fee_payments and fee_receipts
--    Safe because `id` is already the PRIMARY KEY on both tables; needed before composite FKs below.
CREATE UNIQUE INDEX IF NOT EXISTS "fee_payments_id_institutionId_key"
    ON "fee_payments" ("id", "institutionId");

CREATE UNIQUE INDEX IF NOT EXISTS "fee_receipts_id_institutionId_key"
    ON "fee_receipts" ("id", "institutionId");

-- 6. Hierarchical Daily Cashier Settlement (immutable EOD register snapshot)
--    Supports one closure per (institutionId, businessDate, cashierUserId) for 'CASHIER'
--    and one aggregate institution closure (scopeKey = 'INSTITUTION') for 'INSTITUTION'.
CREATE TABLE IF NOT EXISTS "cashier_daily_settlements" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "settlementScope" TEXT NOT NULL DEFAULT 'INSTITUTION',
    "scopeKey" TEXT NOT NULL DEFAULT 'INSTITUTION',
    "cashierUserId" TEXT,
    "cashierName" TEXT NOT NULL,
    "submittedByUserId" TEXT,
    "cashCollectedPaise" BIGINT NOT NULL DEFAULT 0,
    "upiCollectedPaise" BIGINT NOT NULL DEFAULT 0,
    "neftCollectedPaise" BIGINT NOT NULL DEFAULT 0,
    "cardCollectedPaise" BIGINT NOT NULL DEFAULT 0,
    "otherCollectedPaise" BIGINT NOT NULL DEFAULT 0,
    "refundsTotalPaise" BIGINT NOT NULL DEFAULT 0,
    "cashRefundsPaise" BIGINT NOT NULL DEFAULT 0,
    "expectedDrawerCashPaise" BIGINT NOT NULL DEFAULT 0,
    "netCollectedPaise" BIGINT NOT NULL DEFAULT 0,
    "physicalCashPaise" BIGINT NOT NULL DEFAULT 0,
    "discrepancyPaise" BIGINT NOT NULL DEFAULT 0,
    "transactionCount" INTEGER NOT NULL DEFAULT 0,
    "pendingCount" INTEGER NOT NULL DEFAULT 0,
    "pendingAmountPaise" BIGINT NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "unverifiedCount" INTEGER NOT NULL DEFAULT 0,
    "unverifiedAmountPaise" BIGINT NOT NULL DEFAULT 0,
    "reconciledCashierCount" INTEGER,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CLOSED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cashier_daily_settlements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cashier_daily_settlements_businessDate_format" CHECK ("businessDate" ~ '^\d{4}-\d{2}-\d{2}$'),
    CONSTRAINT "cashier_daily_settlements_scope_key_consistency" CHECK (
        ("settlementScope" = 'INSTITUTION' AND "scopeKey" = 'INSTITUTION')
        OR ("settlementScope" = 'CASHIER' AND "cashierUserId" IS NOT NULL AND "scopeKey" = "cashierUserId")
    ),
    CONSTRAINT "cashier_daily_settlements_status_valid" CHECK ("status" IN ('CLOSED')),
    CONSTRAINT "cashier_daily_settlements_non_negative" CHECK (
        "cashCollectedPaise" >= 0 AND
        "upiCollectedPaise" >= 0 AND
        "neftCollectedPaise" >= 0 AND
        "cardCollectedPaise" >= 0 AND
        "otherCollectedPaise" >= 0 AND
        "refundsTotalPaise" >= 0 AND
        "cashRefundsPaise" >= 0 AND
        "physicalCashPaise" >= 0 AND
        "pendingAmountPaise" >= 0 AND
        "unverifiedAmountPaise" >= 0 AND
        "transactionCount" >= 0 AND
        "pendingCount" >= 0 AND
        "failedCount" >= 0 AND
        "unverifiedCount" >= 0
    ),
    CONSTRAINT "cashier_daily_settlements_drawer_math" CHECK (
        "expectedDrawerCashPaise" = ("cashCollectedPaise" - "cashRefundsPaise")
        AND "discrepancyPaise" = ("physicalCashPaise" - "expectedDrawerCashPaise")
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "cashier_daily_settlements_institutionId_businessDate_scopeKey_key"
    ON "cashier_daily_settlements" ("institutionId", "businessDate", "scopeKey");

CREATE UNIQUE INDEX IF NOT EXISTS "cashier_daily_settlements_id_institutionId_key"
    ON "cashier_daily_settlements" ("id", "institutionId");

CREATE INDEX IF NOT EXISTS "cashier_daily_settlements_institutionId_settlementScope_businessDate_idx"
    ON "cashier_daily_settlements" ("institutionId", "settlementScope", "businessDate");

CREATE INDEX IF NOT EXISTS "cashier_daily_settlements_institutionId_submittedAt_idx"
    ON "cashier_daily_settlements" ("institutionId", "submittedAt");

DO $$ BEGIN
    ALTER TABLE "cashier_daily_settlements"
        ADD CONSTRAINT "cashier_daily_settlements_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "cashier_daily_settlements"
        ADD CONSTRAINT "cashier_daily_settlements_cashierUserId_fkey"
        FOREIGN KEY ("cashierUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "cashier_daily_settlements"
        ADD CONSTRAINT "cashier_daily_settlements_submittedByUserId_fkey"
        FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Closed-settlement immutability guard at the PostgreSQL trigger layer
CREATE OR REPLACE FUNCTION "prevent_closed_cashier_settlement_mutation"()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD."status" = 'CLOSED' THEN
        RAISE EXCEPTION 'Closed cashier_daily_settlements records are immutable and cannot be modified or deleted.';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "cashier_daily_settlements_immutable_guard" ON "cashier_daily_settlements";
CREATE TRIGGER "cashier_daily_settlements_immutable_guard"
    BEFORE UPDATE OR DELETE ON "cashier_daily_settlements"
    FOR EACH ROW
    EXECUTE FUNCTION "prevent_closed_cashier_settlement_mutation"();

-- 7. Append-only Post-Close Settlement Adjustments (for auditable post-close corrections)
CREATE TABLE IF NOT EXISTS "cashier_settlement_adjustments" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "adjustmentType" TEXT NOT NULL,
    "deltaAmountPaise" BIGINT NOT NULL,
    "relatedPaymentId" TEXT,
    "reason" TEXT NOT NULL,
    "recordedByUserId" TEXT,
    "recordedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cashier_settlement_adjustments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cashier_settlement_adjustments_businessDate_format" CHECK ("businessDate" ~ '^\d{4}-\d{2}-\d{2}$'),
    CONSTRAINT "cashier_settlement_adjustments_type_valid" CHECK (
        "adjustmentType" IN (
            'POST_CLOSE_PAYMENT',
            'POST_CLOSE_REFUND',
            'CASH_VARIANCE_EXPLANATION',
            'RECONCILIATION_CORRECTION'
        )
    )
);

CREATE INDEX IF NOT EXISTS "cashier_settlement_adjustments_institutionId_businessDate_createdAt_idx"
    ON "cashier_settlement_adjustments" ("institutionId", "businessDate", "createdAt");

CREATE INDEX IF NOT EXISTS "cashier_settlement_adjustments_settlementId_institutionId_idx"
    ON "cashier_settlement_adjustments" ("settlementId", "institutionId");

DO $$ BEGIN
    ALTER TABLE "cashier_settlement_adjustments"
        ADD CONSTRAINT "cashier_settlement_adjustments_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "cashier_settlement_adjustments"
        ADD CONSTRAINT "cashier_settlement_adjustments_settlementId_institutionId_fkey"
        FOREIGN KEY ("settlementId", "institutionId") REFERENCES "cashier_daily_settlements"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "cashier_settlement_adjustments"
        ADD CONSTRAINT "cashier_settlement_adjustments_relatedPaymentId_institutionId_fkey"
        FOREIGN KEY ("relatedPaymentId", "institutionId") REFERENCES "fee_payments"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "cashier_settlement_adjustments"
        ADD CONSTRAINT "cashier_settlement_adjustments_recordedByUserId_fkey"
        FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 8. Notification Delivery Logs with composite tenant-scoped FKs to fee_payments & fee_receipts
CREATE TABLE IF NOT EXISTS "notification_delivery_logs" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT,
    "feePaymentId" TEXT,
    "feeReceiptId" TEXT,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "recipientMasked" TEXT,
    "providerName" TEXT,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "creditsUsed" INTEGER NOT NULL DEFAULT 0,
    "triggeredByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_delivery_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notification_delivery_logs_creditsUsed_non_negative" CHECK ("creditsUsed" >= 0)
);

CREATE INDEX IF NOT EXISTS "notification_delivery_logs_institutionId_createdAt_idx"
    ON "notification_delivery_logs" ("institutionId", "createdAt");

CREATE INDEX IF NOT EXISTS "notification_delivery_logs_institutionId_status_channel_idx"
    ON "notification_delivery_logs" ("institutionId", "status", "channel");

CREATE INDEX IF NOT EXISTS "notification_delivery_logs_feePaymentId_institutionId_idx"
    ON "notification_delivery_logs" ("feePaymentId", "institutionId");

CREATE INDEX IF NOT EXISTS "notification_delivery_logs_feeReceiptId_institutionId_idx"
    ON "notification_delivery_logs" ("feeReceiptId", "institutionId");

DO $$ BEGIN
    ALTER TABLE "notification_delivery_logs"
        ADD CONSTRAINT "notification_delivery_logs_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "notification_delivery_logs"
        ADD CONSTRAINT "notification_delivery_logs_studentId_fkey"
        FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "notification_delivery_logs"
        ADD CONSTRAINT "notification_delivery_logs_feePaymentId_institutionId_fkey"
        FOREIGN KEY ("feePaymentId", "institutionId") REFERENCES "fee_payments"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "notification_delivery_logs"
        ADD CONSTRAINT "notification_delivery_logs_feeReceiptId_institutionId_fkey"
        FOREIGN KEY ("feeReceiptId", "institutionId") REFERENCES "fee_receipts"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "notification_delivery_logs"
        ADD CONSTRAINT "notification_delivery_logs_triggeredByUserId_fkey"
        FOREIGN KEY ("triggeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 9. Additive nullable academicYearId on fee_invoices with composite tenant FK -> academic_years(id, institutionId)
ALTER TABLE "fee_invoices"
    ADD COLUMN IF NOT EXISTS "academicYearId" TEXT;

CREATE INDEX IF NOT EXISTS "fee_invoices_institutionId_academicYearId_idx"
    ON "fee_invoices" ("institutionId", "academicYearId");

DO $$ BEGIN
    ALTER TABLE "fee_invoices"
        ADD CONSTRAINT "fee_invoices_academicYearId_institutionId_fkey"
        FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 10. Additive nullable columns on fee_payments with composite tenant FK -> fee_signature_assets(id, institutionId)
ALTER TABLE "fee_payments"
    ADD COLUMN IF NOT EXISTS "paymentDate" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "referenceDate" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "referenceBank" TEXT,
    ADD COLUMN IF NOT EXISTS "paymentSource" TEXT,
    ADD COLUMN IF NOT EXISTS "collectedByUserId" TEXT,
    ADD COLUMN IF NOT EXISTS "collectedByName" TEXT,
    ADD COLUMN IF NOT EXISTS "remarks" TEXT,
    ADD COLUMN IF NOT EXISTS "signatureAssetId" TEXT,
    ADD COLUMN IF NOT EXISTS "particularsJson" JSONB,
    ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "voidedByUserId" TEXT,
    ADD COLUMN IF NOT EXISTS "voidReason" TEXT;

CREATE INDEX IF NOT EXISTS "fee_payments_institutionId_paymentDate_idx"
    ON "fee_payments" ("institutionId", "paymentDate");

CREATE INDEX IF NOT EXISTS "fee_payments_institutionId_status_createdAt_idx"
    ON "fee_payments" ("institutionId", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "fee_payments_institutionId_paymentMethod_createdAt_idx"
    ON "fee_payments" ("institutionId", "paymentMethod", "createdAt");

DO $$ BEGIN
    ALTER TABLE "fee_payments"
        ADD CONSTRAINT "fee_payments_collectedByUserId_fkey"
        FOREIGN KEY ("collectedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "fee_payments"
        ADD CONSTRAINT "fee_payments_voidedByUserId_fkey"
        FOREIGN KEY ("voidedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "fee_payments"
        ADD CONSTRAINT "fee_payments_signatureAssetId_institutionId_fkey"
        FOREIGN KEY ("signatureAssetId", "institutionId") REFERENCES "fee_signature_assets"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 11. Additive nullable snapshot columns on fee_receipts with composite tenant FK -> fee_signature_assets(id, institutionId)
ALTER TABLE "fee_receipts"
    ADD COLUMN IF NOT EXISTS "copyMode" TEXT,
    ADD COLUMN IF NOT EXISTS "generatedByName" TEXT,
    ADD COLUMN IF NOT EXISTS "amountInWords" TEXT,
    ADD COLUMN IF NOT EXISTS "signatureAssetId" TEXT;

DO $$ BEGIN
    ALTER TABLE "fee_receipts"
        ADD CONSTRAINT "fee_receipts_signatureAssetId_institutionId_fkey"
        FOREIGN KEY ("signatureAssetId", "institutionId") REFERENCES "fee_signature_assets"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
