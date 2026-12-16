-- Rollback for Phase 5: drops only columns added by 20261215_phase5_school_finance_enhancements.

BEGIN;

ALTER TABLE "fee_receipts"
  DROP COLUMN IF EXISTS "lastReprintedByUserId",
  DROP COLUMN IF EXISTS "lastReprintedAt",
  DROP COLUMN IF EXISTS "reprintCount",
  DROP COLUMN IF EXISTS "cancellationReason",
  DROP COLUMN IF EXISTS "cancelledByUserId",
  DROP COLUMN IF EXISTS "cancelledAt",
  DROP COLUMN IF EXISTS "status";

ALTER TABLE "fee_invoices"
  DROP COLUMN IF EXISTS "lateFeeCalculatedAt",
  DROP COLUMN IF EXISTS "lateFeeApplied",
  DROP COLUMN IF EXISTS "instalmentLabel",
  DROP COLUMN IF EXISTS "instalmentNumber";

COMMIT;
