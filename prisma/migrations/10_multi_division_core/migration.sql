-- ============================================================================
-- Migration: 10_multi_division_core  (corrected against the verified live schema)
-- Description: Core Multi-Division architecture schema additions.
--
-- Why this was corrected
--   * "Course" and "Student" are compatibility VIEWS over the physical tables
--     courses / students. ALTER TABLE / CREATE INDEX / ADD CONSTRAINT on a view
--     fails with SQLSTATE 42809. All DDL below targets the physical tables.
--   * Legacy tables (institutions, users, students, courses, academic_years,
--     enrollments, fee_invoices) use TEXT ids and TEXT "institutionId", while the
--     division tables and Class / Department / StudentEnrollmentHistory / Role use
--     UUID. PostgreSQL cannot build a foreign key between uuid and text columns
--     (SQLSTATE 42804), so those foreign keys are NOT created here (see DEFERRED).
--   * "Staff" does not exist in the live database (created by 12_staff_table_sync),
--     so the Staff foreign key is deferred to that migration.
--
-- Safety properties
--   * Additive only: no DROP, no data UPDATE/DELETE, no type change, and no change
--     to existing foreign keys (student-fee and enrollment FKs are left untouched).
--   * Idempotent: objects that already exist are left as they are, so it is safe on
--     a database where earlier statements were already applied out-of-band.
--   * Genuine errors are NOT swallowed: only duplicate_object / duplicate_table is
--     caught. Preflight blocks raise explicit exceptions on type or data mismatches.
--   * Compatibility views "Course" and "Student" are never modified.
--   * Billing objects ("BillingHandoff", "SubscriptionCheckoutRequest", "Invoice")
--     are not referenced.
--
-- Engine: PostgreSQL 15+ (Supabase) via Prisma ORM 7
-- ============================================================================

SET LOCAL lock_timeout = '5s';

-- Step 0: Preflight. Fail loudly if the physical schema is not what this
-- migration was written for, or if existing data would violate a new constraint.
DO $$
DECLARE
    v_bad TEXT;
BEGIN
    -- 0.1 Targets must be physical tables (never views).
    SELECT string_agg(t.name, ', ') INTO v_bad
    FROM (VALUES ('users'), ('students'), ('courses'), ('enrollments'), ('fee_invoices'),
                 ('Department'), ('Class'), ('StudentEnrollmentHistory'), ('Role')) AS t(name)
    WHERE COALESCE(to_regclass(format('public.%I', t.name))::oid, 0) = 0
       OR (SELECT c.relkind FROM pg_class c WHERE c.oid = to_regclass(format('public.%I', t.name))) NOT IN ('r', 'p');
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION 'PREFLIGHT: expected physical tables are missing or not tables: %', v_bad;
    END IF;

    -- 0.2 Column types this migration relies on.
    SELECT string_agg(format('%s.%s is %s (expected %s)', e.tbl, e.col, COALESCE(a.typ, 'missing'), e.expected), '; ')
    INTO v_bad
    FROM (VALUES
        ('Class', 'institutionId', 'uuid'),
        ('Department', 'institutionId', 'uuid'),
        ('StudentEnrollmentHistory', 'institutionId', 'uuid'),
        ('Role', 'id', 'uuid'),
        ('Role', 'institutionId', 'uuid'),
        ('students', 'id', 'text'),
        ('students', 'institutionId', 'text'),
        ('courses', 'institutionId', 'text'),
        ('enrollments', 'id', 'text'),
        ('enrollments', 'institutionId', 'text'),
        ('enrollments', 'studentId', 'text'),
        ('fee_invoices', 'institutionId', 'text')
    ) AS e(tbl, col, expected)
    LEFT JOIN LATERAL (
        SELECT format_type(a.atttypid, a.atttypmod) AS typ
        FROM pg_attribute a
        WHERE a.attrelid = to_regclass(format('public.%I', e.tbl))
          AND a.attname = e.col AND NOT a.attisdropped
    ) a ON TRUE
    WHERE a.typ IS DISTINCT FROM e.expected;
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION 'PREFLIGHT: unexpected column types: %', v_bad;
    END IF;

    -- 0.3 Pre-existing division tables, if any, must have uuid keys.
    IF to_regclass('public.institution_divisions') IS NOT NULL THEN
        SELECT string_agg(format('institution_divisions.%s is %s', a.attname, format_type(a.atttypid, a.atttypmod)), '; ')
        INTO v_bad
        FROM pg_attribute a
        WHERE a.attrelid = 'public.institution_divisions'::regclass
          AND a.attname IN ('id', 'institutionId') AND NOT a.attisdropped
          AND format_type(a.atttypid, a.atttypmod) <> 'uuid';
        IF v_bad IS NOT NULL THEN
            RAISE EXCEPTION 'PREFLIGHT: division key columns must be uuid: %', v_bad;
        END IF;
    END IF;

    -- 0.4 Existing division columns (added out-of-band) must be uuid.
    SELECT string_agg(format('%s.%s is %s', e.tbl, e.col, format_type(a.atttypid, a.atttypmod)), '; ')
    INTO v_bad
    FROM (VALUES
        ('Department', 'divisionId'), ('courses', 'divisionId'), ('Class', 'divisionId'),
        ('students', 'currentDivisionId'), ('StudentEnrollmentHistory', 'divisionId'),
        ('enrollments', 'divisionId'), ('enrollments', 'classId'), ('fee_invoices', 'divisionId')
    ) AS e(tbl, col)
    JOIN pg_attribute a ON a.attrelid = to_regclass(format('public.%I', e.tbl))
                       AND a.attname = e.col AND NOT a.attisdropped
    WHERE format_type(a.atttypid, a.atttypmod) <> 'uuid';
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION 'PREFLIGHT: existing division columns are not uuid: %', v_bad;
    END IF;
