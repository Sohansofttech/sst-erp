-- ============================================================================
-- Phase 8: Student Welfare (Health/Infirmary & Discipline/Counselling)
-- Additive-only migration matching legacy TEXT institutionId / studentId types
-- ============================================================================

CREATE TABLE IF NOT EXISTS "student_health_incidents" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "studentId" TEXT NOT NULL,
  "incidentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "category" TEXT NOT NULL DEFAULT 'INFIRMARY_VISIT',
  "severity" TEXT NOT NULL DEFAULT 'LOW',
  "summary" TEXT NOT NULL,
  "actionTaken" TEXT,
  "confidentialNotes" TEXT,
  "isConfidential" BOOLEAN NOT NULL DEFAULT true,
  "sharedWithParent" BOOLEAN NOT NULL DEFAULT false,
  "parentVisibleSummary" TEXT,
  "parentNotifiedAt" TIMESTAMP(3),
  "followUpRequired" BOOLEAN NOT NULL DEFAULT false,
  "followUpDate" DATE,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "recordedByUserId" TEXT,
  "recordedByRole" TEXT,
  "recordedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_health_incidents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_health_incidents_id_institutionId_key"
  ON "student_health_incidents"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "student_health_incidents_institutionId_studentId_idx"
  ON "student_health_incidents"("institutionId", "studentId");
CREATE INDEX IF NOT EXISTS "student_health_incidents_institutionId_status_idx"
  ON "student_health_incidents"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "student_health_incidents_institutionId_severity_idx"
  ON "student_health_incidents"("institutionId", "severity");
CREATE INDEX IF NOT EXISTS "student_health_incidents_institutionId_incidentDate_idx"
  ON "student_health_incidents"("institutionId", "incidentDate");

CREATE TABLE IF NOT EXISTS "student_discipline_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "studentId" TEXT NOT NULL,
  "incidentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recordType" TEXT NOT NULL DEFAULT 'COUNSELLING',
  "severity" TEXT NOT NULL DEFAULT 'LOW',
  "title" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "actionTaken" TEXT,
  "counsellingNotes" TEXT,
  "confidentialNotes" TEXT,
  "isConfidential" BOOLEAN NOT NULL DEFAULT true,
  "sharedWithParent" BOOLEAN NOT NULL DEFAULT false,
  "parentVisibleSummary" TEXT,
  "parentNotifiedAt" TIMESTAMP(3),
  "followUpRequired" BOOLEAN NOT NULL DEFAULT false,
  "followUpDate" DATE,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "reportedByUserId" TEXT,
  "reportedByRole" TEXT,
  "reportedByName" TEXT,
  "counselledByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_discipline_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_discipline_records_id_institutionId_key"
  ON "student_discipline_records"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "student_discipline_records_institutionId_studentId_idx"
  ON "student_discipline_records"("institutionId", "studentId");
CREATE INDEX IF NOT EXISTS "student_discipline_records_institutionId_recordType_idx"
  ON "student_discipline_records"("institutionId", "recordType");
CREATE INDEX IF NOT EXISTS "student_discipline_records_institutionId_status_idx"
  ON "student_discipline_records"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "student_discipline_records_institutionId_severity_idx"
  ON "student_discipline_records"("institutionId", "severity");
CREATE INDEX IF NOT EXISTS "student_discipline_records_institutionId_incidentDate_idx"
  ON "student_discipline_records"("institutionId", "incidentDate");

-- ============================================================================
-- RLS, PUBLIC API REVOKE & RUNTIME ROLE GRANTS ON PHASE 8 TABLES
-- ============================================================================
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'student_health_incidents',
    'student_discipline_records'
  ] LOOP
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
