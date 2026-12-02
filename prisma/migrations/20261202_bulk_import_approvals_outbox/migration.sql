-- Additive migration for Bulk Student Import approvals, staged records, and async email outbox
ALTER TABLE "student_import_jobs"
  ADD COLUMN IF NOT EXISTS "submittedForApprovalAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "submittedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "approvalSummaryStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED';

CREATE INDEX IF NOT EXISTS "student_import_jobs_institutionId_approvalSummaryStatus_idx"
  ON "student_import_jobs"("institutionId", "approvalSummaryStatus");

CREATE TABLE IF NOT EXISTS "student_import_records" (
  "id" UUID NOT NULL,
  "institutionId" UUID NOT NULL,
  "importJobId" UUID NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "operation" TEXT NOT NULL,
  "approvalStatus" TEXT NOT NULL DEFAULT 'DRAFT',
  "studentId" UUID,
  "fullName" TEXT NOT NULL,
  "rollNumber" TEXT NOT NULL,
  "admissionNumber" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "gender" TEXT,
  "dateOfBirth" TIMESTAMP(3),
  "academicYearId" UUID,
  "academicYearName" TEXT,
  "courseId" UUID,
  "courseCode" TEXT,
  "departmentId" UUID,
  "departmentName" TEXT,
  "semester" INTEGER NOT NULL DEFAULT 1,
  "section" TEXT NOT NULL DEFAULT 'A',
  "batch" TEXT,
  "addressLine" TEXT,
  "city" TEXT,
  "state" TEXT,
  "postalCode" TEXT,
  "changedFieldsJson" TEXT,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "reviewedByUserId" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "accountProvisionStatus" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "student_import_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_import_records_importJobId_fkey"
    FOREIGN KEY ("importJobId") REFERENCES "student_import_jobs"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_import_records_institutionId_importJobId_rowNumber_key"
  ON "student_import_records"("institutionId", "importJobId", "rowNumber");

CREATE INDEX IF NOT EXISTS "student_import_records_institutionId_approvalStatus_createdAt_idx"
  ON "student_import_records"("institutionId", "approvalStatus", "createdAt");

CREATE INDEX IF NOT EXISTS "student_import_records_institutionId_importJobId_approvalStatus_idx"
  ON "student_import_records"("institutionId", "importJobId", "approvalStatus");

CREATE INDEX IF NOT EXISTS "student_import_records_institutionId_studentId_idx"
  ON "student_import_records"("institutionId", "studentId");

CREATE TABLE IF NOT EXISTS "email_outbox_jobs" (
  "id" UUID NOT NULL,
  "institutionId" UUID NOT NULL,
  "studentImportRecordId" UUID,
  "studentId" UUID,
  "userId" UUID,
  "recipientEmail" TEXT NOT NULL,
  "recipientName" TEXT,
  "purpose" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "payloadJson" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "providerUsed" TEXT,
  "providerMessageId" TEXT,
  "lastError" TEXT,
  "lastAttemptAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "nextRetryAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "email_outbox_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "email_outbox_jobs_studentImportRecordId_fkey"
    FOREIGN KEY ("studentImportRecordId") REFERENCES "student_import_records"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "email_outbox_jobs_institutionId_status_createdAt_idx"
  ON "email_outbox_jobs"("institutionId", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "email_outbox_jobs_institutionId_studentImportRecordId_idx"
  ON "email_outbox_jobs"("institutionId", "studentImportRecordId");

CREATE INDEX IF NOT EXISTS "email_outbox_jobs_status_nextRetryAt_idx"
  ON "email_outbox_jobs"("status", "nextRetryAt");