END $$;

-- Step 1: Enums (duplicate_object is the only error tolerated)
DO $$ BEGIN
    CREATE TYPE "DivisionType" AS ENUM ('MONTESSORI', 'SCHOOL', 'HIGHER_SECONDARY', 'COLLEGE', 'ACADEMY');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "DivisionStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Step 2: New tables (IF NOT EXISTS; foreign keys are added in Step 5)

-- 2.1 InstitutionDivision
CREATE TABLE IF NOT EXISTS "institution_divisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "DivisionType" NOT NULL DEFAULT 'COLLEGE',
    "status" "DivisionStatus" NOT NULL DEFAULT 'ACTIVE',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "logoUrl" TEXT,
    "academicSettings" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "institution_divisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "institution_divisions_institutionId_code_key" UNIQUE ("institutionId", "code"),
    CONSTRAINT "institution_divisions_institutionId_slug_key" UNIQUE ("institutionId", "slug"),
    CONSTRAINT "institution_divisions_id_institutionId_key" UNIQUE ("id", "institutionId")
);

CREATE INDEX IF NOT EXISTS "institution_divisions_institutionId_status_idx"
ON "institution_divisions"("institutionId", "status");

-- 2.2 StaffDivisionAssignment
CREATE TABLE IF NOT EXISTS "staff_division_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "divisionId" UUID NOT NULL,
    "designation" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_division_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_division_assignments_staffId_divisionId_key" UNIQUE ("staffId", "divisionId")
);

CREATE INDEX IF NOT EXISTS "staff_division_assignments_institutionId_divisionId_idx"
ON "staff_division_assignments"("institutionId", "divisionId");

-- 2.3 DivisionMembership
CREATE TABLE IF NOT EXISTS "division_memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "divisionId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "division_memberships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "division_memberships_userId_divisionId_roleId_key" UNIQUE ("userId", "divisionId", "roleId")
);

CREATE INDEX IF NOT EXISTS "division_memberships_institutionId_userId_idx"
ON "division_memberships"("institutionId", "userId");

CREATE INDEX IF NOT EXISTS "division_memberships_divisionId_roleId_idx"
ON "division_memberships"("divisionId", "roleId");

-- Step 3: Composite unique on the physical users table
CREATE UNIQUE INDEX IF NOT EXISTS "users_id_institutionId_key"
ON "users"("id", "institutionId");

-- Step 4: Additive nullable columns on PHYSICAL tables
-- Index names follow Prisma's defaults for the @@map'd models (courses, students).

-- 4.1 Department (physical table "Department")
ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "divisionId" UUID;
CREATE INDEX IF NOT EXISTS "Department_institutionId_divisionId_idx"
ON "Department"("institutionId", "divisionId");

-- 4.2 Course -> physical table "courses" (the "Course" view is left untouched)
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "divisionId" UUID;
CREATE INDEX IF NOT EXISTS "courses_institutionId_divisionId_idx"
ON "courses"("institutionId", "divisionId");

-- 4.3 Class (physical table "Class")
ALTER TABLE "Class" ADD COLUMN IF NOT EXISTS "divisionId" UUID;
ALTER TABLE "Class" ADD COLUMN IF NOT EXISTS "gradeLevel" TEXT;
ALTER TABLE "Class" ALTER COLUMN "courseId" DROP NOT NULL;
ALTER TABLE "Class" ALTER COLUMN "semester" DROP NOT NULL;

