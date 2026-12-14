-- Purely additive local/dev migration for Teacher Portal profile tables.
-- Safe to re-run (uses IF NOT EXISTS / duplicate_object guards); drops or alters zero existing tables/data.

DO $$
BEGIN
  CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "StaffEmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'VISITING');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'INACTIVE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "Staff" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "userId" TEXT,
  "staffEmployeeId" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT NOT NULL DEFAULT '',
  "departmentId" TEXT,
  "designation" TEXT NOT NULL DEFAULT 'Faculty',
  "employmentType" "StaffEmploymentType" NOT NULL DEFAULT 'FULL_TIME',
  "qualification" TEXT,
  "joiningDate" TIMESTAMP(3),
  "gender" "Gender",
  "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
  "dateOfBirth" TIMESTAMP(3),
  "bloodGroup" TEXT,
  "nationality" TEXT,
  "maritalStatus" TEXT,
  "personalEmail" TEXT,
  "experienceYears" DOUBLE PRECISION,
  "previousInstitution" TEXT,
  "reportingManager" TEXT,
  "staffCategory" TEXT,
  "presentAddress" TEXT,
  "permanentAddress" TEXT,
  "emergencyContactName" TEXT,
  "emergencyContactRelationship" TEXT,
  "emergencyContactPhone" TEXT,
  "emergencyContactEmail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Staff_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Staff"
  ADD COLUMN IF NOT EXISTS "dateOfBirth" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "bloodGroup" TEXT,
  ADD COLUMN IF NOT EXISTS "nationality" TEXT,
  ADD COLUMN IF NOT EXISTS "maritalStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "personalEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "experienceYears" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "previousInstitution" TEXT,
  ADD COLUMN IF NOT EXISTS "reportingManager" TEXT,
  ADD COLUMN IF NOT EXISTS "staffCategory" TEXT,
  ADD COLUMN IF NOT EXISTS "presentAddress" TEXT,
  ADD COLUMN IF NOT EXISTS "permanentAddress" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContactName" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContactRelationship" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContactPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContactEmail" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Staff_userId_key" ON "Staff"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_institutionId_staffEmployeeId_key" ON "Staff"("institutionId", "staffEmployeeId");
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_institutionId_email_key" ON "Staff"("institutionId", "email");
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_id_institutionId_key" ON "Staff"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "Staff_institutionId_status_idx" ON "Staff"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "Staff_departmentId_institutionId_idx" ON "Staff"("departmentId", "institutionId");

CREATE TABLE IF NOT EXISTS "teacher_qualifications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "staffId" UUID NOT NULL,
  "degree" TEXT,
  "specialization" TEXT,
  "collegeOrUniversity" TEXT,
  "passingYear" INTEGER,
  "grade" TEXT,
  "certificateUrl" TEXT,
  "previousRole" TEXT,
  "subjectsTaught" TEXT,
  "achievements" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "teacher_qualifications_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  ALTER TABLE "teacher_qualifications"
    ADD CONSTRAINT "teacher_qualifications_staff_fk"
    FOREIGN KEY ("staffId", "institutionId")
    REFERENCES "Staff"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "teacher_qualifications_institutionId_staffId_idx"
  ON "teacher_qualifications"("institutionId", "staffId");

CREATE TABLE IF NOT EXISTS "teacher_documents" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "staffId" UUID NOT NULL,
  "documentType" TEXT NOT NULL,
  "title" TEXT,
  "fileName" TEXT,
  "fileUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "verificationNote" TEXT,
  "uploadedAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "teacher_documents_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  ALTER TABLE "teacher_documents"
    ADD CONSTRAINT "teacher_documents_staff_fk"
    FOREIGN KEY ("staffId", "institutionId")
    REFERENCES "Staff"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "teacher_documents_institutionId_staffId_status_idx"
  ON "teacher_documents"("institutionId", "staffId", "status");

CREATE TABLE IF NOT EXISTS "teacher_bank_information" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "staffId" UUID NOT NULL,
  "accountHolderName" TEXT,
  "bankName" TEXT,
  "accountNumber" TEXT,
  "ifscCode" TEXT,
  "branch" TEXT,
  "proofUrl" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "teacher_bank_information_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  ALTER TABLE "teacher_bank_information"
    ADD CONSTRAINT "teacher_bank_information_staff_fk"
    FOREIGN KEY ("staffId", "institutionId")
    REFERENCES "Staff"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "teacher_bank_information_staffId_key"
  ON "teacher_bank_information"("staffId");
CREATE UNIQUE INDEX IF NOT EXISTS "teacher_bank_information_institutionId_staffId_key"
  ON "teacher_bank_information"("institutionId", "staffId");
CREATE UNIQUE INDEX IF NOT EXISTS "teacher_bank_information_staffId_institutionId_key"
  ON "teacher_bank_information"("staffId", "institutionId");

CREATE TABLE IF NOT EXISTS "teacher_profile_correction_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "staffId" UUID NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "fieldName" TEXT NOT NULL,
  "currentValue" TEXT,
  "requestedValue" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewNote" TEXT,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "teacher_profile_correction_requests_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  ALTER TABLE "teacher_profile_correction_requests"
    ADD CONSTRAINT "teacher_profile_correction_requests_staff_fk"
    FOREIGN KEY ("staffId", "institutionId")
    REFERENCES "Staff"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "teacher_profile_correction_requests_institutionId_staffId_status_createdAt_idx"
  ON "teacher_profile_correction_requests"("institutionId", "staffId", "status", "createdAt");
