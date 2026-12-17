-- Draft only. This migration adds institution snapshots and nullable links for
-- retained platform subscription and invoice history. Review live constraints
-- and take a restorable backup before an owner applies it.

BEGIN;

DO $preflight$
DECLARE
  expected RECORD;
  constraint_count INTEGER;
BEGIN
  IF to_regclass('public."Institution"') IS NULL
     OR to_regclass('public."InstitutionSubscription"') IS NULL
     OR to_regclass('public."SubscriptionEvent"') IS NULL
     OR to_regclass('public."Invoice"') IS NULL
     OR to_regclass('public."Payment"') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: required platform institution and billing tables are missing';
  END IF;

  FOR expected IN
    SELECT * FROM (VALUES
      ('InstitutionSubscription', 'institutionId'),
      ('Invoice', 'institutionId')
    ) AS required_columns(table_name, column_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_attribute AS column_info
       WHERE column_info.attrelid = to_regclass(format('public.%I', expected.table_name))
         AND column_info.attname = expected.column_name
         AND column_info.atttypid = 'uuid'::regtype
         AND column_info.attnum > 0
         AND NOT column_info.attisdropped
    ) THEN
      RAISE EXCEPTION 'Preflight failed: public.%.% must exist with type uuid', expected.table_name, expected.column_name;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
     WHERE attrelid = 'public."Institution"'::regclass
       AND attname = 'id' AND atttypid = 'uuid'::regtype
       AND attnum > 0 AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Preflight failed: public."Institution".id must be uuid';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM (VALUES
        ('InstitutionSubscription', 'institutionSnapshot'),
        ('Invoice', 'institutionSnapshot')
      ) AS snapshot_columns(table_name, column_name)
      JOIN pg_attribute AS column_info
        ON column_info.attrelid = to_regclass(format('public.%I', snapshot_columns.table_name))
       AND column_info.attname = snapshot_columns.column_name
       AND column_info.attnum > 0
       AND NOT column_info.attisdropped
     WHERE column_info.atttypid <> 'jsonb'::regtype
  ) THEN
    RAISE EXCEPTION 'Preflight failed: an institutionSnapshot column exists with a type other than jsonb';
  END IF;

  FOR expected IN
    SELECT * FROM (VALUES
      ('InstitutionSubscription', 'InstitutionSubscription_institutionId_fkey'),
      ('Invoice', 'Invoice_institutionId_fkey')
    ) AS required_foreign_keys(table_name, constraint_name)
  LOOP
    SELECT count(*) INTO constraint_count
      FROM pg_constraint
     WHERE conname = expected.constraint_name;
    IF constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: expected exactly one constraint named %, found %', expected.constraint_name, constraint_count;
    END IF;

    SELECT count(*) INTO constraint_count
      FROM pg_constraint AS constraint_info
      JOIN pg_attribute AS source_column
        ON source_column.attrelid = constraint_info.conrelid
       AND source_column.attnum = constraint_info.conkey[1]
      JOIN pg_attribute AS target_column
        ON target_column.attrelid = constraint_info.confrelid
       AND target_column.attnum = constraint_info.confkey[1]
     WHERE constraint_info.conname = expected.constraint_name
       AND constraint_info.contype = 'f'
       AND constraint_info.conrelid = to_regclass(format('public.%I', expected.table_name))
       AND constraint_info.confrelid = 'public."Institution"'::regclass
       AND array_length(constraint_info.conkey, 1) = 1
       AND array_length(constraint_info.confkey, 1) = 1
       AND source_column.attname = 'institutionId'
       AND target_column.attname = 'id'
       AND constraint_info.confdeltype IN ('r', 'n')
       AND constraint_info.confupdtype = 'c';
    IF constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: constraint % does not match the reviewed institutionId -> Institution(id) mapping/actions', expected.constraint_name;
    END IF;
  END LOOP;
END;
$preflight$;

ALTER TABLE public."InstitutionSubscription"
  ADD COLUMN IF NOT EXISTS "institutionSnapshot" JSONB;

