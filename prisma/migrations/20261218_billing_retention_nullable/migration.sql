-- Forward-only billing retention alignment.
-- Makes institution references nullable while preserving the reviewed RESTRICT
-- foreign keys. It does not update or delete billing data.

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $preflight$
DECLARE
  expected RECORD;
  constraint_count INTEGER;
  matching_constraint_count INTEGER;
BEGIN
  IF to_regclass('public."Institution"') IS NULL
     OR to_regclass('public."InstitutionSubscription"') IS NULL
     OR to_regclass('public."Invoice"') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: required public institution and billing tables are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public."Institution"'::regclass
       AND attname = 'id'
       AND atttypid = 'uuid'::regtype
       AND attnum > 0
       AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Preflight failed: public."Institution".id must be UUID';
  END IF;

  FOR expected IN
    SELECT *
      FROM (VALUES
        ('InstitutionSubscription', 'InstitutionSubscription_institutionId_fkey'),
        ('Invoice', 'Invoice_institutionId_fkey')
      ) AS required(table_name, constraint_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_attribute
       WHERE attrelid = to_regclass(format('public.%I', expected.table_name))
         AND attname = 'institutionId'
         AND atttypid = 'uuid'::regtype
         AND attnum > 0
         AND NOT attisdropped
    ) THEN
      RAISE EXCEPTION 'Preflight failed: public.%.institutionId must be UUID', expected.table_name;
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_attribute
       WHERE attrelid = to_regclass(format('public.%I', expected.table_name))
         AND attname = 'institutionSnapshot'
         AND atttypid = 'jsonb'::regtype
         AND attnum > 0
         AND NOT attisdropped
    ) THEN
      RAISE EXCEPTION 'Preflight failed: public.%.institutionSnapshot must exist as JSONB', expected.table_name;
    END IF;

    SELECT count(*)
      INTO constraint_count
      FROM pg_constraint
     WHERE conrelid = to_regclass(format('public.%I', expected.table_name))
       AND conname = expected.constraint_name
       AND contype = 'f';

    IF constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: expected exactly one public.%.% foreign key; found %',
        expected.table_name, expected.constraint_name, constraint_count;
    END IF;

    SELECT count(*)
      INTO matching_constraint_count
      FROM pg_constraint AS fk
      JOIN pg_attribute AS source_column
        ON source_column.attrelid = fk.conrelid
       AND source_column.attname = 'institutionId'
       AND source_column.attnum > 0
       AND NOT source_column.attisdropped
      JOIN pg_attribute AS target_column
        ON target_column.attrelid = fk.confrelid
       AND target_column.attname = 'id'
       AND target_column.attnum > 0
       AND NOT target_column.attisdropped
     WHERE fk.conname = expected.constraint_name
       AND fk.contype = 'f'
       AND fk.conrelid = to_regclass(format('public.%I', expected.table_name))
       AND fk.confrelid = 'public."Institution"'::regclass
       AND array_length(fk.conkey, 1) = 1
       AND array_length(fk.confkey, 1) = 1
       AND fk.conkey[1] = source_column.attnum
       AND fk.confkey[1] = target_column.attnum
       AND fk.confdeltype = 'r'
       AND fk.confupdtype = 'c'
       AND fk.convalidated;

    IF matching_constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: public.%.% must be a validated institutionId -> Institution(id) FK with ON DELETE RESTRICT and ON UPDATE CASCADE',
        expected.table_name, expected.constraint_name;
    END IF;
  END LOOP;
END;
$preflight$;

ALTER TABLE public."InstitutionSubscription"
  ALTER COLUMN "institutionId" DROP NOT NULL;

ALTER TABLE public."Invoice"
  ALTER COLUMN "institutionId" DROP NOT NULL;

COMMIT;