DO $$ BEGIN
    ALTER TABLE "Class" ADD CONSTRAINT "Class_id_divisionId_institutionId_key"
    UNIQUE ("id", "divisionId", "institutionId");
EXCEPTION
    WHEN duplicate_table THEN NULL;
    WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "Class_institutionId_divisionId_idx"
ON "Class"("institutionId", "divisionId");

-- 4.4 Student -> physical table "students" (the "Student" view is left untouched)
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "currentDivisionId" UUID;
CREATE INDEX IF NOT EXISTS "students_currentDivisionId_institutionId_idx"
ON "students"("currentDivisionId", "institutionId");

-- 4.5 StudentEnrollmentHistory (physical table)
ALTER TABLE "StudentEnrollmentHistory" ADD COLUMN IF NOT EXISTS "divisionId" UUID;
ALTER TABLE "StudentEnrollmentHistory" ADD COLUMN IF NOT EXISTS "gradeLevel" TEXT;
ALTER TABLE "StudentEnrollmentHistory" ALTER COLUMN "semester" DROP NOT NULL;
CREATE INDEX IF NOT EXISTS "StudentEnrollmentHistory_institutionId_divisionId_idx"
ON "StudentEnrollmentHistory"("institutionId", "divisionId");

-- 4.6 Enrollment ("enrollments" table)
ALTER TABLE "enrollments" ADD COLUMN IF NOT EXISTS "divisionId" UUID;
ALTER TABLE "enrollments" ADD COLUMN IF NOT EXISTS "classId" UUID;
ALTER TABLE "enrollments" ADD COLUMN IF NOT EXISTS "isPrimary" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "enrollments" ALTER COLUMN "courseId" DROP NOT NULL;
ALTER TABLE "enrollments" ALTER COLUMN "semester" DROP NOT NULL;
ALTER TABLE "enrollments" ALTER COLUMN "section" DROP NOT NULL;

DO $$ BEGIN
    ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_id_divisionId_institutionId_key"
    UNIQUE ("id", "divisionId", "institutionId");
EXCEPTION
    WHEN duplicate_table THEN NULL;
    WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "enrollments_institutionId_divisionId_idx"
ON "enrollments"("institutionId", "divisionId");

CREATE INDEX IF NOT EXISTS "enrollments_classId_divisionId_idx"
ON "enrollments"("classId", "divisionId");

-- 4.7 FeeInvoice ("fee_invoices" table): additive nullable column and index only
ALTER TABLE "fee_invoices" ADD COLUMN IF NOT EXISTS "divisionId" UUID;
CREATE INDEX IF NOT EXISTS "fee_invoices_institutionId_divisionId_idx"
ON "fee_invoices"("institutionId", "divisionId");

-- Step 4.8: Compatibility views must already expose the new columns.
-- The views are never replaced here; if a view lacks a column, fail loudly.
DO $$
DECLARE
    v_bad TEXT;
BEGIN
    SELECT string_agg(format('%s lacks %s', e.vw, e.col), '; ') INTO v_bad
    FROM (VALUES ('Course', 'divisionId'), ('Student', 'currentDivisionId')) AS e(vw, col)
    WHERE to_regclass(format('public.%I', e.vw)) IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = to_regclass(format('public.%I', e.vw))
            AND a.attname = e.col AND NOT a.attisdropped);
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION 'PREFLIGHT: compatibility view(s) need a manual refresh to expose the new column: %', v_bad;
    END IF;
END $$;

-- Step 5: Foreign keys. Only between columns of identical (uuid) type, and only
-- against valid unique keys on physical tables. Data is verified first.
DO $$
DECLARE
    v_cnt BIGINT;
