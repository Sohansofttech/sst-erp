-- CreateTable
CREATE TABLE IF NOT EXISTS "student_import_jobs" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorReportJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "student_import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "student_import_jobs_institutionId_createdAt_idx"
ON "student_import_jobs"("institutionId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "student_import_jobs_institutionId_status_idx"
ON "student_import_jobs"("institutionId", "status");
