-- Phase 1: School ERP Roles, Permissions, Academic Holidays & School Policies
-- Purely additive migration; safe to re-run with IF NOT EXISTS / ON CONFLICT guards.
-- Note: institutionId and academicYearId use TEXT to match live legacy tables (institutions, academic_years).

CREATE TABLE IF NOT EXISTS "academic_holidays" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "divisionId" UUID,
  "title" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "endDate" DATE,
  "holidayType" TEXT NOT NULL DEFAULT 'PUBLIC_HOLIDAY',
  "description" TEXT,
  "isRecurringAnnual" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "academic_holidays_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "academic_holidays_id_institutionId_key"
  ON "academic_holidays"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "academic_holidays_institutionId_academicYearId_date_idx"
  ON "academic_holidays"("institutionId", "academicYearId", "date");
CREATE INDEX IF NOT EXISTS "academic_holidays_institutionId_divisionId_idx"
  ON "academic_holidays"("institutionId", "divisionId");

CREATE TABLE IF NOT EXISTS "school_policies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "attendanceMode" TEXT NOT NULL DEFAULT 'DAILY',
  "workingDaysJson" TEXT NOT NULL DEFAULT '["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY"]',
  "lateArrivalGraceMinutes" INTEGER NOT NULL DEFAULT 10,
  "halfDayCutoffTime" TEXT DEFAULT '11:30',
  "autoNotifyLowAttendance" BOOLEAN NOT NULL DEFAULT true,
  "gradingPattern" TEXT NOT NULL DEFAULT 'PERCENTAGE_GRADE',
  "showRankOnReportCard" BOOLEAN NOT NULL DEFAULT false,
  "minPassPercentage" DECIMAL(5,2) NOT NULL DEFAULT 33.00,
  "iaWeightage" INTEGER NOT NULL DEFAULT 20,
  "examWeightage" INTEGER NOT NULL DEFAULT 80,
  "feeGraceDays" INTEGER NOT NULL DEFAULT 7,
  "lateFeePerDay" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  "allowPartialFeePayment" BOOLEAN NOT NULL DEFAULT true,
  "promotionMinAttendance" DECIMAL(5,2) NOT NULL DEFAULT 75.00,
  "promotionMinPassPct" DECIMAL(5,2) NOT NULL DEFAULT 33.00,
  "autoPromoteWithGrace" BOOLEAN NOT NULL DEFAULT false,
  "notifyOnAbsence" BOOLEAN NOT NULL DEFAULT true,
  "notifyOnFeeDue" BOOLEAN NOT NULL DEFAULT true,
  "notifyOnResultPublish" BOOLEAN NOT NULL DEFAULT true,
  "enableSmsNotifications" BOOLEAN NOT NULL DEFAULT false,
  "enableWhatsappNotifications" BOOLEAN NOT NULL DEFAULT false,
  "enableEmailNotifications" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "school_policies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "school_policies_institutionId_divisionId_key"
  ON "school_policies"("institutionId", "divisionId");
CREATE UNIQUE INDEX IF NOT EXISTS "school_policies_id_institutionId_key"
  ON "school_policies"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "school_policies_institutionId_idx"
  ON "school_policies"("institutionId");

INSERT INTO "Permission" ("id", "name", "code", "description")
VALUES
  (gen_random_uuid(), 'View Staff Directory', 'staff:read', 'Inspect faculty and staff profiles, qualifications, and workload allocations'),
  (gen_random_uuid(), 'View Academic Setup & Lifecycle', 'academics:read', 'View academic years, classes, sections, subjects, promotions, and certificates'),
  (gen_random_uuid(), 'Manage Academic Setup', 'academics:write', 'Configure academic years, holidays, classes, sections, subjects, and grading scales'),
  (gen_random_uuid(), 'View School Settings & Policies', 'policies:read', 'Inspect institution settings, attendance thresholds, and school operational rules'),
  (gen_random_uuid(), 'Manage School Policies', 'policies:write', 'Configure attendance, late arrival, grading, fee, promotion, and notification policies'),
  (gen_random_uuid(), 'View Attendance & Registers', 'attendance:read', 'Inspect student and staff attendance registers, alerts, and reports'),
  (gen_random_uuid(), 'Record & Correct Attendance', 'attendance:write', 'Mark attendance and approve attendance correction or regularisation requests'),
  (gen_random_uuid(), 'View Timetable & Periods', 'timetable:read', 'Inspect class/teacher timetables, period timings, and substitutions'),
  (gen_random_uuid(), 'Manage Timetable & Substitutions', 'timetable:write', 'Configure period schedules, timetable slots, and teacher substitutions'),
  (gen_random_uuid(), 'View Examinations & Results', 'exams:read', 'Inspect exam schedules, marks entries, result batches, and report cards'),
  (gen_random_uuid(), 'Manage Exams & Publish Results', 'exams:write', 'Schedule exams, verify marks, and approve/publish result batches'),
  (gen_random_uuid(), 'Manage School Approvals', 'approvals:manage', 'Review and approve leave, correction, concession, and administrative requests'),
  (gen_random_uuid(), 'View Academic & Operational Reports', 'reports:academic', 'Access institutional dashboards, academic performance, and operational reports'),
  (gen_random_uuid(), 'View Library Catalogue & Circulation', 'library:read', 'Search books, view issued records, overdue lists, and library reports'),
  (gen_random_uuid(), 'Manage Library Operations', 'library:write', 'Add/update books, issue/return/renew books, manage reservations and fines'),
  (gen_random_uuid(), 'View Inventory & Assets', 'inventory:read', 'Inspect stock catalogues, purchase orders, and asset registers'),
  (gen_random_uuid(), 'Manage Inventory & Procurement', 'inventory:write', 'Record stock inward/issue/transfers, purchase orders, and asset maintenance'),
  (gen_random_uuid(), 'View Student Welfare Records', 'welfare:read', 'Access restricted student health, incident, and discipline records'),
  (gen_random_uuid(), 'Manage Student Welfare Records', 'welfare:write', 'Record and update student health incidents and discipline/counselling follow-ups')
ON CONFLICT ("code") DO NOTHING;

-- RLS, public API REVOKE, and runtime role GRANTs for new tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['academic_holidays', 'school_policies'] LOOP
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
