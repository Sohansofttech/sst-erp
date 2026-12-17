-- Reconcile missing schema tables, enums, columns, backfill, grants, and RLS policies
-- Safe, additive, non-destructive migration. Execute inside a transaction.
BEGIN;

-- 1. Create missing PostgreSQL ENUM types idempotently
DO $$ BEGIN CREATE TYPE "AssessmentContext" AS ENUM ('EXAMINATION', 'INTERNAL_ASSESSMENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE', 'EXCUSED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ExamHallStatus" AS ENUM ('AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'INACTIVE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ExamStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ExamType" AS ENUM ('INTERNAL', 'MID_TERM', 'END_TERM', 'SUPPLEMENTARY', 'PRACTICAL', 'MODEL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "FacultyAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'ON_LEAVE', 'HALF_DAY', 'LATE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "GuardianRelationship" AS ENUM ('FATHER', 'MOTHER', 'LOCAL_GUARDIAN', 'LEGAL_GUARDIAN', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "GuardianStatus" AS ENUM ('ACTIVE', 'INACTIVE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "IAAssessmentStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ACTIVE', 'SUBMITTED', 'LOCKED', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "IAAssessmentType" AS ENUM ('THEORY_TEST', 'PRACTICAL_LAB', 'ASSIGNMENT', 'QUIZ', 'PROJECT_SEMINAR', 'VIVA'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "MarkAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'MALPRACTICE', 'EXEMPTED', 'WITHHELD'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "MarksSheetStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'LOCKED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "OverrideStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "OverrideType" AS ENUM ('ATTENDANCE_CONDONATION', 'FEE_CONCESSION', 'DISCIPLINARY_CLEARANCE', 'ACADEMIC_EXEMPTION', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PeriodType" AS ENUM ('TEACHING', 'BREAK', 'ASSEMBLY', 'LAB'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ResultBatchStatus" AS ENUM ('DRAFT', 'PROCESSING', 'GENERATED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'REJECTED', 'WITHHELD'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ResultType" AS ENUM ('REGULAR', 'REVALUATION', 'SUPPLEMENTARY', 'SPECIAL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SemesterResultStatus" AS ENUM ('PASS', 'FAIL', 'PROMOTED_WITH_BACKLOG', 'WITHHELD', 'ABSENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Create 44 missing tables in dependency order
CREATE TABLE IF NOT EXISTS "Guardian" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "userId" TEXT,
  "guardianUniqueId" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "relationship" "GuardianRelationship" NOT NULL DEFAULT 'OTHER'::"GuardianRelationship",
  "phone" TEXT NOT NULL,
  "alternatePhone" TEXT,
  "email" TEXT,
  "addressLine" TEXT,
  "city" TEXT,
  "state" TEXT,
  "postalCode" TEXT,
  "occupation" TEXT,
  "company" TEXT,
  "status" "GuardianStatus" NOT NULL DEFAULT 'ACTIVE'::"GuardianStatus",
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("userId"),
  UNIQUE ("institutionId", "guardianUniqueId"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "Guardian_institutionId_status_idx_0" ON "Guardian" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "Guardian_institutionId_phone_idx_1" ON "Guardian" ("institutionId", "phone");

CREATE TABLE IF NOT EXISTS "StudentGuardian" (
  "studentId" TEXT NOT NULL,
  "guardianId" UUID NOT NULL,
  "institutionId" TEXT NOT NULL,
  "relationship" "GuardianRelationship" NOT NULL DEFAULT 'OTHER'::"GuardianRelationship",
  "isEmergencyContact" BOOLEAN NOT NULL DEFAULT false,
  "canPickup" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("studentId", "guardianId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("guardianId", "institutionId") REFERENCES "Guardian"("id", "institutionId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StudentGuardian_guardianId_institutionId_idx_0" ON "StudentGuardian" ("guardianId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentGuardian_studentId_institutionId_idx_1" ON "StudentGuardian" ("studentId", "institutionId");

CREATE TABLE IF NOT EXISTS "FacultySubjectAssignment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "staffId" UUID NOT NULL,
  "subjectId" TEXT NOT NULL,
  "sectionId" UUID NOT NULL,
  "isPrimary" BOOLEAN NOT NULL DEFAULT true,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("academicYearId", "staffId", "subjectId", "sectionId"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FacultySubjectAssignment_staffId_academicYearId_idx_0" ON "FacultySubjectAssignment" ("staffId", "academicYearId");
CREATE INDEX IF NOT EXISTS "FacultySubjectAssignment_institutionId_academicYearId_idx_1" ON "FacultySubjectAssignment" ("institutionId", "academicYearId");
CREATE INDEX IF NOT EXISTS "FacultySubjectAssignment_subjectId_institutionId_idx_2" ON "FacultySubjectAssignment" ("subjectId", "institutionId");
CREATE INDEX IF NOT EXISTS "FacultySubjectAssignment_sectionId_institutionId_idx_3" ON "FacultySubjectAssignment" ("sectionId", "institutionId");

CREATE TABLE IF NOT EXISTS "PeriodConfig" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "periodNumber" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "type" "PeriodType" NOT NULL DEFAULT 'TEACHING'::"PeriodType",
  "isBreak" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("academicYearId", "periodNumber"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PeriodConfig_institutionId_isActive_idx_0" ON "PeriodConfig" ("institutionId", "isActive");
CREATE INDEX IF NOT EXISTS "PeriodConfig_academicYearId_institutionId_idx_1" ON "PeriodConfig" ("academicYearId", "institutionId");
CREATE INDEX IF NOT EXISTS "PeriodConfig_academicTermId_institutionId_idx_2" ON "PeriodConfig" ("academicTermId", "institutionId");

CREATE TABLE IF NOT EXISTS "AttendanceThresholdConfig" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT,
  "academicTermId" UUID,
  "courseId" TEXT,
  "classId" UUID,
  "minAttendancePercentage" NUMERIC(5, 2) NOT NULL DEFAULT 75.00,
  "warningAttendancePercentage" NUMERIC(5, 2) NOT NULL DEFAULT 65.00,
  "medicalConcessionPercentage" NUMERIC(5, 2),
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AttendanceThresholdConfig_institutionId_isActive_idx_0" ON "AttendanceThresholdConfig" ("institutionId", "isActive");
CREATE INDEX IF NOT EXISTS "AttendanceThresholdConfig_institutionId_courseId_classId_idx_1" ON "AttendanceThresholdConfig" ("institutionId", "courseId", "classId");

CREATE TABLE IF NOT EXISTS "StudentAttendance" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "classId" UUID NOT NULL,
  "sectionId" UUID NOT NULL,
  "subjectId" TEXT,
  "timetableSlotId" TEXT,
  "periodConfigId" UUID,
  "markedByStaffId" UUID NOT NULL,
  "date" DATE NOT NULL,
  "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT'::"AttendanceStatus",
  "session" TEXT,
  "remarks" TEXT,
  "isCorrected" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("timetableSlotId") REFERENCES "timetable_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("periodConfigId", "institutionId") REFERENCES "PeriodConfig"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("markedByStaffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StudentAttendance_institutionId_classId_sectionId_date_idx_0" ON "StudentAttendance" ("institutionId", "classId", "sectionId", "date");
CREATE INDEX IF NOT EXISTS "StudentAttendance_studentId_date_idx_1" ON "StudentAttendance" ("studentId", "date");
CREATE INDEX IF NOT EXISTS "StudentAttendance_markedByStaffId_date_idx_2" ON "StudentAttendance" ("markedByStaffId", "date");
CREATE INDEX IF NOT EXISTS "StudentAttendance_subjectId_institutionId_idx_3" ON "StudentAttendance" ("subjectId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentAttendance_timetableSlotId_institutionId_idx_4" ON "StudentAttendance" ("timetableSlotId", "institutionId");

CREATE TABLE IF NOT EXISTS "AttendanceCorrectionAudit" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "attendanceId" UUID NOT NULL,
  "previousStatus" "AttendanceStatus" NOT NULL,
  "newStatus" "AttendanceStatus" NOT NULL,
  "reason" TEXT NOT NULL,
  "correctedByUserId" TEXT NOT NULL,
  "correctedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("attendanceId", "institutionId") REFERENCES "StudentAttendance"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("correctedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AttendanceCorrectionAudit_attendanceId_institutionId_idx_0" ON "AttendanceCorrectionAudit" ("attendanceId", "institutionId");
CREATE INDEX IF NOT EXISTS "AttendanceCorrectionAudit_institutionId_correctedAt_idx_1" ON "AttendanceCorrectionAudit" ("institutionId", "correctedAt");
CREATE INDEX IF NOT EXISTS "AttendanceCorrectionAudit_correctedByUserId_idx_2" ON "AttendanceCorrectionAudit" ("correctedByUserId");

CREATE TABLE IF NOT EXISTS "FacultyAttendance" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "staffId" UUID NOT NULL,
  "date" DATE NOT NULL,
  "checkInTime" TIMESTAMP(3),
  "checkOutTime" TIMESTAMP(3),
  "workingMinutes" INTEGER,
  "status" "FacultyAttendanceStatus" NOT NULL DEFAULT 'PRESENT'::"FacultyAttendanceStatus",
  "remarks" TEXT,
  "verifiedByUserId" TEXT,
  "verificationNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("staffId", "date"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("verifiedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FacultyAttendance_institutionId_date_idx_0" ON "FacultyAttendance" ("institutionId", "date");
CREATE INDEX IF NOT EXISTS "FacultyAttendance_staffId_institutionId_idx_1" ON "FacultyAttendance" ("staffId", "institutionId");

CREATE TABLE IF NOT EXISTS "ExamHall" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "building" TEXT NOT NULL,
  "floor" TEXT,
  "capacity" INTEGER NOT NULL,
  "facilities" TEXT,
  "status" "ExamHallStatus" NOT NULL DEFAULT 'AVAILABLE'::"ExamHallStatus",
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "code"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ExamHall_institutionId_status_idx_0" ON "ExamHall" ("institutionId", "status");

CREATE TABLE IF NOT EXISTS "Examination" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "type" "ExamType" NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "registrationDeadline" TIMESTAMP(3),
  "status" "ExamStatus" NOT NULL DEFAULT 'DRAFT'::"ExamStatus",
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "code"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "Examination_institutionId_status_idx_0" ON "Examination" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "Examination_academicYearId_institutionId_idx_1" ON "Examination" ("academicYearId", "institutionId");
CREATE INDEX IF NOT EXISTS "Examination_academicTermId_institutionId_idx_2" ON "Examination" ("academicTermId", "institutionId");

CREATE TABLE IF NOT EXISTS "ExamSubjectSlot" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "examinationId" UUID NOT NULL,
  "subjectId" TEXT NOT NULL,
  "classId" UUID NOT NULL,
  "sectionId" UUID,
  "examHallId" UUID,
  "invigilatorStaffId" UUID,
  "examDate" DATE NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "maxMarks" NUMERIC(5, 2) NOT NULL,
  "passingMarks" NUMERIC(5, 2) NOT NULL,
  "session" TEXT,
  "status" "ExamStatus" NOT NULL DEFAULT 'SCHEDULED'::"ExamStatus",
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("id", "examinationId", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("examinationId", "institutionId") REFERENCES "Examination"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("examHallId", "institutionId") REFERENCES "ExamHall"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("invigilatorStaffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_examinationId_institutionId_idx_0" ON "ExamSubjectSlot" ("examinationId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_subjectId_institutionId_idx_1" ON "ExamSubjectSlot" ("subjectId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_classId_institutionId_idx_2" ON "ExamSubjectSlot" ("classId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_sectionId_institutionId_idx_3" ON "ExamSubjectSlot" ("sectionId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_examHallId_institutionId_idx_4" ON "ExamSubjectSlot" ("examHallId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_invigilatorStaffId_institutionId_idx_5" ON "ExamSubjectSlot" ("invigilatorStaffId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_institutionId_examDate_idx_6" ON "ExamSubjectSlot" ("institutionId", "examDate");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_examHallId_examDate_startTime_idx_7" ON "ExamSubjectSlot" ("examHallId", "examDate", "startTime");
CREATE INDEX IF NOT EXISTS "ExamSubjectSlot_classId_sectionId_examDate_startTime_idx_8" ON "ExamSubjectSlot" ("classId", "sectionId", "examDate", "startTime");

CREATE TABLE IF NOT EXISTS "ExamEligibilityOverride" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "examinationId" UUID NOT NULL,
  "examSubjectSlotId" UUID,
  "studentId" TEXT NOT NULL,
  "type" "OverrideType" NOT NULL,
  "reason" TEXT NOT NULL,
  "previousStatus" TEXT,
  "status" "OverrideStatus" NOT NULL DEFAULT 'PENDING'::"OverrideStatus",
  "requestedByUserId" TEXT NOT NULL,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("examinationId", "institutionId") REFERENCES "Examination"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("examSubjectSlotId", "examinationId", "institutionId") REFERENCES "ExamSubjectSlot"("id", "examinationId", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("requestedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ExamEligibilityOverride_institutionId_status_idx_0" ON "ExamEligibilityOverride" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "ExamEligibilityOverride_examinationId_studentId_idx_1" ON "ExamEligibilityOverride" ("examinationId", "studentId");
CREATE INDEX IF NOT EXISTS "ExamEligibilityOverride_studentId_institutionId_idx_2" ON "ExamEligibilityOverride" ("studentId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamEligibilityOverride_examSubjectSlotId_institutionId_idx_3" ON "ExamEligibilityOverride" ("examSubjectSlotId", "institutionId");
CREATE INDEX IF NOT EXISTS "ExamEligibilityOverride_requestedByUserId_idx_4" ON "ExamEligibilityOverride" ("requestedByUserId");
CREATE INDEX IF NOT EXISTS "ExamEligibilityOverride_approvedByUserId_idx_5" ON "ExamEligibilityOverride" ("approvedByUserId");

CREATE TABLE IF NOT EXISTS "IAAssessment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "courseId" TEXT NOT NULL,
  "classId" UUID NOT NULL,
  "sectionId" UUID NOT NULL,
  "subjectId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "type" "IAAssessmentType" NOT NULL,
  "assessmentDate" DATE NOT NULL,
  "maxMarks" NUMERIC(5, 2) NOT NULL,
  "passingMarks" NUMERIC(5, 2),
  "weightagePercentage" NUMERIC(5, 2),
  "status" "IAAssessmentStatus" NOT NULL DEFAULT 'DRAFT'::"IAAssessmentStatus",
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("sectionId", "subjectId", "code"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "IAAssessment_institutionId_status_idx_0" ON "IAAssessment" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "IAAssessment_academicYearId_institutionId_idx_1" ON "IAAssessment" ("academicYearId", "institutionId");
CREATE INDEX IF NOT EXISTS "IAAssessment_courseId_classId_sectionId_idx_2" ON "IAAssessment" ("courseId", "classId", "sectionId");
CREATE INDEX IF NOT EXISTS "IAAssessment_subjectId_institutionId_idx_3" ON "IAAssessment" ("subjectId", "institutionId");
CREATE INDEX IF NOT EXISTS "IAAssessment_createdById_institutionId_idx_4" ON "IAAssessment" ("createdById", "institutionId");

CREATE TABLE IF NOT EXISTS "IAComponent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "assessmentId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT,
  "maxMarks" NUMERIC(5, 2) NOT NULL,
  "weightagePercentage" NUMERIC(5, 2) NOT NULL,
  "passingMarks" NUMERIC(5, 2),
  "displayOrder" INTEGER NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("assessmentId", "name"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("assessmentId", "institutionId") REFERENCES "IAAssessment"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "IAComponent_assessmentId_institutionId_idx_0" ON "IAComponent" ("assessmentId", "institutionId");
CREATE INDEX IF NOT EXISTS "IAComponent_institutionId_isActive_idx_1" ON "IAComponent" ("institutionId", "isActive");

CREATE TABLE IF NOT EXISTS "MarksSheet" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "contextType" "AssessmentContext" NOT NULL,
  "examinationId" UUID,
  "examSubjectSlotId" UUID,
  "iaAssessmentId" UUID,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "courseId" TEXT NOT NULL,
  "classId" UUID NOT NULL,
  "sectionId" UUID NOT NULL,
  "subjectId" TEXT NOT NULL,
  "evaluatedByStaffId" UUID NOT NULL,
  "submittedByUserId" TEXT,
  "reviewedByUserId" TEXT,
  "status" "MarksSheetStatus" NOT NULL DEFAULT 'DRAFT'::"MarksSheetStatus",
  "submittedAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "isLocked" BOOLEAN NOT NULL DEFAULT false,
  "lockedAt" TIMESTAMP(3),
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("examinationId", "institutionId") REFERENCES "Examination"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("examSubjectSlotId", "examinationId", "institutionId") REFERENCES "ExamSubjectSlot"("id", "examinationId", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("iaAssessmentId", "institutionId") REFERENCES "IAAssessment"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("evaluatedByStaffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("reviewedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "MarksSheet_institutionId_status_idx_0" ON "MarksSheet" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "MarksSheet_academicYearId_institutionId_idx_1" ON "MarksSheet" ("academicYearId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_courseId_classId_sectionId_idx_2" ON "MarksSheet" ("courseId", "classId", "sectionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_subjectId_institutionId_idx_3" ON "MarksSheet" ("subjectId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_evaluatedByStaffId_institutionId_idx_4" ON "MarksSheet" ("evaluatedByStaffId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_examinationId_institutionId_idx_5" ON "MarksSheet" ("examinationId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_examSubjectSlotId_institutionId_idx_6" ON "MarksSheet" ("examSubjectSlotId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_iaAssessmentId_institutionId_idx_7" ON "MarksSheet" ("iaAssessmentId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksSheet_submittedByUserId_idx_8" ON "MarksSheet" ("submittedByUserId");
CREATE INDEX IF NOT EXISTS "MarksSheet_reviewedByUserId_idx_9" ON "MarksSheet" ("reviewedByUserId");

CREATE TABLE IF NOT EXISTS "StudentAssessmentMark" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "marksSheetId" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "attendance" "MarkAttendanceStatus" NOT NULL DEFAULT 'PRESENT'::"MarkAttendanceStatus",
  "marksObtained" NUMERIC(5, 2),
  "maxMarks" NUMERIC(5, 2) NOT NULL,
  "percentage" NUMERIC(5, 2),
  "isPassed" BOOLEAN,
  "graceMarks" NUMERIC(5, 2) DEFAULT 0.00,
  "isModerated" BOOLEAN NOT NULL DEFAULT false,
  "moderatedMarks" NUMERIC(5, 2),
  "moderationReason" TEXT,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("marksSheetId", "studentId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("marksSheetId", "institutionId") REFERENCES "MarksSheet"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StudentAssessmentMark_studentId_institutionId_idx_0" ON "StudentAssessmentMark" ("studentId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentAssessmentMark_marksSheetId_institutionId_idx_1" ON "StudentAssessmentMark" ("marksSheetId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentAssessmentMark_institutionId_attendance_idx_2" ON "StudentAssessmentMark" ("institutionId", "attendance");

CREATE TABLE IF NOT EXISTS "StudentComponentScore" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "assessmentMarkId" UUID NOT NULL,
  "componentId" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "marksObtained" NUMERIC(5, 2),
  "maxMarks" NUMERIC(5, 2) NOT NULL,
  "isAbsent" BOOLEAN NOT NULL DEFAULT false,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("assessmentMarkId", "componentId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("assessmentMarkId", "institutionId") REFERENCES "StudentAssessmentMark"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("componentId", "institutionId") REFERENCES "IAComponent"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StudentComponentScore_componentId_institutionId_idx_0" ON "StudentComponentScore" ("componentId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentComponentScore_studentId_institutionId_idx_1" ON "StudentComponentScore" ("studentId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentComponentScore_assessmentMarkId_institutionId_idx_2" ON "StudentComponentScore" ("assessmentMarkId", "institutionId");

CREATE TABLE IF NOT EXISTS "MarksAuditLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "assessmentMarkId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "previousMarks" NUMERIC(5, 2),
  "newMarks" NUMERIC(5, 2),
  "previousAttendance" "MarkAttendanceStatus",
  "newAttendance" "MarkAttendanceStatus",
  "reason" TEXT NOT NULL,
  "changedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("assessmentMarkId", "institutionId") REFERENCES "StudentAssessmentMark"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("changedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "MarksAuditLog_assessmentMarkId_institutionId_idx_0" ON "MarksAuditLog" ("assessmentMarkId", "institutionId");
CREATE INDEX IF NOT EXISTS "MarksAuditLog_changedByUserId_idx_1" ON "MarksAuditLog" ("changedByUserId");
CREATE INDEX IF NOT EXISTS "MarksAuditLog_institutionId_createdAt_idx_2" ON "MarksAuditLog" ("institutionId", "createdAt");

CREATE TABLE IF NOT EXISTS "GradingScale" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "courseId" TEXT,
  "name" TEXT NOT NULL,
  "grade" TEXT NOT NULL,
  "minPercentage" NUMERIC(5, 2) NOT NULL,
  "maxPercentage" NUMERIC(5, 2) NOT NULL,
  "gradePoint" NUMERIC(4, 2) NOT NULL,
  "description" TEXT,
  "isPassing" BOOLEAN NOT NULL DEFAULT true,
  "displayOrder" INTEGER NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("institutionId", "courseId", "grade"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "GradingScale_institutionId_isActive_idx_0" ON "GradingScale" ("institutionId", "isActive");
CREATE INDEX IF NOT EXISTS "GradingScale_courseId_institutionId_idx_1" ON "GradingScale" ("courseId", "institutionId");

CREATE TABLE IF NOT EXISTS "ResultBatch" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "courseId" TEXT NOT NULL,
  "classId" UUID NOT NULL,
  "examinationId" UUID,
  "batchName" TEXT NOT NULL,
  "batchNumber" TEXT NOT NULL,
  "resultType" "ResultType" NOT NULL DEFAULT 'REGULAR'::"ResultType",
  "status" "ResultBatchStatus" NOT NULL DEFAULT 'DRAFT'::"ResultBatchStatus",
  "totalStudents" INTEGER NOT NULL DEFAULT 0,
  "passedStudents" INTEGER NOT NULL DEFAULT 0,
  "failedStudents" INTEGER NOT NULL DEFAULT 0,
  "passPercentage" NUMERIC(5, 2),
  "processedAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("institutionId", "batchNumber"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("examinationId", "institutionId") REFERENCES "Examination"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ResultBatch_institutionId_status_idx_0" ON "ResultBatch" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "ResultBatch_academicYearId_institutionId_idx_1" ON "ResultBatch" ("academicYearId", "institutionId");
CREATE INDEX IF NOT EXISTS "ResultBatch_courseId_classId_idx_2" ON "ResultBatch" ("courseId", "classId");
CREATE INDEX IF NOT EXISTS "ResultBatch_examinationId_institutionId_idx_3" ON "ResultBatch" ("examinationId", "institutionId");
CREATE INDEX IF NOT EXISTS "ResultBatch_approvedByUserId_idx_4" ON "ResultBatch" ("approvedByUserId");

CREATE TABLE IF NOT EXISTS "StudentSemesterResult" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "resultBatchId" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "academicTermId" UUID,
  "courseId" TEXT NOT NULL,
  "classId" UUID NOT NULL,
  "sectionId" UUID,
  "semester" INTEGER NOT NULL,
  "totalCreditsOffered" NUMERIC(5, 2) NOT NULL,
  "totalCreditsEarned" NUMERIC(5, 2) NOT NULL,
  "totalQualityPoints" NUMERIC(7, 2) NOT NULL,
  "sgpa" NUMERIC(4, 2) NOT NULL,
  "cgpa" NUMERIC(4, 2),
  "status" "SemesterResultStatus" NOT NULL DEFAULT 'PASS'::"SemesterResultStatus",
  "classification" TEXT,
  "backlogsCount" INTEGER NOT NULL DEFAULT 0,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("resultBatchId", "studentId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("resultBatchId", "institutionId") REFERENCES "ResultBatch"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicTermId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StudentSemesterResult_studentId_academicYearId_semester_idx_0" ON "StudentSemesterResult" ("studentId", "academicYearId", "semester");
CREATE INDEX IF NOT EXISTS "StudentSemesterResult_institutionId_status_idx_1" ON "StudentSemesterResult" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "StudentSemesterResult_courseId_classId_sectionId_idx_2" ON "StudentSemesterResult" ("courseId", "classId", "sectionId");
CREATE INDEX IF NOT EXISTS "StudentSemesterResult_resultBatchId_institutionId_idx_3" ON "StudentSemesterResult" ("resultBatchId", "institutionId");

CREATE TABLE IF NOT EXISTS "StudentSubjectResult" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "semesterResultId" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "internalMarks" NUMERIC(5, 2),
  "externalMarks" NUMERIC(5, 2),
  "totalMarks" NUMERIC(5, 2) NOT NULL,
  "maxMarks" NUMERIC(5, 2) NOT NULL,
  "percentage" NUMERIC(5, 2) NOT NULL,
  "grade" TEXT NOT NULL,
  "gradePoint" NUMERIC(4, 2) NOT NULL,
  "credits" INTEGER NOT NULL,
  "qualityPoints" NUMERIC(6, 2) NOT NULL,
  "isPassed" BOOLEAN NOT NULL DEFAULT true,
  "attemptsCount" INTEGER NOT NULL DEFAULT 1,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("semesterResultId", "subjectId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("semesterResultId", "institutionId") REFERENCES "StudentSemesterResult"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StudentSubjectResult_studentId_subjectId_idx_0" ON "StudentSubjectResult" ("studentId", "subjectId");
CREATE INDEX IF NOT EXISTS "StudentSubjectResult_subjectId_institutionId_idx_1" ON "StudentSubjectResult" ("subjectId", "institutionId");
CREATE INDEX IF NOT EXISTS "StudentSubjectResult_semesterResultId_institutionId_idx_2" ON "StudentSubjectResult" ("semesterResultId", "institutionId");

CREATE TABLE IF NOT EXISTS "ResultAuditLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "resultBatchId" UUID,
  "semesterResultId" UUID,
  "action" TEXT NOT NULL,
  "previousStatus" TEXT,
  "newStatus" TEXT,
  "previousSgpa" NUMERIC(4, 2),
  "newSgpa" NUMERIC(4, 2),
  "reason" TEXT NOT NULL,
  "changedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("resultBatchId", "institutionId") REFERENCES "ResultBatch"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("semesterResultId", "institutionId") REFERENCES "StudentSemesterResult"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("changedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ResultAuditLog_resultBatchId_institutionId_idx_0" ON "ResultAuditLog" ("resultBatchId", "institutionId");
CREATE INDEX IF NOT EXISTS "ResultAuditLog_semesterResultId_institutionId_idx_1" ON "ResultAuditLog" ("semesterResultId", "institutionId");
CREATE INDEX IF NOT EXISTS "ResultAuditLog_changedByUserId_idx_2" ON "ResultAuditLog" ("changedByUserId");
CREATE INDEX IF NOT EXISTS "ResultAuditLog_institutionId_createdAt_idx_3" ON "ResultAuditLog" ("institutionId", "createdAt");

CREATE TABLE IF NOT EXISTS "PromotionHistory" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "promotionBatchId" UUID NOT NULL,
  "promotionRecordId" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "fromAcademicYearId" TEXT NOT NULL,
  "fromCourseId" TEXT NOT NULL,
  "fromClassId" UUID NOT NULL,
  "fromSectionId" UUID,
  "toAcademicYearId" TEXT NOT NULL,
  "toCourseId" TEXT NOT NULL,
  "toClassId" UUID NOT NULL,
  "toSectionId" UUID,
  "decision" TEXT NOT NULL,
  "cgpaSnapshot" NUMERIC(4, 2),
  "backlogsSnapshot" INTEGER NOT NULL DEFAULT 0,
  "promotedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "executedByUserId" TEXT,
  "remarks" TEXT,
  PRIMARY KEY ("id"),
  UNIQUE ("promotionRecordId"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("promotionRecordId", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("promotionBatchId") REFERENCES "PromotionBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("promotionRecordId") REFERENCES "PromotionStudentRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("fromAcademicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("fromCourseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("fromClassId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("fromSectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("toAcademicYearId", "institutionId") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("toCourseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("toClassId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("toSectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("executedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PromotionHistory_studentId_fromAcademicYearId_idx_0" ON "PromotionHistory" ("studentId", "fromAcademicYearId");
CREATE INDEX IF NOT EXISTS "PromotionHistory_studentId_toAcademicYearId_idx_1" ON "PromotionHistory" ("studentId", "toAcademicYearId");
CREATE INDEX IF NOT EXISTS "PromotionHistory_promotionBatchId_institutionId_idx_2" ON "PromotionHistory" ("promotionBatchId", "institutionId");
CREATE INDEX IF NOT EXISTS "PromotionHistory_institutionId_promotedAt_idx_3" ON "PromotionHistory" ("institutionId", "promotedAt");

CREATE TABLE IF NOT EXISTS "PromotionAuditLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "promotionBatchId" UUID,
  "studentId" TEXT,
  "action" TEXT NOT NULL,
  "previousState" TEXT,
  "newState" TEXT,
  "reason" TEXT NOT NULL,
  "performedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("promotionBatchId") REFERENCES "PromotionBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("performedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PromotionAuditLog_promotionBatchId_institutionId_idx_0" ON "PromotionAuditLog" ("promotionBatchId", "institutionId");
CREATE INDEX IF NOT EXISTS "PromotionAuditLog_studentId_institutionId_idx_1" ON "PromotionAuditLog" ("studentId", "institutionId");
CREATE INDEX IF NOT EXISTS "PromotionAuditLog_performedByUserId_idx_2" ON "PromotionAuditLog" ("performedByUserId");
CREATE INDEX IF NOT EXISTS "PromotionAuditLog_institutionId_createdAt_idx_3" ON "PromotionAuditLog" ("institutionId", "createdAt");

CREATE TABLE IF NOT EXISTS "CertificateNumberConfig" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "templateId" UUID,
  "certificateType" TEXT NOT NULL,
  "prefix" TEXT NOT NULL,
  "suffix" TEXT,
  "includeYear" BOOLEAN NOT NULL DEFAULT true,
  "delimiter" TEXT NOT NULL DEFAULT '/',
  "sequenceLength" INTEGER NOT NULL DEFAULT 4,
  "currentSequence" INTEGER NOT NULL DEFAULT 0,
  "resetPeriod" TEXT DEFAULT 'YEARLY',
  "lastResetYear" INTEGER,
  "lastResetMonth" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("institutionId", "certificateType", "templateId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("templateId") REFERENCES "CertificateTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CertificateNumberConfig_templateId_institutionId_idx_0" ON "CertificateNumberConfig" ("templateId", "institutionId");
CREATE INDEX IF NOT EXISTS "CertificateNumberConfig_institutionId_isActive_idx_1" ON "CertificateNumberConfig" ("institutionId", "isActive");

CREATE TABLE IF NOT EXISTS "CertificateApplication" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "templateId" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "applicationNumber" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "additionalData" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
  "feeCleared" BOOLEAN NOT NULL DEFAULT true,
  "duesCleared" BOOLEAN NOT NULL DEFAULT true,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("institutionId", "applicationNumber"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("templateId") REFERENCES "CertificateTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("reviewedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CertificateApplication_institutionId_status_idx_0" ON "CertificateApplication" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "CertificateApplication_studentId_institutionId_idx_1" ON "CertificateApplication" ("studentId", "institutionId");
CREATE INDEX IF NOT EXISTS "CertificateApplication_templateId_institutionId_idx_2" ON "CertificateApplication" ("templateId", "institutionId");
CREATE INDEX IF NOT EXISTS "CertificateApplication_reviewedByUserId_idx_3" ON "CertificateApplication" ("reviewedByUserId");
CREATE INDEX IF NOT EXISTS "CertificateApplication_approvedByUserId_idx_4" ON "CertificateApplication" ("approvedByUserId");

CREATE TABLE IF NOT EXISTS "CertificateAuditLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "applicationId" UUID,
  "issuedCertificateId" UUID,
  "studentId" TEXT,
  "action" TEXT NOT NULL,
  "previousStatus" TEXT,
  "newStatus" TEXT,
  "reason" TEXT NOT NULL,
  "performedByUserId" TEXT NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("applicationId", "institutionId") REFERENCES "CertificateApplication"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("issuedCertificateId") REFERENCES "IssuedCertificate"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("performedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CertificateAuditLog_applicationId_institutionId_idx_0" ON "CertificateAuditLog" ("applicationId", "institutionId");
CREATE INDEX IF NOT EXISTS "CertificateAuditLog_issuedCertificateId_institutionId_idx_1" ON "CertificateAuditLog" ("issuedCertificateId", "institutionId");
CREATE INDEX IF NOT EXISTS "CertificateAuditLog_studentId_institutionId_idx_2" ON "CertificateAuditLog" ("studentId", "institutionId");
CREATE INDEX IF NOT EXISTS "CertificateAuditLog_performedByUserId_idx_3" ON "CertificateAuditLog" ("performedByUserId");
CREATE INDEX IF NOT EXISTS "CertificateAuditLog_institutionId_createdAt_idx_4" ON "CertificateAuditLog" ("institutionId", "createdAt");

CREATE TABLE IF NOT EXISTS "fee_heads" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "defaultAmountPaise" BIGINT NOT NULL DEFAULT 0,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "code"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "fee_heads_institutionId_isActive_sortOrder_idx_0" ON "fee_heads" ("institutionId", "isActive", "sortOrder");

CREATE TABLE IF NOT EXISTS "fee_signature_assets" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "uploadedByUserId" TEXT,
  "label" TEXT,
  "mimeType" TEXT NOT NULL DEFAULT 'image/png',
  "byteLength" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "storageProvider" TEXT NOT NULL DEFAULT 'DB_DEDUPLICATED',
  "storageKey" TEXT,
  "imageBase64" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "sha256"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "fee_signature_assets_institutionId_isActive_idx_0" ON "fee_signature_assets" ("institutionId", "isActive");

CREATE TABLE IF NOT EXISTS "fee_receipt_configs" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "receiptPrefix" TEXT NOT NULL DEFAULT 'REC',
  "includeAcademicYearInNumber" BOOLEAN NOT NULL DEFAULT true,
  "sequencePadding" INTEGER NOT NULL DEFAULT 6,
  "resetPerAcademicPeriod" BOOLEAN NOT NULL DEFAULT false,
  "defaultCopyMode" TEXT NOT NULL DEFAULT 'DUAL',
  "receiptHeading" TEXT NOT NULL DEFAULT 'Academic Fee',
  "headerSubtitle" TEXT,
  "copyLabelPrimary" TEXT NOT NULL DEFAULT 'COLLEGE COPY',
  "copyLabelSecondary" TEXT NOT NULL DEFAULT 'STUDENT COPY',
  "singleCopyTopLabel" TEXT NOT NULL DEFAULT 'STUDENT DUPLICATE COPY',
  "jurisdictionText" TEXT,
  "legalExemptionNote" TEXT,
  "computerGeneratedNote" TEXT,
  "signatoryLabel" TEXT,
  "showGeneratedBy" BOOLEAN NOT NULL DEFAULT true,
  "showWatermark" BOOLEAN NOT NULL DEFAULT true,
  "defaultSignatureAssetId" TEXT,
  "authorizedSignatureUpdatedAt" TIMESTAMP(3),
  "authorizedSignatureUpdatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("defaultSignatureAssetId", "institutionId") REFERENCES "fee_signature_assets"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("authorizedSignatureUpdatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "fee_receipt_sequences" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "nextSequence" INTEGER NOT NULL DEFAULT 1,
  "lastAllocatedNumber" TEXT,
  "lastAllocatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "periodKey"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "cashier_daily_settlements" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "businessDate" TEXT NOT NULL,
  "settlementScope" TEXT NOT NULL DEFAULT 'INSTITUTION',
  "scopeKey" TEXT NOT NULL DEFAULT 'INSTITUTION',
  "cashierUserId" TEXT,
  "cashierName" TEXT NOT NULL,
  "submittedByUserId" TEXT,
  "cashCollectedPaise" BIGINT NOT NULL DEFAULT 0,
  "upiCollectedPaise" BIGINT NOT NULL DEFAULT 0,
  "neftCollectedPaise" BIGINT NOT NULL DEFAULT 0,
  "cardCollectedPaise" BIGINT NOT NULL DEFAULT 0,
  "otherCollectedPaise" BIGINT NOT NULL DEFAULT 0,
  "refundsTotalPaise" BIGINT NOT NULL DEFAULT 0,
  "cashRefundsPaise" BIGINT NOT NULL DEFAULT 0,
  "expectedDrawerCashPaise" BIGINT NOT NULL DEFAULT 0,
  "netCollectedPaise" BIGINT NOT NULL DEFAULT 0,
  "physicalCashPaise" BIGINT NOT NULL DEFAULT 0,
  "discrepancyPaise" BIGINT NOT NULL DEFAULT 0,
  "transactionCount" INTEGER NOT NULL DEFAULT 0,
  "pendingCount" INTEGER NOT NULL DEFAULT 0,
  "pendingAmountPaise" BIGINT NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "unverifiedCount" INTEGER NOT NULL DEFAULT 0,
  "unverifiedAmountPaise" BIGINT NOT NULL DEFAULT 0,
  "reconciledCashierCount" INTEGER,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'CLOSED',
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "businessDate", "scopeKey"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("cashierUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "cashier_daily_settlements_institutionId_settlementScope_busi_0" ON "cashier_daily_settlements" ("institutionId", "settlementScope", "businessDate");
CREATE INDEX IF NOT EXISTS "cashier_daily_settlements_institutionId_submittedAt_idx_1" ON "cashier_daily_settlements" ("institutionId", "submittedAt");

CREATE TABLE IF NOT EXISTS "cashier_settlement_adjustments" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "settlementId" TEXT NOT NULL,
  "businessDate" TEXT NOT NULL,
  "adjustmentType" TEXT NOT NULL,
  "deltaAmountPaise" BIGINT NOT NULL,
  "relatedPaymentId" TEXT,
  "reason" TEXT NOT NULL,
  "recordedByUserId" TEXT,
  "recordedByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("settlementId", "institutionId") REFERENCES "cashier_daily_settlements"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("relatedPaymentId") REFERENCES "fee_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "cashier_settlement_adjustments_institutionId_businessDate_cr_0" ON "cashier_settlement_adjustments" ("institutionId", "businessDate", "createdAt");
CREATE INDEX IF NOT EXISTS "cashier_settlement_adjustments_settlementId_institutionId_id_1" ON "cashier_settlement_adjustments" ("settlementId", "institutionId");

CREATE TABLE IF NOT EXISTS "notification_delivery_logs" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "studentId" TEXT,
  "feePaymentId" TEXT,
  "feeReceiptId" TEXT,
  "channel" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "recipientMasked" TEXT,
  "providerName" TEXT,
  "status" TEXT NOT NULL,
  "errorMessage" TEXT,
  "creditsUsed" INTEGER NOT NULL DEFAULT 0,
  "triggeredByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("feePaymentId") REFERENCES "fee_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("feeReceiptId") REFERENCES "fee_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("triggeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "notification_delivery_logs_institutionId_createdAt_idx_0" ON "notification_delivery_logs" ("institutionId", "createdAt");
CREATE INDEX IF NOT EXISTS "notification_delivery_logs_institutionId_status_channel_idx_1" ON "notification_delivery_logs" ("institutionId", "status", "channel");
CREATE INDEX IF NOT EXISTS "notification_delivery_logs_feePaymentId_institutionId_idx_2" ON "notification_delivery_logs" ("feePaymentId", "institutionId");
CREATE INDEX IF NOT EXISTS "notification_delivery_logs_feeReceiptId_institutionId_idx_3" ON "notification_delivery_logs" ("feeReceiptId", "institutionId");

CREATE TABLE IF NOT EXISTS "hostel_blocks" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "wardenUserId" TEXT,
  "address" TEXT,
  "phone" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "name"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("wardenUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "hostel_blocks_institutionId_idx_0" ON "hostel_blocks" ("institutionId");

CREATE TABLE IF NOT EXISTS "hostel_rooms" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "blockId" TEXT NOT NULL,
  "roomNumber" TEXT NOT NULL,
  "capacity" INTEGER NOT NULL,
  "floor" INTEGER,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("blockId", "roomNumber"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("blockId") REFERENCES "hostel_blocks"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "hostel_rooms_institutionId_idx_0" ON "hostel_rooms" ("institutionId");
CREATE INDEX IF NOT EXISTS "hostel_rooms_blockId_idx_1" ON "hostel_rooms" ("blockId");

CREATE TABLE IF NOT EXISTS "hostel_beds" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "bedNumber" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'VACANT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("roomId", "bedNumber"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("roomId") REFERENCES "hostel_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "hostel_beds_institutionId_idx_0" ON "hostel_beds" ("institutionId");
CREATE INDEX IF NOT EXISTS "hostel_beds_roomId_idx_1" ON "hostel_beds" ("roomId");

CREATE TABLE IF NOT EXISTS "hostel_leave_requests" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "approvalRequestId" TEXT NOT NULL,
  "leaveType" TEXT NOT NULL,
  "departureDate" TIMESTAMP(3) NOT NULL,
  "returnDate" TIMESTAMP(3) NOT NULL,
  "destination" TEXT,
  "purpose" TEXT NOT NULL,
  "emergencyContact" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "actualDeparture" TIMESTAMP(3),
  "actualReturn" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("approvalRequestId"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("approvalRequestId") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "hostel_leave_requests_institutionId_studentId_status_idx_0" ON "hostel_leave_requests" ("institutionId", "studentId", "status");
CREATE INDEX IF NOT EXISTS "hostel_leave_requests_institutionId_departureDate_idx_1" ON "hostel_leave_requests" ("institutionId", "departureDate");
CREATE INDEX IF NOT EXISTS "hostel_leave_requests_approvalRequestId_idx_2" ON "hostel_leave_requests" ("approvalRequestId");

CREATE TABLE IF NOT EXISTS "hostel_maintenance_tickets" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "blockId" TEXT,
  "roomId" TEXT,
  "bedId" TEXT,
  "reportedById" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "assignedToId" TEXT,
  "estimatedCost" DOUBLE PRECISION,
  "actualCost" DOUBLE PRECISION,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("blockId") REFERENCES "hostel_blocks"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("roomId") REFERENCES "hostel_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("bedId") REFERENCES "hostel_beds"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "hostel_maintenance_tickets_institutionId_status_idx_0" ON "hostel_maintenance_tickets" ("institutionId", "status");
CREATE INDEX IF NOT EXISTS "hostel_maintenance_tickets_institutionId_blockId_idx_1" ON "hostel_maintenance_tickets" ("institutionId", "blockId");
CREATE INDEX IF NOT EXISTS "hostel_maintenance_tickets_reportedById_idx_2" ON "hostel_maintenance_tickets" ("reportedById");
CREATE INDEX IF NOT EXISTS "hostel_maintenance_tickets_assignedToId_idx_3" ON "hostel_maintenance_tickets" ("assignedToId");

CREATE TABLE IF NOT EXISTS "hostel_attendance" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "institutionId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "status" TEXT NOT NULL,
  "markedById" TEXT NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("institutionId", "studentId", "date"),
  FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("markedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "hostel_attendance_institutionId_date_idx_0" ON "hostel_attendance" ("institutionId", "date");
CREATE INDEX IF NOT EXISTS "hostel_attendance_institutionId_studentId_idx_1" ON "hostel_attendance" ("institutionId", "studentId");

CREATE TABLE IF NOT EXISTS "student_import_fee_details" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" UUID NOT NULL,
  "studentImportRecordId" UUID NOT NULL,
  "sourceSheet" TEXT NOT NULL,
  "sourceRow" INTEGER NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "classId" UUID,
  "feeKey" TEXT NOT NULL,
  "totalAmount" NUMERIC(12, 2) NOT NULL,
  "suppliedHistoricalPaid" NUMERIC(12, 2),
  "suppliedBalance" NUMERIC(12, 2),
  "dueDate" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "institutionId"),
  UNIQUE ("studentImportRecordId", "institutionId"),
  FOREIGN KEY ("studentImportRecordId") REFERENCES "student_import_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "student_import_fee_details_institutionId_academicYearId_idx_0" ON "student_import_fee_details" ("institutionId", "academicYearId");

CREATE TABLE IF NOT EXISTS "student_fee_assignments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "institutionUuid" UUID NOT NULL,
  "studentId" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "classId" UUID,
  "invoiceId" TEXT NOT NULL,
  "sourceFeeDetailId" UUID NOT NULL,
  "feeKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("invoiceId"),
  UNIQUE ("sourceFeeDetailId"),
  UNIQUE ("institutionId", "studentId", "academicYearId", "feeKey"),
  UNIQUE ("invoiceId", "institutionId", "studentId"),
  UNIQUE ("sourceFeeDetailId", "institutionUuid"),
  UNIQUE ("id", "institutionId"),
  FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("invoiceId") REFERENCES "fee_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("sourceFeeDetailId", "institutionUuid") REFERENCES "student_import_fee_details"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "student_fee_assignments_institutionId_academicYearId_classId_0" ON "student_fee_assignments" ("institutionId", "academicYearId", "classId");

CREATE TABLE IF NOT EXISTS "student_fee_opening_balances" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "assignmentId" UUID NOT NULL,
  "amount" NUMERIC(12, 2) NOT NULL,
  "asOfDate" TIMESTAMP(3),
  "reviewedByUserId" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  UNIQUE ("assignmentId"),
  UNIQUE ("assignmentId", "institutionId"),
  FOREIGN KEY ("assignmentId", "institutionId") REFERENCES "student_fee_assignments"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "student_fee_opening_balances_institutionId_idx_0" ON "student_fee_opening_balances" ("institutionId");

-- 3. Add 29 missing columns to existing tables (non-destructive, additive)
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "cgpa" NUMERIC(4, 2);
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "sgpa" NUMERIC(4, 2);
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "creditsEarned" NUMERIC(5, 2);
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "creditsRequired" NUMERIC(5, 2);
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "backlogsCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "isEligible" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "isExecuted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PromotionStudentRecord" ADD COLUMN IF NOT EXISTS "executedAt" TIMESTAMP(3);

ALTER TABLE "fee_invoices" ADD COLUMN IF NOT EXISTS "academicYearId" TEXT;
CREATE INDEX IF NOT EXISTS "fee_invoices_institutionId_academicYearId_idx" ON "fee_invoices" ("institutionId", "academicYearId");

ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "referenceDate" TIMESTAMP(3);
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "referenceBank" TEXT;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "paymentSource" TEXT NOT NULL DEFAULT 'ADMIN_DESK';
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "collectedByUserId" TEXT;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "collectedByName" TEXT;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "remarks" TEXT;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "signatureAssetId" TEXT;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "particularsJson" JSONB;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3);
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "voidedByUserId" TEXT;
ALTER TABLE "fee_payments" ADD COLUMN IF NOT EXISTS "voidReason" TEXT;
CREATE INDEX IF NOT EXISTS "fee_payments_institutionId_paymentDate_idx" ON "fee_payments" ("institutionId", "paymentDate");

ALTER TABLE "fee_receipts" ADD COLUMN IF NOT EXISTS "copyMode" TEXT;
ALTER TABLE "fee_receipts" ADD COLUMN IF NOT EXISTS "generatedByName" TEXT;
ALTER TABLE "fee_receipts" ADD COLUMN IF NOT EXISTS "amountInWords" TEXT;
ALTER TABLE "fee_receipts" ADD COLUMN IF NOT EXISTS "signatureAssetId" TEXT;

ALTER TABLE "hostel_allocations" ADD COLUMN IF NOT EXISTS "bedId" TEXT;
ALTER TABLE "hostel_allocations" ADD COLUMN IF NOT EXISTS "roomId" TEXT;
ALTER TABLE "hostel_allocations" ADD COLUMN IF NOT EXISTS "vacatedDate" TIMESTAMP(3);
ALTER TABLE "hostel_allocations" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE';

-- 4. Non-destructive backfill of hostel_blocks, hostel_rooms, hostel_beds from existing hostel_allocations
INSERT INTO "hostel_blocks" ("id", "institutionId", "name", "type", "phone")
SELECT gen_random_uuid()::text, "institutionId", COALESCE(NULLIF(TRIM("hostelName"), ''), 'Main Hostel Block'), 'COED', MAX("wardenContact")
FROM "hostel_allocations"
GROUP BY "institutionId", COALESCE(NULLIF(TRIM("hostelName"), ''), 'Main Hostel Block')
ON CONFLICT ("institutionId", "name") DO NOTHING;
INSERT INTO "hostel_rooms" ("id", "institutionId", "blockId", "roomNumber", "capacity")
SELECT gen_random_uuid()::text, ha."institutionId", hb."id", COALESCE(NULLIF(TRIM(ha."roomNumber"), ''), '101'), 2
FROM "hostel_allocations" ha
JOIN "hostel_blocks" hb ON hb."institutionId" = ha."institutionId" AND hb."name" = COALESCE(NULLIF(TRIM(ha."hostelName"), ''), 'Main Hostel Block')
GROUP BY ha."institutionId", hb."id", COALESCE(NULLIF(TRIM(ha."roomNumber"), ''), '101')
ON CONFLICT ("blockId", "roomNumber") DO NOTHING;
INSERT INTO "hostel_beds" ("id", "institutionId", "roomId", "bedNumber", "status")
SELECT gen_random_uuid()::text, ha."institutionId", hr."id", COALESCE(NULLIF(TRIM(ha."bedNumber"), ''), 'Bed 1'), 'OCCUPIED'
FROM "hostel_allocations" ha
JOIN "hostel_blocks" hb ON hb."institutionId" = ha."institutionId" AND hb."name" = COALESCE(NULLIF(TRIM(ha."hostelName"), ''), 'Main Hostel Block')
JOIN "hostel_rooms" hr ON hr."blockId" = hb."id" AND hr."roomNumber" = COALESCE(NULLIF(TRIM(ha."roomNumber"), ''), '101')
GROUP BY ha."institutionId", hr."id", COALESCE(NULLIF(TRIM(ha."bedNumber"), ''), 'Bed 1')
ON CONFLICT ("roomId", "bedNumber") DO NOTHING;
UPDATE "hostel_allocations" ha
SET "roomId" = hr."id", "bedId" = hbed."id"
FROM "hostel_blocks" hb
JOIN "hostel_rooms" hr ON hr."blockId" = hb."id"
JOIN "hostel_beds" hbed ON hbed."roomId" = hr."id"
WHERE ha."bedId" IS NULL
  AND hb."institutionId" = ha."institutionId"
  AND hb."name" = COALESCE(NULLIF(TRIM(ha."hostelName"), ''), 'Main Hostel Block')
  AND hr."roomNumber" = COALESCE(NULLIF(TRIM(ha."roomNumber"), ''), '101')
  AND hbed."bedNumber" = COALESCE(NULLIF(TRIM(ha."bedNumber"), ''), 'Bed 1');
CREATE UNIQUE INDEX IF NOT EXISTS "hostel_allocations_bedId_key" ON "hostel_allocations" ("bedId");
CREATE INDEX IF NOT EXISTS "hostel_allocations_institutionId_status_idx" ON "hostel_allocations" ("institutionId", "status");

-- 5. Role grants and Tenant RLS policies for all 44 new tables
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Guardian" TO erp_app_user, erp_super_admin;
ALTER TABLE "Guardian" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "Guardian";
CREATE POLICY "super_admin_platform_all" ON "Guardian" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "Guardian";
CREATE POLICY "tenant_isolation_erp_user" ON "Guardian" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentGuardian" TO erp_app_user, erp_super_admin;
ALTER TABLE "StudentGuardian" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "StudentGuardian";
CREATE POLICY "super_admin_platform_all" ON "StudentGuardian" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "StudentGuardian";
CREATE POLICY "tenant_isolation_erp_user" ON "StudentGuardian" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "FacultySubjectAssignment" TO erp_app_user, erp_super_admin;
ALTER TABLE "FacultySubjectAssignment" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "FacultySubjectAssignment";
CREATE POLICY "super_admin_platform_all" ON "FacultySubjectAssignment" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "FacultySubjectAssignment";
CREATE POLICY "tenant_isolation_erp_user" ON "FacultySubjectAssignment" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PeriodConfig" TO erp_app_user, erp_super_admin;
ALTER TABLE "PeriodConfig" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "PeriodConfig";
CREATE POLICY "super_admin_platform_all" ON "PeriodConfig" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "PeriodConfig";
CREATE POLICY "tenant_isolation_erp_user" ON "PeriodConfig" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "AttendanceThresholdConfig" TO erp_app_user, erp_super_admin;
ALTER TABLE "AttendanceThresholdConfig" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "AttendanceThresholdConfig";
CREATE POLICY "super_admin_platform_all" ON "AttendanceThresholdConfig" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "AttendanceThresholdConfig";
CREATE POLICY "tenant_isolation_erp_user" ON "AttendanceThresholdConfig" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentAttendance" TO erp_app_user, erp_super_admin;
ALTER TABLE "StudentAttendance" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "StudentAttendance";
CREATE POLICY "super_admin_platform_all" ON "StudentAttendance" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "StudentAttendance";
CREATE POLICY "tenant_isolation_erp_user" ON "StudentAttendance" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "AttendanceCorrectionAudit" TO erp_app_user, erp_super_admin;
ALTER TABLE "AttendanceCorrectionAudit" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "AttendanceCorrectionAudit";
CREATE POLICY "super_admin_platform_all" ON "AttendanceCorrectionAudit" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "AttendanceCorrectionAudit";
CREATE POLICY "tenant_isolation_erp_user" ON "AttendanceCorrectionAudit" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "FacultyAttendance" TO erp_app_user, erp_super_admin;
ALTER TABLE "FacultyAttendance" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "FacultyAttendance";
CREATE POLICY "super_admin_platform_all" ON "FacultyAttendance" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "FacultyAttendance";
CREATE POLICY "tenant_isolation_erp_user" ON "FacultyAttendance" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ExamHall" TO erp_app_user, erp_super_admin;
ALTER TABLE "ExamHall" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "ExamHall";
CREATE POLICY "super_admin_platform_all" ON "ExamHall" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "ExamHall";
CREATE POLICY "tenant_isolation_erp_user" ON "ExamHall" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Examination" TO erp_app_user, erp_super_admin;
ALTER TABLE "Examination" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "Examination";
CREATE POLICY "super_admin_platform_all" ON "Examination" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "Examination";
CREATE POLICY "tenant_isolation_erp_user" ON "Examination" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ExamSubjectSlot" TO erp_app_user, erp_super_admin;
ALTER TABLE "ExamSubjectSlot" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "ExamSubjectSlot";
CREATE POLICY "super_admin_platform_all" ON "ExamSubjectSlot" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "ExamSubjectSlot";
CREATE POLICY "tenant_isolation_erp_user" ON "ExamSubjectSlot" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ExamEligibilityOverride" TO erp_app_user, erp_super_admin;
ALTER TABLE "ExamEligibilityOverride" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "ExamEligibilityOverride";
CREATE POLICY "super_admin_platform_all" ON "ExamEligibilityOverride" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "ExamEligibilityOverride";
CREATE POLICY "tenant_isolation_erp_user" ON "ExamEligibilityOverride" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "IAAssessment" TO erp_app_user, erp_super_admin;
ALTER TABLE "IAAssessment" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "IAAssessment";
CREATE POLICY "super_admin_platform_all" ON "IAAssessment" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "IAAssessment";
CREATE POLICY "tenant_isolation_erp_user" ON "IAAssessment" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "IAComponent" TO erp_app_user, erp_super_admin;
ALTER TABLE "IAComponent" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "IAComponent";
CREATE POLICY "super_admin_platform_all" ON "IAComponent" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "IAComponent";
CREATE POLICY "tenant_isolation_erp_user" ON "IAComponent" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "MarksSheet" TO erp_app_user, erp_super_admin;
ALTER TABLE "MarksSheet" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "MarksSheet";
CREATE POLICY "super_admin_platform_all" ON "MarksSheet" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "MarksSheet";
CREATE POLICY "tenant_isolation_erp_user" ON "MarksSheet" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentAssessmentMark" TO erp_app_user, erp_super_admin;
ALTER TABLE "StudentAssessmentMark" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "StudentAssessmentMark";
CREATE POLICY "super_admin_platform_all" ON "StudentAssessmentMark" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "StudentAssessmentMark";
CREATE POLICY "tenant_isolation_erp_user" ON "StudentAssessmentMark" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentComponentScore" TO erp_app_user, erp_super_admin;
ALTER TABLE "StudentComponentScore" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "StudentComponentScore";
CREATE POLICY "super_admin_platform_all" ON "StudentComponentScore" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "StudentComponentScore";
CREATE POLICY "tenant_isolation_erp_user" ON "StudentComponentScore" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "MarksAuditLog" TO erp_app_user, erp_super_admin;
ALTER TABLE "MarksAuditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "MarksAuditLog";
CREATE POLICY "super_admin_platform_all" ON "MarksAuditLog" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "MarksAuditLog";
CREATE POLICY "tenant_isolation_erp_user" ON "MarksAuditLog" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "GradingScale" TO erp_app_user, erp_super_admin;
ALTER TABLE "GradingScale" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "GradingScale";
CREATE POLICY "super_admin_platform_all" ON "GradingScale" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "GradingScale";
CREATE POLICY "tenant_isolation_erp_user" ON "GradingScale" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ResultBatch" TO erp_app_user, erp_super_admin;
ALTER TABLE "ResultBatch" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "ResultBatch";
CREATE POLICY "super_admin_platform_all" ON "ResultBatch" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "ResultBatch";
CREATE POLICY "tenant_isolation_erp_user" ON "ResultBatch" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentSemesterResult" TO erp_app_user, erp_super_admin;
ALTER TABLE "StudentSemesterResult" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "StudentSemesterResult";
CREATE POLICY "super_admin_platform_all" ON "StudentSemesterResult" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "StudentSemesterResult";
CREATE POLICY "tenant_isolation_erp_user" ON "StudentSemesterResult" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentSubjectResult" TO erp_app_user, erp_super_admin;
ALTER TABLE "StudentSubjectResult" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "StudentSubjectResult";
CREATE POLICY "super_admin_platform_all" ON "StudentSubjectResult" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "StudentSubjectResult";
CREATE POLICY "tenant_isolation_erp_user" ON "StudentSubjectResult" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ResultAuditLog" TO erp_app_user, erp_super_admin;
ALTER TABLE "ResultAuditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "ResultAuditLog";
CREATE POLICY "super_admin_platform_all" ON "ResultAuditLog" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "ResultAuditLog";
CREATE POLICY "tenant_isolation_erp_user" ON "ResultAuditLog" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PromotionHistory" TO erp_app_user, erp_super_admin;
ALTER TABLE "PromotionHistory" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "PromotionHistory";
CREATE POLICY "super_admin_platform_all" ON "PromotionHistory" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "PromotionHistory";
CREATE POLICY "tenant_isolation_erp_user" ON "PromotionHistory" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PromotionAuditLog" TO erp_app_user, erp_super_admin;
ALTER TABLE "PromotionAuditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "PromotionAuditLog";
CREATE POLICY "super_admin_platform_all" ON "PromotionAuditLog" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "PromotionAuditLog";
CREATE POLICY "tenant_isolation_erp_user" ON "PromotionAuditLog" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "CertificateNumberConfig" TO erp_app_user, erp_super_admin;
ALTER TABLE "CertificateNumberConfig" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "CertificateNumberConfig";
CREATE POLICY "super_admin_platform_all" ON "CertificateNumberConfig" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "CertificateNumberConfig";
CREATE POLICY "tenant_isolation_erp_user" ON "CertificateNumberConfig" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "CertificateApplication" TO erp_app_user, erp_super_admin;
ALTER TABLE "CertificateApplication" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "CertificateApplication";
CREATE POLICY "super_admin_platform_all" ON "CertificateApplication" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "CertificateApplication";
CREATE POLICY "tenant_isolation_erp_user" ON "CertificateApplication" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "CertificateAuditLog" TO erp_app_user, erp_super_admin;
ALTER TABLE "CertificateAuditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "CertificateAuditLog";
CREATE POLICY "super_admin_platform_all" ON "CertificateAuditLog" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "CertificateAuditLog";
CREATE POLICY "tenant_isolation_erp_user" ON "CertificateAuditLog" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "fee_heads" TO erp_app_user, erp_super_admin;
ALTER TABLE "fee_heads" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "fee_heads";
CREATE POLICY "super_admin_platform_all" ON "fee_heads" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "fee_heads";
CREATE POLICY "tenant_isolation_erp_user" ON "fee_heads" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "fee_signature_assets" TO erp_app_user, erp_super_admin;
ALTER TABLE "fee_signature_assets" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "fee_signature_assets";
CREATE POLICY "super_admin_platform_all" ON "fee_signature_assets" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "fee_signature_assets";
CREATE POLICY "tenant_isolation_erp_user" ON "fee_signature_assets" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "fee_receipt_configs" TO erp_app_user, erp_super_admin;
ALTER TABLE "fee_receipt_configs" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "fee_receipt_configs";
CREATE POLICY "super_admin_platform_all" ON "fee_receipt_configs" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "fee_receipt_configs";
CREATE POLICY "tenant_isolation_erp_user" ON "fee_receipt_configs" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "fee_receipt_sequences" TO erp_app_user, erp_super_admin;
ALTER TABLE "fee_receipt_sequences" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "fee_receipt_sequences";
CREATE POLICY "super_admin_platform_all" ON "fee_receipt_sequences" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "fee_receipt_sequences";
CREATE POLICY "tenant_isolation_erp_user" ON "fee_receipt_sequences" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cashier_daily_settlements" TO erp_app_user, erp_super_admin;
ALTER TABLE "cashier_daily_settlements" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "cashier_daily_settlements";
CREATE POLICY "super_admin_platform_all" ON "cashier_daily_settlements" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "cashier_daily_settlements";
CREATE POLICY "tenant_isolation_erp_user" ON "cashier_daily_settlements" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cashier_settlement_adjustments" TO erp_app_user, erp_super_admin;
ALTER TABLE "cashier_settlement_adjustments" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "cashier_settlement_adjustments";
CREATE POLICY "super_admin_platform_all" ON "cashier_settlement_adjustments" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "cashier_settlement_adjustments";
CREATE POLICY "tenant_isolation_erp_user" ON "cashier_settlement_adjustments" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "notification_delivery_logs" TO erp_app_user, erp_super_admin;
ALTER TABLE "notification_delivery_logs" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "notification_delivery_logs";
CREATE POLICY "super_admin_platform_all" ON "notification_delivery_logs" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "notification_delivery_logs";
CREATE POLICY "tenant_isolation_erp_user" ON "notification_delivery_logs" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hostel_blocks" TO erp_app_user, erp_super_admin;
ALTER TABLE "hostel_blocks" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "hostel_blocks";
CREATE POLICY "super_admin_platform_all" ON "hostel_blocks" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "hostel_blocks";
CREATE POLICY "tenant_isolation_erp_user" ON "hostel_blocks" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hostel_rooms" TO erp_app_user, erp_super_admin;
ALTER TABLE "hostel_rooms" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "hostel_rooms";
CREATE POLICY "super_admin_platform_all" ON "hostel_rooms" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "hostel_rooms";
CREATE POLICY "tenant_isolation_erp_user" ON "hostel_rooms" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hostel_beds" TO erp_app_user, erp_super_admin;
ALTER TABLE "hostel_beds" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "hostel_beds";
CREATE POLICY "super_admin_platform_all" ON "hostel_beds" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "hostel_beds";
CREATE POLICY "tenant_isolation_erp_user" ON "hostel_beds" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hostel_leave_requests" TO erp_app_user, erp_super_admin;
ALTER TABLE "hostel_leave_requests" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "hostel_leave_requests";
CREATE POLICY "super_admin_platform_all" ON "hostel_leave_requests" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "hostel_leave_requests";
CREATE POLICY "tenant_isolation_erp_user" ON "hostel_leave_requests" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hostel_maintenance_tickets" TO erp_app_user, erp_super_admin;
ALTER TABLE "hostel_maintenance_tickets" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "hostel_maintenance_tickets";
CREATE POLICY "super_admin_platform_all" ON "hostel_maintenance_tickets" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "hostel_maintenance_tickets";
CREATE POLICY "tenant_isolation_erp_user" ON "hostel_maintenance_tickets" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hostel_attendance" TO erp_app_user, erp_super_admin;
ALTER TABLE "hostel_attendance" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "hostel_attendance";
CREATE POLICY "super_admin_platform_all" ON "hostel_attendance" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "hostel_attendance";
CREATE POLICY "tenant_isolation_erp_user" ON "hostel_attendance" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "student_import_fee_details" TO erp_app_user, erp_super_admin;
ALTER TABLE "student_import_fee_details" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "student_import_fee_details";
CREATE POLICY "super_admin_platform_all" ON "student_import_fee_details" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "student_import_fee_details";
CREATE POLICY "tenant_isolation_erp_user" ON "student_import_fee_details" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "student_fee_assignments" TO erp_app_user, erp_super_admin;
ALTER TABLE "student_fee_assignments" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "student_fee_assignments";
CREATE POLICY "super_admin_platform_all" ON "student_fee_assignments" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "student_fee_assignments";
CREATE POLICY "tenant_isolation_erp_user" ON "student_fee_assignments" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "student_fee_opening_balances" TO erp_app_user, erp_super_admin;
ALTER TABLE "student_fee_opening_balances" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "super_admin_platform_all" ON "student_fee_opening_balances";
CREATE POLICY "super_admin_platform_all" ON "student_fee_opening_balances" FOR ALL TO erp_super_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "student_fee_opening_balances";
CREATE POLICY "tenant_isolation_erp_user" ON "student_fee_opening_balances" FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting('app.current_tenant_id', true)) WITH CHECK ("institutionId"::text = current_setting('app.current_tenant_id', true));

COMMIT;