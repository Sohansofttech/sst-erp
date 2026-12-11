-- Admission metadata is already read and written by the application. Keep it
-- in the declared schema so these operations do not silently lose data.
-- The active Prisma migration history does not create this table, so fail
-- before making any changes when a database has not been provisioned with it.
DO $$
DECLARE
  duplicate_groups BIGINT;
BEGIN
  IF to_regclass('admission_applications') IS NULL THEN
    RAISE EXCEPTION
      'Cannot apply institution admin integrity fixes: admission_applications is missing. Provision the approved application schema before retrying.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name = 'admission_applications'
      AND table_type = 'BASE TABLE'
  ) THEN
    RAISE EXCEPTION
      'Cannot apply institution admin integrity fixes: admission_applications is not a base table in the current schema.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'admission_applications'
      AND column_name = 'institutionId'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'admission_applications'
      AND column_name = 'academicYearId'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'admission_applications'
      AND column_name = 'email'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'admission_applications'
      AND column_name = 'status'
  ) THEN
    RAISE EXCEPTION
      'Cannot apply institution admin integrity fixes: admission_applications is missing required institution, academic year, email, or status columns.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'admission_applications'
      AND (
        (column_name IN ('documentsJson', 'guardianOccupation', 'remarks') AND data_type <> 'text')
        OR (column_name = 'reviewedByUserId' AND data_type <> 'uuid')
        OR (column_name = 'reviewedAt' AND (data_type <> 'timestamp without time zone' OR datetime_precision <> 3))
      )
  ) THEN
    RAISE EXCEPTION
      'Cannot apply institution admin integrity fixes: one or more existing admission metadata columns have types that differ from prisma/schema.prisma. Reconcile the schema explicitly before retrying.';
  END IF;

  SELECT COUNT(*) INTO duplicate_groups
  FROM (
    SELECT 1
    FROM admission_applications
    WHERE status NOT IN ('REJECTED', 'CANCELLED')
    GROUP BY "institutionId", "academicYearId", lower(btrim(email))
    HAVING COUNT(*) > 1
  ) duplicates;

  IF duplicate_groups > 0 THEN
    RAISE EXCEPTION
      'Cannot create admission email uniqueness index: % duplicate active institution/year/email groups exist. Review and resolve those records before retrying; this migration does not alter application data.',
      duplicate_groups;
  END IF;
END $$;

ALTER TABLE admission_applications
  ADD COLUMN IF NOT EXISTS "documentsJson" TEXT,
  ADD COLUMN IF NOT EXISTS "guardianOccupation" TEXT,
  ADD COLUMN IF NOT EXISTS remarks TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedByUserId" UUID,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);

-- Rejected and cancelled applications may be resubmitted. All other statuses
-- reserve the normalized email for that institution and academic year.
CREATE UNIQUE INDEX IF NOT EXISTS admission_applications_active_email_year_key
  ON admission_applications ("institutionId", "academicYearId", lower(btrim(email)))
  WHERE status NOT IN ('REJECTED', 'CANCELLED');
