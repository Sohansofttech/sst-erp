-- CreateEnum
CREATE TYPE "PeriodType" AS ENUM ('TEACHING', 'BREAK', 'ASSEMBLY', 'LAB');

-- CreateTable
CREATE TABLE "PeriodConfig" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "academicTermId" UUID,
    "periodNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "type" "PeriodType" NOT NULL DEFAULT 'TEACHING',
    "isBreak" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PeriodConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PeriodConfig_academicYearId_periodNumber_key" ON "PeriodConfig"("academicYearId", "periodNumber");
CREATE UNIQUE INDEX "PeriodConfig_id_institutionId_key" ON "PeriodConfig"("id", "institutionId");
CREATE INDEX "PeriodConfig_institutionId_isActive_idx" ON "PeriodConfig"("institutionId", "isActive");
CREATE INDEX "PeriodConfig_academicYearId_institutionId_idx" ON "PeriodConfig"("academicYearId", "institutionId");
CREATE INDEX "PeriodConfig_academicTermId_institutionId_idx" ON "PeriodConfig"("academicTermId", "institutionId");

-- AddForeignKey
ALTER TABLE "PeriodConfig" ADD CONSTRAINT "PeriodConfig_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PeriodConfig" ADD CONSTRAINT "PeriodConfig_academicYearId_institutionId_fkey" FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PeriodConfig" ADD CONSTRAINT "PeriodConfig_academicTermId_institutionId_fkey" FOREIGN KEY ("academicTermId", "institutionId") REFERENCES "academic_terms"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
