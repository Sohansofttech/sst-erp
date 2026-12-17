-- Phase 2: Admission Enquiries, Assessment Stage, Student Documents Verification/Expiry & Student Medical/Pickup Fields
-- Purely additive migration; safe to re-run with IF NOT EXISTS guards.
-- Note: institutionId, academicYearId, courseId, assignedStaffUserId, convertedApplicationId, and verifiedByUserId
-- use TEXT to match live legacy tables (institutions, academic_years, courses, users, admission_applications, students).

CREATE TABLE IF NOT EXISTS "admission_enquiries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT,
  "divisionId" UUID,
  "enquiryNumber" TEXT NOT NULL,
  "studentName" TEXT NOT NULL,
  "parentName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "classAppliedFor" TEXT NOT NULL,
  "courseId" TEXT,
  "source" TEXT NOT NULL DEFAULT 'WALK_IN',
  "followUpDate" TIMESTAMP(3),
  "assignedStaffUserId" TEXT,
  "assignedStaffName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "notes" TEXT,
  "convertedApplicationId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admission_enquiries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "admission_enquiries_institutionId_enquiryNumber_key"
  ON "admission_enquiries"("institutionId", "enquiryNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "admission_enquiries_id_institutionId_key"
  ON "admission_enquiries"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "admission_enquiries_institutionId_status_idx"
  ON "admission_enquiries"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "admission_enquiries_institutionId_followUpDate_idx"
  ON "admission_enquiries"("institutionId", "followUpDate");

ALTER TABLE "admission_applications"
  ADD COLUMN IF NOT EXISTS "assessmentDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "assessmentScore" DECIMAL(5,2),
  ADD COLUMN IF NOT EXISTS "assessmentStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "assessmentRemarks" TEXT,
  ADD COLUMN IF NOT EXISTS "interviewerName" TEXT,
  ADD COLUMN IF NOT EXISTS "preferredSectionId" UUID;

ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "medicalConditions" TEXT,
  ADD COLUMN IF NOT EXISTS "allergies" TEXT,
  ADD COLUMN IF NOT EXISTS "doctorName" TEXT,
  ADD COLUMN IF NOT EXISTS "doctorPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "authorisedPickupJson" TEXT;

ALTER TABLE "student_documents"
  ADD COLUMN IF NOT EXISTS "institutionId" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "expiryDate" DATE,
  ADD COLUMN IF NOT EXISTS "reminderDate" DATE,
  ADD COLUMN IF NOT EXISTS "verifiedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "remarks" TEXT;

CREATE INDEX IF NOT EXISTS "student_documents_institutionId_verificationStatus_idx"
  ON "student_documents"("institutionId", "verificationStatus");

-- Safe additive backfill for existing student_documents rows (only updates NULL institutionId)
UPDATE "student_documents" d
SET "institutionId" = s."institutionId"
FROM "students" s
WHERE d."studentId" = s."id"
  AND d."institutionId" IS NULL
  AND s."institutionId" IS NOT NULL;

-- RLS, public API REVOKE, and runtime role GRANTs for admission_enquiries
DO $$
BEGIN
  ALTER TABLE public."admission_enquiries" ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public."admission_enquiries" FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public."admission_enquiries" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public."admission_enquiries" FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."admission_enquiries" TO erp_app_user;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'admission_enquiries' AND policyname = 'tenant_isolation_erp_user'
    ) THEN
      CREATE POLICY tenant_isolation_erp_user ON public."admission_enquiries"
        FOR ALL TO erp_app_user
        USING ("institutionId"::text = current_setting('app.current_tenant_id', true))
        WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_super_admin') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."admission_enquiries" TO erp_super_admin;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'admission_enquiries' AND policyname = 'super_admin_platform_all'
    ) THEN
      CREATE POLICY super_admin_platform_all ON public."admission_enquiries"
        FOR ALL TO erp_super_admin
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;
END
$$;