ALTER TABLE public."Invoice"
  ADD COLUMN IF NOT EXISTS "institutionSnapshot" JSONB;

-- Backfill snapshots without replacing existing snapshot values or touching
-- subscription events, invoice rows, payments, or audit payloads.
UPDATE public."InstitutionSubscription" AS subscription
   SET "institutionSnapshot" =
       CASE
         WHEN subscription."institutionSnapshot" IS NULL THEN
           jsonb_build_object(
             'id', institution.id::text,
             'name', institution.name,
             'code', institution.code,
             'status', institution.status::text
           )
         WHEN jsonb_typeof(subscription."institutionSnapshot") = 'object' THEN
           subscription."institutionSnapshot" ||
           jsonb_build_object(
             'id', COALESCE(NULLIF(subscription."institutionSnapshot"->>'id', ''), institution.id::text),
             'name', COALESCE(NULLIF(subscription."institutionSnapshot"->>'name', ''), institution.name),
             'code', COALESCE(NULLIF(subscription."institutionSnapshot"->>'code', ''), institution.code),
             'status', COALESCE(NULLIF(subscription."institutionSnapshot"->>'status', ''), institution.status::text)
           )
         ELSE
           jsonb_build_object(
             'priorSnapshot', subscription."institutionSnapshot",
             'id', institution.id::text,
             'name', institution.name,
             'code', institution.code,
             'status', institution.status::text
           )
       END
  FROM public."Institution" AS institution
 WHERE subscription."institutionId" = institution.id;

UPDATE public."Invoice" AS invoice
   SET "institutionSnapshot" =
       CASE
         WHEN invoice."institutionSnapshot" IS NULL THEN
           jsonb_build_object(
             'id', institution.id::text,
             'name', institution.name,
             'code', institution.code,
             'status', institution.status::text
           )
         WHEN jsonb_typeof(invoice."institutionSnapshot") = 'object' THEN
           invoice."institutionSnapshot" ||
           jsonb_build_object(
             'id', COALESCE(NULLIF(invoice."institutionSnapshot"->>'id', ''), institution.id::text),
             'name', COALESCE(NULLIF(invoice."institutionSnapshot"->>'name', ''), institution.name),
             'code', COALESCE(NULLIF(invoice."institutionSnapshot"->>'code', ''), institution.code),
             'status', COALESCE(NULLIF(invoice."institutionSnapshot"->>'status', ''), institution.status::text)
           )
         ELSE
           jsonb_build_object(
             'priorSnapshot', invoice."institutionSnapshot",
             'id', institution.id::text,
             'name', institution.name,
             'code', institution.code,
             'status', institution.status::text
           )
       END
  FROM public."Institution" AS institution
 WHERE invoice."institutionId" = institution.id;

ALTER TABLE public."InstitutionSubscription"
  ALTER COLUMN "institutionId" DROP NOT NULL;

ALTER TABLE public."Invoice"
  ALTER COLUMN "institutionId" DROP NOT NULL;

DO $replace_restrict_fks$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public."InstitutionSubscription"'::regclass
       AND conname = 'InstitutionSubscription_institutionId_fkey'
       AND confdeltype = 'r'
  ) THEN
    ALTER TABLE public."InstitutionSubscription"
      DROP CONSTRAINT "InstitutionSubscription_institutionId_fkey";
    ALTER TABLE public."InstitutionSubscription"
      ADD CONSTRAINT "InstitutionSubscription_institutionId_fkey"
      FOREIGN KEY ("institutionId")
      REFERENCES public."Institution" (id)
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public."Invoice"'::regclass
       AND conname = 'Invoice_institutionId_fkey'
       AND confdeltype = 'r'
  ) THEN
    ALTER TABLE public."Invoice"
      DROP CONSTRAINT "Invoice_institutionId_fkey";
    ALTER TABLE public."Invoice"
      ADD CONSTRAINT "Invoice_institutionId_fkey"
      FOREIGN KEY ("institutionId")
      REFERENCES public."Institution" (id)
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END;
$replace_restrict_fks$;

COMMIT;