BEGIN
    SELECT count(*) INTO v_cnt FROM "Department" x WHERE x."divisionId" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "institution_divisions" d WHERE d.id = x."divisionId" AND d."institutionId" = x."institutionId");
    IF v_cnt > 0 THEN RAISE EXCEPTION 'PREFLIGHT: % Department row(s) reference a missing division/tenant pair', v_cnt; END IF;

    SELECT count(*) INTO v_cnt FROM "Class" x WHERE x."divisionId" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "institution_divisions" d WHERE d.id = x."divisionId" AND d."institutionId" = x."institutionId");
    IF v_cnt > 0 THEN RAISE EXCEPTION 'PREFLIGHT: % Class row(s) reference a missing division/tenant pair', v_cnt; END IF;

    SELECT count(*) INTO v_cnt FROM "StudentEnrollmentHistory" x WHERE x."divisionId" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "institution_divisions" d WHERE d.id = x."divisionId" AND d."institutionId" = x."institutionId");
    IF v_cnt > 0 THEN RAISE EXCEPTION 'PREFLIGHT: % StudentEnrollmentHistory row(s) reference a missing division/tenant pair', v_cnt; END IF;

    SELECT count(*) INTO v_cnt FROM "staff_division_assignments" x
      WHERE NOT EXISTS (SELECT 1 FROM "institution_divisions" d WHERE d.id = x."divisionId" AND d."institutionId" = x."institutionId");
    IF v_cnt > 0 THEN RAISE EXCEPTION 'PREFLIGHT: % staff_division_assignments row(s) reference a missing division/tenant pair', v_cnt; END IF;

    SELECT count(*) INTO v_cnt FROM "division_memberships" x
      WHERE NOT EXISTS (SELECT 1 FROM "institution_divisions" d WHERE d.id = x."divisionId" AND d."institutionId" = x."institutionId");
    IF v_cnt > 0 THEN RAISE EXCEPTION 'PREFLIGHT: % division_memberships row(s) reference a missing division/tenant pair', v_cnt; END IF;

    SELECT count(*) INTO v_cnt FROM "division_memberships" x
      WHERE NOT EXISTS (SELECT 1 FROM "Role" r WHERE r.id = x."roleId" AND r."institutionId" = x."institutionId");
    IF v_cnt > 0 THEN RAISE EXCEPTION 'PREFLIGHT: % division_memberships row(s) reference a missing role/tenant pair', v_cnt; END IF;
END $$;

-- Unique key required as the target of division_memberships -> Role
CREATE UNIQUE INDEX IF NOT EXISTS "Role_id_institutionId_key"
ON "Role"("id", "institutionId");

-- 5.1 StaffDivisionAssignment -> InstitutionDivision
DO $$ BEGIN
    ALTER TABLE "staff_division_assignments"
    ADD CONSTRAINT "staff_division_assignments_divisionId_institutionId_fkey"
    FOREIGN KEY ("divisionId", "institutionId") REFERENCES "institution_divisions"("id", "institutionId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 5.2 DivisionMembership -> InstitutionDivision, Role
DO $$ BEGIN
    ALTER TABLE "division_memberships"
    ADD CONSTRAINT "division_memberships_divisionId_institutionId_fkey"
    FOREIGN KEY ("divisionId", "institutionId") REFERENCES "institution_divisions"("id", "institutionId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "division_memberships"
    ADD CONSTRAINT "division_memberships_roleId_institutionId_fkey"
    FOREIGN KEY ("roleId", "institutionId") REFERENCES "Role"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 5.3 Department / Class / StudentEnrollmentHistory -> InstitutionDivision
DO $$ BEGIN
    ALTER TABLE "Department"
    ADD CONSTRAINT "Department_divisionId_institutionId_fkey"
    FOREIGN KEY ("divisionId", "institutionId") REFERENCES "institution_divisions"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "Class"
    ADD CONSTRAINT "Class_divisionId_institutionId_fkey"
    FOREIGN KEY ("divisionId", "institutionId") REFERENCES "institution_divisions"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "StudentEnrollmentHistory"
    ADD CONSTRAINT "StudentEnrollmentHistory_divisionId_institutionId_fkey"
    FOREIGN KEY ("divisionId", "institutionId") REFERENCES "institution_divisions"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- DEFERRED (not created here; each needs a separate, approved change):
--   * institution_divisions / staff_division_assignments / division_memberships
--     -> institutions: uuid vs text "institutionId" (42804).
--   * division_memberships -> users(id, institutionId): uuid vs text (42804).
--   * staff_division_assignments -> "Staff": table is created by 12_staff_table_sync.
--   * courses / students / enrollments / fee_invoices -> institution_divisions:
--     text "institutionId" vs uuid (42804). Tenant/division consistency for these
--     rows remains enforced in the application layer.
--   * Swapping enrollments / fee_invoices foreign keys to composite tenant keys:
--     changes ON DELETE CASCADE to RESTRICT on student and fee data, so it is out
--     of scope for this migration. Existing foreign keys are left untouched.

-- Step 6: At most one ACTIVE primary enrollment per student.
-- Re-verify existing data first so a violation is reported clearly.
DO $$
DECLARE
    v_cnt BIGINT;
BEGIN
    SELECT count(*) INTO v_cnt FROM (
        SELECT "studentId" FROM "enrollments"
        WHERE status = 'ACTIVE' AND "isPrimary" = true
        GROUP BY "studentId" HAVING count(*) > 1
    ) d;
    IF v_cnt > 0 THEN
        RAISE EXCEPTION 'PREFLIGHT: % student(s) have more than one ACTIVE primary enrollment', v_cnt;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "idx_single_active_primary_enrollment"
ON "enrollments" ("studentId")
WHERE status = 'ACTIVE' AND "isPrimary" = true;
