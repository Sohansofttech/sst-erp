-- Phase 3: Daily School Operations
-- Timetable Substitutions & Revisions, Homework Resubmission, LMS Download Control,
-- Emergency Announcement Acknowledgements & Parent-Teacher Meetings (PTM).
-- Purely additive migration; safe to re-run with IF NOT EXISTS guards.
-- Note: institutionId, timetableSlotId, originalTeacherId, substituteTeacherId, academicYearId,
-- teacherId, studentId, guardianId, parentUserId, publishedByUserId, and createdByUserId
-- use TEXT to match live legacy tables (institutions, timetable_slots, teachers, academic_years, students, guardian_accounts, users).

CREATE TABLE IF NOT EXISTS "timetable_substitutions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "timetableSlotId" TEXT NOT NULL,
  "originalTeacherId" TEXT,
  "substituteTeacherId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
  "reason" TEXT,
  "notes" TEXT,
  "notifiedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "timetable_substitutions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "timetable_substitutions_institutionId_date_timetableSlotId_key"
  ON "timetable_substitutions"("institutionId", "date", "timetableSlotId");
CREATE INDEX IF NOT EXISTS "timetable_substitutions_institutionId_date_idx"
  ON "timetable_substitutions"("institutionId", "date");
CREATE INDEX IF NOT EXISTS "timetable_substitutions_institutionId_substituteTeacherId_date_idx"
  ON "timetable_substitutions"("institutionId", "substituteTeacherId", "date");

CREATE TABLE IF NOT EXISTS "timetable_revisions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT,
  "academicTermId" UUID,
  "sectionId" UUID,
  "versionNumber" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "changeSummary" TEXT,
  "snapshotJson" TEXT NOT NULL,
  "publishedByUserId" TEXT,
  "publishedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "timetable_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "timetable_revisions_institutionId_status_idx"
  ON "timetable_revisions"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "timetable_revisions_institutionId_createdAt_idx"
  ON "timetable_revisions"("institutionId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "timetable_revisions_institutionId_sectionId_idx"
  ON "timetable_revisions"("institutionId", "sectionId");

ALTER TABLE "lms_course_materials"
  ADD COLUMN IF NOT EXISTS "allowDownload" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "allowResubmission" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "isEmergency" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "requiresAcknowledgement" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "notification_recipients"
  ADD COLUMN IF NOT EXISTS "acknowledgedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "acknowledgementNote" TEXT;

CREATE TABLE IF NOT EXISTS "parent_teacher_meetings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "meetingDate" DATE NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'IN_PERSON',
  "locationOrLink" TEXT,
  "teacherId" TEXT,
  "studentId" TEXT NOT NULL,
  "guardianId" TEXT,
  "parentUserId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "agenda" TEXT,
  "notes" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "parent_teacher_meetings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "parent_teacher_meetings_institutionId_meetingDate_idx"
  ON "parent_teacher_meetings"("institutionId", "meetingDate");
CREATE INDEX IF NOT EXISTS "parent_teacher_meetings_institutionId_teacherId_meetingDate_idx"
  ON "parent_teacher_meetings"("institutionId", "teacherId", "meetingDate");
CREATE INDEX IF NOT EXISTS "parent_teacher_meetings_institutionId_studentId_idx"
  ON "parent_teacher_meetings"("institutionId", "studentId");

-- RLS, public API REVOKE, and runtime role GRANTs for new tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['timetable_substitutions', 'timetable_revisions', 'parent_teacher_meetings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = 'tenant_isolation_erp_user'
      ) THEN
        EXECUTE format(
          'CREATE POLICY tenant_isolation_erp_user ON public.%I FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting(''app.current_tenant_id'', true)) WITH CHECK ("institutionId"::text = current_setting(''app.current_tenant_id'', true))',
          t
        );
      END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_super_admin') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_super_admin', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = 'super_admin_platform_all'
      ) THEN
        EXECUTE format(
          'CREATE POLICY super_admin_platform_all ON public.%I FOR ALL TO erp_super_admin USING (true) WITH CHECK (true)',
          t
        );
      END IF;
    END IF;
  END LOOP;
END
$$;
