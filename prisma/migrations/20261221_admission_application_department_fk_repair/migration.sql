-- Follow-up migration for 20261217_admission_application_department.
--
-- The original migration adds a tenant-scoped composite foreign key on
-- (departmentId, institutionId) and requires a unique CONSTRAINT on
-- Department(id, institutionId). Prisma represents @@unique([id, institutionId])
-- as a unique INDEX, not a pg_constraint, so on a schema-accurate database the
-- original migration raises:
--   'Department'(id, institutionId) must have a matching unique key ...
-- and rolls back, leaving admission_applications.departmentId absent.
--
-- This follow-up converges the schema without that prerequisite:
--   * adds departmentId (nullable UUID) when missing,
--   * adds the single-column FK departmentId -> Department(id) when absent,
--   * adds the two tenant-ownership triggers when absent,
--   * adds the (departmentId, institutionId) index when absent,
--   * verifies (and does not duplicate) objects that already exist.
--
-- It is idempotent, does not backfill or rewrite data, and does not weaken
-- RLS/tenant isolation. It does not edit or depend on the historical migration.

DO $migration$
DECLARE
  app_table regclass := to_regclass('public.admission_applications');
  department_table regclass := to_regclass('public."Department"');
  column_type text;
  column_required boolean;
  app_department_attnum smallint;
  app_institution_attnum smallint;
  department_id_attnum smallint;
  department_institution_attnum smallint;
  object_record record;
  index_record record;
  composite_fk_exists boolean;
