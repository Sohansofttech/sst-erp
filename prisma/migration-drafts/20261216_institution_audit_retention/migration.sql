-- Draft only. Review and apply through the normal database release process.
-- The verified Supabase schema uses text IDs. Keep retained user and audit rows
-- while detaching their institution reference when an institution is removed.

BEGIN;

DO $preflight$
DECLARE
  expected RECORD;
  constraint_count INTEGER;
BEGIN
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.users does not exist';
  END IF;
  IF to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.audit_logs does not exist';
  END IF;
  IF to_regclass('public.institutions') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.institutions does not exist';
  END IF;

  FOR expected IN
    SELECT *
      FROM (VALUES
        ('users', 'institutionId'),
        ('audit_logs', 'institutionId'),
        ('institutions', 'id')
      ) AS required_columns(table_name, column_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_attribute AS column_info
       WHERE column_info.attrelid =
             to_regclass(format('public.%I', expected.table_name))
         AND column_info.attname = expected.column_name
         AND column_info.atttypid = 'text'::regtype
         AND column_info.attnum > 0
         AND NOT column_info.attisdropped
    ) THEN
      RAISE EXCEPTION 'Preflight failed: public.%.% must exist with type text',
        expected.table_name, expected.column_name;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM pg_attribute AS snapshot_column
     WHERE snapshot_column.attrelid = 'public.audit_logs'::regclass
       AND snapshot_column.attname = 'institutionSnapshot'
       AND snapshot_column.attnum > 0
       AND NOT snapshot_column.attisdropped
       AND snapshot_column.atttypid <> 'jsonb'::regtype
  ) THEN
    RAISE EXCEPTION 'Preflight failed: public.audit_logs.institutionSnapshot exists with a type other than jsonb';
  END IF;

  FOR expected IN
    SELECT *
      FROM (VALUES
        ('users', 'users_institutionId_fkey'),
        ('audit_logs', 'audit_logs_institutionId_fkey')
      ) AS required_foreign_keys(table_name, constraint_name)
  LOOP
    SELECT count(*)
      INTO constraint_count
      FROM pg_constraint AS constraint_info
     WHERE constraint_info.conname = expected.constraint_name;

    IF constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: expected exactly one constraint named %, found %',
        expected.constraint_name, constraint_count;
    END IF;

    SELECT count(*)
      INTO constraint_count
      FROM pg_constraint AS constraint_info
      JOIN pg_attribute AS source_column
        ON source_column.attrelid = constraint_info.conrelid
       AND source_column.attname = 'institutionId'
       AND source_column.attnum > 0
       AND NOT source_column.attisdropped
     WHERE constraint_info.contype = 'f'
       AND constraint_info.conrelid =
           to_regclass(format('public.%I', expected.table_name))
       AND source_column.attnum = ANY(constraint_info.conkey);

    IF constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: expected exactly one foreign key involving public.%.institutionId, found %',
        expected.table_name, constraint_count;
    END IF;

    SELECT count(*)
      INTO constraint_count
      FROM pg_constraint AS constraint_info
      JOIN pg_attribute AS source_column
        ON source_column.attrelid = constraint_info.conrelid
       AND source_column.attnum = constraint_info.conkey[1]
      JOIN pg_attribute AS target_column
        ON target_column.attrelid = constraint_info.confrelid
       AND target_column.attnum = constraint_info.confkey[1]
     WHERE constraint_info.conname = expected.constraint_name
       AND constraint_info.contype = 'f'
       AND constraint_info.conrelid =
           to_regclass(format('public.%I', expected.table_name))
       AND constraint_info.confrelid = 'public.institutions'::regclass
       AND array_length(constraint_info.conkey, 1) = 1
       AND array_length(constraint_info.confkey, 1) = 1
       AND source_column.attname = 'institutionId'
       AND target_column.attname = 'id'
       AND constraint_info.confdeltype IN ('c', 'n')
       AND constraint_info.confupdtype = 'c';

    IF constraint_count <> 1 THEN
      RAISE EXCEPTION 'Preflight failed: constraint % must map public.%.institutionId to public.institutions(id), use ON UPDATE CASCADE, and use ON DELETE CASCADE or SET NULL',
        expected.constraint_name, expected.table_name;
    END IF;
  END LOOP;
END;
$preflight$;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS "institutionSnapshot" JSONB;

-- Record the institution identity without changing either audit payload.
-- If a snapshot already exists, fill only missing identity fields; preserve
-- non-object snapshots under priorSnapshot instead of replacing them.
UPDATE public.audit_logs AS audit
   SET "institutionSnapshot" =
       CASE
         WHEN audit."institutionSnapshot" IS NULL THEN
           jsonb_build_object(
             'id', institution.id::text,
             'name', institution.name,
             'code', institution.code,
             'status', institution.status::text
           )
         WHEN jsonb_typeof(audit."institutionSnapshot") = 'object' THEN
           audit."institutionSnapshot" ||
           jsonb_build_object(
             'id', COALESCE(NULLIF(audit."institutionSnapshot"->>'id', ''), institution.id::text),
             'name', COALESCE(NULLIF(audit."institutionSnapshot"->>'name', ''), institution.name),
             'code', COALESCE(NULLIF(audit."institutionSnapshot"->>'code', ''), institution.code),
             'status', COALESCE(NULLIF(audit."institutionSnapshot"->>'status', ''), institution.status::text)
           )
         ELSE
           jsonb_build_object(
             'priorSnapshot', audit."institutionSnapshot",
             'id', institution.id::text,
             'name', institution.name,
             'code', institution.code,
             'status', institution.status::text
           )
       END
  FROM public.institutions AS institution
 WHERE audit."institutionId" = institution.id;

ALTER TABLE public.users
  ALTER COLUMN "institutionId" DROP NOT NULL;

ALTER TABLE public.audit_logs
  ALTER COLUMN "institutionId" DROP NOT NULL;

DO $replace_cascade_fks$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_constraint AS constraint_info
     WHERE constraint_info.conname = 'users_institutionId_fkey'
       AND constraint_info.conrelid = 'public.users'::regclass
       AND constraint_info.confdeltype = 'c'
  ) THEN
    ALTER TABLE public.users
      DROP CONSTRAINT "users_institutionId_fkey";

    ALTER TABLE public.users
      ADD CONSTRAINT "users_institutionId_fkey"
      FOREIGN KEY ("institutionId")
      REFERENCES public.institutions (id)
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM pg_constraint AS constraint_info
     WHERE constraint_info.conname = 'audit_logs_institutionId_fkey'
       AND constraint_info.conrelid = 'public.audit_logs'::regclass
       AND constraint_info.confdeltype = 'c'
  ) THEN
    ALTER TABLE public.audit_logs
      DROP CONSTRAINT "audit_logs_institutionId_fkey";

    ALTER TABLE public.audit_logs
      ADD CONSTRAINT "audit_logs_institutionId_fkey"
      FOREIGN KEY ("institutionId")
      REFERENCES public.institutions (id)
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END;
$replace_cascade_fks$;

COMMIT;
