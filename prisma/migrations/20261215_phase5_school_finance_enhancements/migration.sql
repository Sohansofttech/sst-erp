-- Phase 5: School Finance Enhancements
-- Instalment tracking & late-fee accrual on fee_invoices,
-- Receipt cancellation & reprint audit columns on fee_receipts.
-- Purely additive migration; safe to re-run with IF NOT EXISTS guards.
-- Note: cancelledByUserId and lastReprintedByUserId use TEXT to match live users.id.

ALTER TABLE "fee_invoices"
  ADD COLUMN IF NOT EXISTS "instalmentNumber" INTEGER,
  ADD COLUMN IF NOT EXISTS "instalmentLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "lateFeeApplied" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lateFeeCalculatedAt" TIMESTAMP(3);

ALTER TABLE "fee_receipts"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ISSUED',
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelledByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT,
  ADD COLUMN IF NOT EXISTS "reprintCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastReprintedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastReprintedByUserId" TEXT;