BEGIN
  IF app_table IS NULL OR department_table IS NULL THEN
    RAISE EXCEPTION 'Admission department follow-up migration requires admission_applications and "Department" tables';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod), a.attnotnull
    INTO column_type, column_required
    FROM pg_attribute a
   WHERE a.attrelid = app_table
     AND a.attname = 'departmentId'
     AND a.attnum > 0
     AND NOT a.attisdropped;

  IF column_type IS NULL THEN
    ALTER TABLE public.admission_applications ADD COLUMN "departmentId" UUID;
  ELSIF column_type <> 'uuid' OR column_required THEN
    RAISE EXCEPTION 'admission_applications.departmentId exists with incompatible type or nullability (% / required=%)', column_type, column_required;
  END IF;

  SELECT attnum::smallint INTO app_department_attnum
    FROM pg_attribute WHERE attrelid = app_table AND attname = 'departmentId' AND NOT attisdropped;
  SELECT attnum::smallint INTO app_institution_attnum
    FROM pg_attribute WHERE attrelid = app_table AND attname = 'institutionId' AND NOT attisdropped;
  SELECT attnum::smallint INTO department_id_attnum
    FROM pg_attribute WHERE attrelid = department_table AND attname = 'id' AND NOT attisdropped;
  SELECT attnum::smallint INTO department_institution_attnum
    FROM pg_attribute WHERE attrelid = department_table AND attname = 'institutionId' AND NOT attisdropped;

  IF app_department_attnum IS NULL OR app_institution_attnum IS NULL
     OR department_id_attnum IS NULL OR department_institution_attnum IS NULL THEN
    RAISE EXCEPTION 'Admission department follow-up migration is missing a required key column';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM pg_constraint c
     WHERE c.conrelid = app_table
       AND c.conname = 'admission_applications_departmentId_institutionId_fkey'
  ) INTO composite_fk_exists;

  IF composite_fk_exists THEN
    -- The original migration already applied on a database that had the unique
    -- CONSTRAINT. Verify its definition and leave the tenant enforcement intact.
    SELECT c.contype, c.confrelid, c.conkey, c.confkey, c.confdeltype, c.confupdtype
      INTO object_record
      FROM pg_constraint c
     WHERE c.conrelid = app_table
       AND c.conname = 'admission_applications_departmentId_institutionId_fkey';

    IF object_record.contype <> 'f'
       OR object_record.confrelid <> department_table
       OR object_record.conkey <> ARRAY[app_department_attnum, app_institution_attnum]::smallint[]
       OR object_record.confkey <> ARRAY[department_id_attnum, department_institution_attnum]::smallint[]
       OR object_record.confdeltype <> 'r'
       OR object_record.confupdtype <> 'c' THEN
      RAISE EXCEPTION 'Existing composite admission department constraint has an incompatible definition';
    END IF;
  ELSE
    -- The original did not apply (or only added the column). Enforce
    -- departmentId -> Department(id) plus DB-level tenant ownership, which
    -- works whether admission_applications.institutionId and
    -- "Department".institutionId share a type or not (the legacy schema uses
    -- TEXT vs UUID).
    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint c
       WHERE c.conrelid = app_table
         AND c.conname = 'admission_applications_departmentId_fkey'
    ) THEN
      ALTER TABLE public.admission_applications
        ADD CONSTRAINT "admission_applications_departmentId_fkey"
        FOREIGN KEY ("departmentId")
        REFERENCES public."Department" (id)
        ON DELETE RESTRICT ON UPDATE CASCADE;
    ELSE
      SELECT c.contype, c.confrelid, c.conkey, c.confdeltype, c.confupdtype
        INTO object_record
        FROM pg_constraint c
       WHERE c.conrelid = app_table
         AND c.conname = 'admission_applications_departmentId_fkey';

      IF object_record.contype <> 'f'
         OR object_record.confrelid <> department_table
         OR object_record.conkey <> ARRAY[app_department_attnum]::smallint[]
         OR object_record.confdeltype <> 'r'
         OR object_record.confupdtype <> 'c' THEN
        RAISE EXCEPTION 'Existing admission department single-column constraint has an incompatible definition';
      END IF;
    END IF;

    EXECUTE $sql$
      CREATE OR REPLACE FUNCTION public.enforce_admission_application_department_tenant()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $fn$
      DECLARE
        department_institution_id text;
      BEGIN
        IF NEW."departmentId" IS NULL THEN
          RETURN NEW;
        END IF;

        SELECT d."institutionId"::text
          INTO department_institution_id
          FROM public."Department" d
         WHERE d.id = NEW."departmentId";

        IF FOUND AND department_institution_id IS DISTINCT FROM NEW."institutionId"::text THEN
          RAISE EXCEPTION 'Department % belongs to institution %, not %',
            NEW."departmentId",
            department_institution_id,
            NEW."institutionId"
            USING ERRCODE = '23503';
        END IF;

        RETURN NEW;
      END;
      $fn$;
    $sql$;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_trigger t
       WHERE t.tgrelid = app_table
         AND t.tgname = 'admission_applications_department_tenant_trigger'
         AND NOT t.tgisinternal
    ) THEN
      EXECUTE $sql$
        CREATE TRIGGER admission_applications_department_tenant_trigger
        BEFORE INSERT OR UPDATE OF "departmentId", "institutionId"
        ON public.admission_applications
        FOR EACH ROW
        EXECUTE FUNCTION public.enforce_admission_application_department_tenant();
      $sql$;
    END IF;

    EXECUTE $sql$
      CREATE OR REPLACE FUNCTION public.enforce_department_admission_application_tenant()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        IF NEW."institutionId" IS DISTINCT FROM OLD."institutionId" THEN
          IF EXISTS (
            SELECT 1
              FROM public.admission_applications a
             WHERE a."departmentId" = OLD.id
               AND a."institutionId"::text IS DISTINCT FROM NEW."institutionId"::text
          ) THEN
            RAISE EXCEPTION 'Cannot reassign Department % to institution % while admission applications belong to another institution',
              OLD.id,
              NEW."institutionId"
              USING ERRCODE = '23503';
          END IF;
        END IF;

        RETURN NEW;
      END;
      $fn$;
    $sql$;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_trigger t
       WHERE t.tgrelid = department_table
         AND t.tgname = 'department_admission_applications_tenant_trigger'
         AND NOT t.tgisinternal
    ) THEN
      EXECUTE $sql$
        CREATE TRIGGER department_admission_applications_tenant_trigger
        BEFORE UPDATE OF "institutionId"
        ON public."Department"
        FOR EACH ROW
        EXECUTE FUNCTION public.enforce_department_admission_application_tenant();
      $sql$;
    END IF;
  END IF;

  SELECT i.indrelid, i.indisunique, i.indisvalid, i.indnkeyatts,
         trim(both '"' from pg_get_indexdef(i.indexrelid, 1, true)) AS first_column,
         trim(both '"' from pg_get_indexdef(i.indexrelid, 2, true)) AS second_column
    INTO index_record
    FROM pg_index i
    JOIN pg_class idx ON idx.oid = i.indexrelid
   WHERE idx.relnamespace = 'public'::regnamespace
     AND idx.relname = 'admission_applications_departmentId_institutionId_idx';

  IF FOUND THEN
    IF index_record.indrelid <> app_table
       OR index_record.indisunique
       OR NOT index_record.indisvalid
       OR index_record.indnkeyatts <> 2
       OR index_record.first_column <> 'departmentId'
       OR index_record.second_column <> 'institutionId' THEN
      RAISE EXCEPTION 'Existing admission department index has an incompatible definition';
    END IF;
  ELSE
    CREATE INDEX "admission_applications_departmentId_institutionId_idx"
      ON public.admission_applications ("departmentId", "institutionId");
  END IF;
END
$migration$;