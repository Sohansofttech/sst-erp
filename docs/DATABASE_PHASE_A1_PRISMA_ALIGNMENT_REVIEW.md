# SST ERP Phase A1 — Prisma Alignment Review

**Status:** Review artifact only. No Prisma schema, migration, database, production configuration, or data changed or accessed.

**Repository revision scope:** The “Current Prisma declaration” column describes the schema reviewed before the GitHub synchronization (local `main` at `dfc8501`). The synchronized upstream includes additional Prisma edits in commit `0414642` merged by `f60f079`. Therefore this file is a historical proposal and must be regenerated/re-reviewed against the synchronized `prisma/schema.prisma` before any implementation; its old/current column is not asserted to match the present checkout.

**Decision recorded:** Application `institutions` / `users` and platform `"Institution"` / `"User"` remain separate. This does not approve other field contracts. Each unresolved field below remains pending; no implementation is authorized by this document.

## Source and evidence

Read and reconciled:

- [Phase A schema alignment plan](DATABASE_PHASE_A_SCHEMA_ALIGNMENT_PLAN.md)
- [Canonical reconciliation specification](DATABASE_CANONICAL_RECONCILIATION_SPECIFICATION.md)
- [Final approval checklist](DATABASE_FINAL_APPROVAL_CHECKLIST.md)

Physical types below are from the previously reviewed schema-only export, not a live recheck. “Proposed scalar” is the Prisma scalar shape implied by that export; native annotations, defaults, relation declarations, and optionality must be confirmed against the exact model contract before editing. Where a reliable exact declaration cannot be concluded, the field is marked pending rather than changed.

The export comparison enumerated 336 type-difference entries and 40 nullability-difference entries. Some numeric precision comparisons are semantically equivalent and should not be changed mechanically.

## 1. Proposed scalar type changes (full field inventory)

| Model.field | Current Prisma declaration | Exported physical type | Proposed Prisma scalar | Approval / compatibility status |
|---|---|---|---|---|
| `Institution.type` | `InstitutionType @default(COLLEGE)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `Institution.status` | `InstitutionStatus @default(PENDING)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `User.emailVerifiedAt` | `DateTime` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `AcademicYear.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AcademicYear.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AcademicYear.updatedAt` | `DateTime @updatedAt` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `AcademicTerm.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AcademicTerm.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AcademicTerm.name` | `String` | `character varying(255)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `AcademicTerm.code` | `String` | `character varying(50)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `AcademicTerm.status` | `String @default("ACTIVE")` | `character varying(50)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `AcademicHoliday.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `SchoolPolicy.minPassPercentage` | `Decimal @default(33.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `SchoolPolicy.lateFeePerDay` | `Decimal @default(0.00) @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `SchoolPolicy.promotionMinAttendance` | `Decimal @default(75.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `SchoolPolicy.promotionMinPassPct` | `Decimal @default(33.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Course.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Course.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Course.degreeType` | `DegreeType @default(UNDERGRADUATE)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `Course.status` | `CourseStatus @default(ACTIVE)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `Course.updatedAt` | `DateTime @updatedAt` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `Subject.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Subject.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Subject.courseId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Subject.type` | `SubjectType @default(CORE_THEORY)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `Subject.status` | `SubjectStatus @default(ACTIVE)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `Subject.updatedAt` | `DateTime @updatedAt` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `AdmissionApplication.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AdmissionApplication.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AdmissionApplication.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AdmissionApplication.courseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AdmissionApplication.convertedStudentId` | `String? @unique @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AdmissionApplication.assessmentScore` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `AdmissionEnquiry.academicYearId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Staff.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Staff.userId` | `String? @unique @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Staff.departmentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherQualification.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherDocument.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherDocument.reviewedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherBankInformation.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherProfileCorrectionRequest.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherProfileCorrectionRequest.requestedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TeacherProfileCorrectionRequest.reviewedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Student.dob` | `DateTime` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `Student.gender` | `Gender?` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `Student.status` | `String @default("ACTIVE") // Matches PostgreSQL text column: "status" text NOT NULL DEFAULT 'ACTIVE'::text` | `public."StudentStatus"` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `StudentEnrollmentHistory.status` | `EnrollmentStatus @default(ACTIVE)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `StudentEnrollmentHistory.sgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentEnrollmentHistory.cgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Guardian.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Guardian.userId` | `String? @unique @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentGuardian.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentGuardian.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FacultySubjectAssignment.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FacultySubjectAssignment.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FacultySubjectAssignment.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PeriodConfig.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PeriodConfig.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSlot.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSlot.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSlot.courseId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSlot.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSlot.teacherId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSlot.status` | `TimetableSlotStatus @default(ACTIVE)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `TimetableSlot.updatedAt` | `DateTime @updatedAt` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `TimetableSubstitution.timetableSlotId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSubstitution.originalTeacherId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableSubstitution.substituteTeacherId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TimetableRevision.academicYearId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceThresholdConfig.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceThresholdConfig.academicYearId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceThresholdConfig.courseId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceThresholdConfig.minAttendancePercentage` | `Decimal @default(75.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `AttendanceThresholdConfig.warningAttendancePercentage` | `Decimal @default(65.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `AttendanceThresholdConfig.medicalConcessionPercentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentAttendance.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAttendance.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAttendance.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAttendance.subjectId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAttendance.timetableSlotId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceCorrectionAudit.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceCorrectionAudit.correctedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FacultyAttendance.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FacultyAttendance.verifiedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamHall.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Examination.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Examination.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSubjectSlot.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSubjectSlot.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSubjectSlot.maxMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ExamSubjectSlot.passingMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ExamEligibilityOverride.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamEligibilityOverride.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamEligibilityOverride.requestedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamEligibilityOverride.approvedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `IAAssessment.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `IAAssessment.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `IAAssessment.courseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `IAAssessment.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `IAAssessment.maxMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `IAAssessment.passingMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `IAAssessment.weightagePercentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `IAComponent.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `IAComponent.maxMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `IAComponent.weightagePercentage` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `IAComponent.passingMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `MarksSheet.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MarksSheet.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MarksSheet.courseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MarksSheet.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MarksSheet.submittedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MarksSheet.reviewedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAssessmentMark.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAssessmentMark.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentAssessmentMark.marksObtained` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentAssessmentMark.maxMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentAssessmentMark.percentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentAssessmentMark.graceMarks` | `Decimal? @default(0.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentAssessmentMark.moderatedMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentComponentScore.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentComponentScore.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentComponentScore.marksObtained` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentComponentScore.maxMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `MarksAuditLog.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MarksAuditLog.previousMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `MarksAuditLog.newMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `MarksAuditLog.changedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GradingScale.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GradingScale.courseId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GradingScale.minPercentage` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `GradingScale.maxPercentage` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `GradingScale.gradePoint` | `Decimal @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ResultBatch.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ResultBatch.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ResultBatch.courseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ResultBatch.passPercentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ResultBatch.approvedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSemesterResult.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSemesterResult.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSemesterResult.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSemesterResult.courseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSemesterResult.totalCreditsOffered` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSemesterResult.totalCreditsEarned` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSemesterResult.totalQualityPoints` | `Decimal @db.Decimal(7, 2)` | `numeric(7,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSemesterResult.sgpa` | `Decimal @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSemesterResult.cgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSubjectResult.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSubjectResult.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentSubjectResult.internalMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.externalMarks` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.totalMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.maxMarks` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.percentage` | `Decimal @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.gradePoint` | `Decimal @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentSubjectResult.qualityPoints` | `Decimal @db.Decimal(6, 2)` | `numeric(6,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ResultAuditLog.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ResultAuditLog.previousSgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ResultAuditLog.newSgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `ResultAuditLog.changedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionPolicy.minCgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionPolicy.minSgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionPolicy.minCreditsPercentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionPolicy.minAttendancePercentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionStudentRecord.cgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionStudentRecord.sgpa` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionStudentRecord.creditsEarned` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionStudentRecord.creditsRequired` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionStudentRecord.attendancePercentage` | `Decimal? @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionHistory.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionHistory.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionHistory.fromAcademicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionHistory.fromCourseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionHistory.toAcademicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionHistory.toCourseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionHistory.decision` | `PromotionDecision` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `PromotionHistory.cgpaSnapshot` | `Decimal? @db.Decimal(4, 2)` | `numeric(4,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PromotionHistory.executedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionAuditLog.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionAuditLog.studentId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `PromotionAuditLog.performedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateNumberConfig.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateNumberConfig.certificateType` | `CertificateType` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `CertificateApplication.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateApplication.studentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateApplication.status` | `CertificateApplicationStatus @default(SUBMITTED)` | `text` | `String` | Pending application + database owners: enum/text contract and stored values. |
| `CertificateApplication.reviewedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateApplication.approvedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateAuditLog.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateAuditLog.studentId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CertificateAuditLog.performedByUserId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentDocument.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GuardianAccount.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GuardianAccount.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GuardianAccount.userId` | `String @db.Uuid   @unique` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GuardianLink.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `GuardianLink.guardianAccountId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Teacher.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Teacher.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Teacher.userId` | `String @db.Uuid   @unique` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Enrollment.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Enrollment.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Enrollment.courseId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceRecord.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceRecord.enrollmentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AttendanceRecord.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CampusInOutLog.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AssessmentRecord.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AssessmentRecord.enrollmentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AssessmentRecord.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSchedule.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSchedule.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSchedule.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSlot.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamSlot.examScheduleId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamAdmitCard.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamAdmitCard.examScheduleId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamResult.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamResult.examScheduleId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ExamResult.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeInvoice.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeInvoice.enrollmentId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeInvoice.academicYearId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeInvoiceItem.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeInvoiceItem.invoiceId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeePayment.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeePayment.invoiceId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeReceipt.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeReceipt.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `FeeReceipt.feePaymentId` | `String @db.Uuid @unique` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `CashierSettlementAdjustment.relatedPaymentId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `NotificationDeliveryLog.feePaymentId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `NotificationDeliveryLog.feeReceiptId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `LmsCourseMaterial.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `LmsCourseMaterial.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `LmsCourseMaterial.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Assignment.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Assignment.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Assignment.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AssignmentSubmission.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `AssignmentSubmission.assignmentId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Quiz.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Quiz.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Quiz.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `QuizQuestion.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `QuizQuestion.quizId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `QuizAttempt.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `QuizAttempt.quizId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ElectiveCourse.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ElectiveCourse.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ElectiveCourse.courseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ElectiveCourse.subjectId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ElectiveSelection.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ElectiveSelection.electiveCourseId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelBlock.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelRoom.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelBed.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelAllocation.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelLeaveRequest.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelMaintenanceTicket.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `HostelAttendance.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TransportAllocation.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `TransportRoute.monthlyFee` | `Decimal? @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `TransportMaintenanceLog.cost` | `Decimal @default(0.00) @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Event.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Event.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Event.hostTeacherId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ResourceBooking.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MentoringRecord.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `MentoringRecord.mentorTeacherId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `LogBookEntry.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `Feedback.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ParentTeacherMeeting.teacherId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ParentTeacherMeeting.guardianId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ApprovalRequest.id` | `String @id @default(uuid()) @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ApprovalRequest.institutionId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ApprovalRequest.userId` | `String @db.Uuid        // Submitting user (student or parent)` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `ApprovalRequest.reviewedByUserId` | `String? @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentImportFeeDetail.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentImportFeeDetail.totalAmount` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentImportFeeDetail.suppliedHistoricalPaid` | `Decimal? @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentImportFeeDetail.suppliedBalance` | `Decimal? @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentFeeAssignment.academicYearId` | `String @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentFeeAssignment.invoiceId` | `String @unique @db.Uuid` | `text` | `String` | Pending database owner: confirm exact field contract; application owner: client/API impact. |
| `StudentFeeOpeningBalance.amount` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `SubscriptionPlan.price` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Invoice.subtotal` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Invoice.tax` | `Decimal @default(0) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Invoice.total` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `Payment.amount` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InstitutionUsageMetric.value` | `Decimal @db.Decimal(20, 4)` | `numeric(20,4)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `StudentBiometricCredential.credentialType` | `String // RFID | FINGERPRINT` | `character varying(32)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `StudentBiometricCredential.credentialValue` | `String // Normalized Hex UID or Fingerprint Sensor Slot ID` | `character varying(128)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `StudentBiometricCredential.status` | `String @default("ACTIVE") // ACTIVE | REVOKED | SUSPENDED` | `character varying(32)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricDevice.deviceId` | `String @unique // e.g. "sst-c69c65691062b1aa"` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricDevice.apiKeyHash` | `String // SHA-256 hex digest` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricDevice.deviceName` | `String` | `character varying(128)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricDevice.gateName` | `String @default("Main Gate")` | `character varying(128)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricDevice.directionMode` | `String @default("AUTO") // ENTRY | EXIT | AUTO` | `character varying(16)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricDevice.firmwareVersion` | `String` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricEventReceipt.eventId` | `String // Device UUIDv4` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricEventReceipt.deviceId` | `String` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricEventReceipt.authMethod` | `String // RFID | FINGERPRINT` | `character varying(32)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricEventReceipt.identifier` | `String` | `character varying(128)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricEventReceipt.status` | `String // ACCEPTED | DUPLICATE_IGNORED | UNKNOWN_CREDENTIAL | REJECTED` | `character varying(32)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricUnknownScan.deviceId` | `String` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricUnknownScan.eventId` | `String` | `character varying(64)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricUnknownScan.authMethod` | `String // RFID | FINGERPRINT` | `character varying(32)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricUnknownScan.identifier` | `String // Unrecognized card UID or fingerprint ID` | `character varying(128)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `BiometricUnknownScan.gateName` | `String @default("Main Gate")` | `character varying(128)` | `String` | Pending database + application owners: length validation and API compatibility. |
| `TeacherPortalSession.expiresAt` | `DateTime @map("expires_at")` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `TeacherPortalSession.revokedAt` | `DateTime? @map("revoked_at")` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `TeacherPortalSession.createdAt` | `DateTime? @default(now()) @map("created_at")` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `TeacherPortalSession.updatedAt` | `DateTime? @default(now()) @updatedAt @map("updated_at")` | `timestamp with time zone` | `DateTime` | Pending application owner: timestamp semantics and timezone behavior. |
| `Expense.amount` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `LibraryPolicy.dailyOverdueFine` | `Decimal @default(5.00) @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `LibraryPolicy.lostBookFineMultiplier` | `Decimal @default(1.00) @db.Decimal(5, 2)` | `numeric(5,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `LibraryPolicy.lostBookProcessingFee` | `Decimal @default(100.00) @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `LibraryBook.price` | `Decimal? @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `LibraryIssue.fineAmount` | `Decimal @default(0.00) @db.Decimal(10, 2)` | `numeric(10,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryItem.currentStock` | `Decimal @default(0.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryItem.minStockLevel` | `Decimal @default(5.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryItem.reorderQuantity` | `Decimal @default(10.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryItem.unitCost` | `Decimal @default(0.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryStockMovement.quantity` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryStockMovement.balanceAfter` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `InventoryStockMovement.unitCost` | `Decimal? @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PurchaseRequest.estimatedTotal` | `Decimal @default(0.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PurchaseOrder.totalAmount` | `Decimal @default(0.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PurchaseOrderItem.quantityOrdered` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PurchaseOrderItem.quantityReceived` | `Decimal @default(0.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PurchaseOrderItem.unitCost` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `PurchaseOrderItem.lineTotal` | `Decimal @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `FixedAsset.purchaseCost` | `Decimal? @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |
| `AssetMaintenanceLog.cost` | `Decimal @default(0.00) @db.Decimal(12, 2)` | `numeric(12,2)` | `Decimal` | Pending: confirm precision/scale equivalence; likely no change. |

### Important interpretation

- `String` without `@db.Uuid` is appropriate only for exported TEXT/varchar physical columns; retain `@db.Uuid` on actual UUID columns even though Prisma scalar is also `String`.
- The table reports scalar shape only. It does not authorize changing relation annotations, `@map`, `@@map`, defaults, IDs, or FK actions.
- No blanket UUID conversion is approved. Existing TEXT values must remain representable without casts.
- Decimal declarations are called out because the reconciliation parser reports textual type spellings that may encode identical PostgreSQL numeric precision/scale. Verify before any edit.

## 2. Nullability differences

The export comparison reported the following field-level nullability mismatches. The proposed `?` direction follows the export. Tightening from nullable to required requires data checks and writer compatibility; relaxing from required to nullable affects generated client behavior and must be reviewed.

| Model.field | Current Prisma optionality | Export optionality | Proposed Prisma optionality | Approval / risk |
|---|---:|---:|---:|---|
| `Institution.type` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Institution.status` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Institution.country` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Institution.code` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `User.fullName` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `User.role` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `AcademicYear.status` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `AcademicYear.updatedAt` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Course.degreeType` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Course.durationYears` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Course.totalCredits` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Course.status` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Course.updatedAt` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.courseId` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.code` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.type` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.hoursPerWeek` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.semester` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.status` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Subject.updatedAt` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Staff.departmentId` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Student.admissionDate` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.courseId` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.semester` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.section` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.startTime` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.endTime` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.roomNumber` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.status` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TimetableSlot.updatedAt` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `PromotionBatch.sourceClassId` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `PromotionBatch.targetClassId` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `IssuedCertificate.issuedByUserId` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `FeePayment.paymentDate` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `FeePayment.paymentSource` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `HostelAllocation.bedId` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `HostelAllocation.roomId` | required | optional | optional (`?`) | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `TransportVehicle.driverName` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `InstitutionSubscription.institutionId` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |
| `Invoice.institutionId` | optional | required | required | Pending database + application owners; tightening needs null-row preflight/backfill, relaxing changes generated client contract. |

## 3. Enum-to-text and text-to-enum review

### Prisma enum → exported TEXT

| Model.field | Current Prisma type | Export | Proposed Prisma type | Required approval |
|---|---|---|---|---|
| `Institution.type` | `InstitutionType @default(COLLEGE)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `Institution.status` | `InstitutionStatus @default(PENDING)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `Course.degreeType` | `DegreeType @default(UNDERGRADUATE)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `Course.status` | `CourseStatus @default(ACTIVE)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `Subject.type` | `SubjectType @default(CORE_THEORY)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `Subject.status` | `SubjectStatus @default(ACTIVE)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `Student.gender` | `Gender?` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `StudentEnrollmentHistory.status` | `EnrollmentStatus @default(ACTIVE)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `TimetableSlot.status` | `TimetableSlotStatus @default(ACTIVE)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `PromotionHistory.decision` | `PromotionDecision` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `CertificateNumberConfig.certificateType` | `CertificateType` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |
| `CertificateApplication.status` | `CertificateApplicationStatus @default(SUBMITTED)` | `text` | `String` (nullable as catalog requires) | Pending database and application owners; inventory stored labels and update validators/UI before changing generated types. |

### Export PostgreSQL enum → Prisma String

| Model.field | Current Prisma type | Export | Proposed Prisma type | Required approval |
|---|---|---|---|---|
| `Student.status` | `String @default("ACTIVE") // Matches PostgreSQL text column: "status" text NOT NULL DEFAULT 'ACTIVE'::text` | `public."StudentStatus"` | enum `StudentStatus` only if labels exactly match; otherwise stay String pending contract | Database owner confirms enum values/schema; application owner approves exhaustive handling. |

### Enum inventories needing explicit label contracts

The export/specification reports differences for `InstitutionType`, `DepartmentStatus`, `SectionStatus`, `PromotionBatchStatus`, `PromotionDecision`, `PromotionRecordStatus`, `CertificateType`, `CertificateApplicationStatus`, `IssuedCertificateStatus`, and `StudentStatus`; `EnrollmentStatus` and `TimetableSlotStatus` are Prisma enums without matching PostgreSQL enum types in the export. Do not alter enum declarations by label ordering or approximation. For each enum, owner must choose physical enum mapping versus text plus application validation, and approve treatment of persisted labels absent on either side.

## 4. Model fields missing on one side

### Prisma fields absent from export (do not add physically without approval)

| Model.field | Current Prisma declaration | Export result | Proposed action |
|---|---|---|---|
| `TransportAllocation.startDate` | `DateTime` | No column found in `transport_allocations.startDate` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportAllocation.endDate` | `DateTime` | No column found in `transport_allocations.endDate` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportAllocation.status` | `String @default("ACTIVE") // ACTIVE, INACTIVE, WITHDRAWN, PENDING_CHANGE` | No column found in `transport_allocations.status` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportAllocation.changeRequestReason` | `String` | No column found in `transport_allocations.changeRequestReason` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportAllocation.changeRequestedAt` | `DateTime` | No column found in `transport_allocations.changeRequestedAt` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportAllocation.changeApprovedBy` | `String` | No column found in `transport_allocations.changeApprovedBy` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportAllocation.changeApprovedAt` | `DateTime` | No column found in `transport_allocations.changeApprovedAt` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportVehicle.routeNumber` | `String? // Assigned route number (nullable: vehicle may be unassigned)` | No column found in `transport_vehicles.routeNumber` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportVehicle.routeName` | `String? // Assigned route name` | No column found in `transport_vehicles.routeName` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportVehicle.driverId` | `String? @db.Uuid // References TransportDriver.id` | No column found in `transport_vehicles.driverId` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportVehicle.attendantId` | `String? @db.Uuid // References TransportAttendant.id` | No column found in `transport_vehicles.attendantId` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `TransportVehicle.registrationExpiry` | `DateTime` | No column found in `transport_vehicles.registrationExpiry` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `InstitutionSubscription.institutionSnapshot` | `Json?` | No column found in `InstitutionSubscription.institutionSnapshot` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |
| `Invoice.institutionSnapshot` | `Json?` | No column found in `Invoice.institutionSnapshot` | Pending application/service owner: confirm feature use; database owner: approve additive column only if needed. Leave model declaration unchanged for now. |

### Export columns missing from Prisma (schema-only additions, subject to sensitivity review)

| Model.field | Current Prisma declaration | Export type | Proposed declaration shape | Approval / compatibility |
|---|---|---|---|---|
| `User.passwordResetTokenHash` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `User.passwordResetExpiresAt` | (absent) | `timestamp(3) without time zone` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `User.otpMobile` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `User.otpMobileVerifiedAt` | (absent) | `timestamp(3) without time zone` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `AdmissionApplication.guardianOccupation` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `AdmissionApplication.documentsJson` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `AdmissionApplication.remarks` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `AdmissionApplication.reviewedByUserId` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `AdmissionApplication.reviewedAt` | (absent) | `timestamp(3) without time zone` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.enrollmentId` | (absent) | `uuid` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.currentSemester` | (absent) | `integer` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.currentCgpa` | (absent) | `numeric(4,2)` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.currentSgpa` | (absent) | `numeric(4,2)` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.backlogCount` | (absent) | `integer` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.earnedCredits` | (absent) | `integer` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `PromotionStudentRecord.totalCredits` | (absent) | `integer` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `HostelAllocation.hostelName` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `HostelAllocation.roomNumber` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `HostelAllocation.bedNumber` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `HostelAllocation.wardenName` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |
| `HostelAllocation.wardenContact` | (absent) | `text` | Add scalar only after exact nullability/default is checked | Application owner confirms use; security review required for reset-token/OTP fields. |

## 5. Identifiers and registry separation

- Application `institutions.id` and `users.id` are physical TEXT; preserve as Prisma `String` without UUID native annotation. App registry relations remain in application domain.
- Platform `"Institution".id` and `"User".id` are physical UUID; preserve UUID native mapping. Platform relations remain in platform domain.
- For every other ID/reference, use the individual field inventory in section 1, not a registry-wide rule. Verify referenced columns and FK types together before modifying a relation.
- Do not create an inferred mapping between app and platform IDs. No names, matching values, or UUID parseability prove identity.

## 6. Six compatibility views

Preserve all six export-backed view mappings; no rename/drop/replacement is proposed:

| Prisma model | Physical view |
|---|---|
| `AcademicYear` | `academic_years` |
| `AdmissionApplication` | `admission_applications` |
| `Course` | `courses` |
| `Student` | `students` |
| `Subject` | `subjects` |
| `TimetableSlot` | `timetable_slots` |

Before client generation, verify each object kind, view definition, columns, and read/write behavior. Do not run DDL against views.

## 7. Application code likely to be affected

Changing Prisma field types/optionality changes generated TypeScript input/output contracts. Search and update only call sites that fail or make unsafe assumptions after the approved schema diff. High-risk areas identified from the model inventory:

- ID parsing/validation helpers, route params, Zod schemas, DTOs, and any `z.string().uuid()` checks for app TEXT IDs (institutions, users, teachers, students, courses, enrollments, events and related models).
- Prisma `where`, `connect`, `create`, `update`, nested relation inputs and raw SQL parameters that assume UUID for app-domain foreign keys.
- Enum validators, form options, filters, status comparisons and switch statements for institution/course/subject/student/timetable/promotion/certificate fields.
- Date serialization and date-only UI logic for `timestamptz` changes, especially student DOB and user verification timestamps.
- Required/optional form fields and API schemas for institution code, user name/role, subject course/code/semester, student admission date, payment date/source, transport vehicle driver, and nullable timetable/hostel/promotion fields.
- Fields absent from Prisma may need explicit selects and privacy review; do not expose password-reset hashes or OTP data through broad user serialization.
- ORM relation operations must be checked against the physical FK graph; scalar type agreement alone does not prove that a relation targets the correct registry.

No call-site files are proposed for change until owner contract review and a compiler/test run against isolated configuration establishes the required compatibility edits.

## 8. Automated test proposal

Add tests only after the target contract and isolated environment are approved:

1. `tests/database-registry-boundaries.test.ts`: application institution/user IDs remain text and their relations target only application tables; platform IDs remain UUID and their relations target only platform tables; tests reject implicit cross-registry joins/mappings.
2. `tests/database-schema-reconciliation.test.ts`: assert selected `@@map`/`@map`, column native types, nullability, enum labels, and all six view mappings against a checked-in contract fixture derived from the reviewed export.
3. Tenant isolation integration tests on a new disposable database: create synthetic tenant A/B with distinct non-UUID TEXT IDs, assert reads/writes/scoped relations cannot cross tenants; separately exercise platform Super Admin operations without conflating registries.
4. Include negative authorization cases and RLS checks using non-owner roles once security/database owners approve the role matrix. Do not mock away authorization or RLS.
5. No production/Supabase connection, SQL execution, seed, migration, or database mutation is part of this review.

## 9. Approval gates and recommendation

The reviewed export supplies structural evidence, not approval of application semantics. Before editing `schema.prisma`, obtain:

- Database owner approval of each field’s physical type/native annotation, nullability, default, FK target/action, and whether export remains authoritative.
- Application owner approval for enum/text representation, supported model scope, generated-client/API changes, timestamp semantics, and requiredness.
- Security/database owner approval for tenant/RLS tests and test roles.
- Service owner decisions on five operational export-only tables and five transport tables absent from export.
- Separate approval of the migration-lineage and production adoption strategy before any SQL/migration work.

**Recommendation:** No Prisma edits yet. Approve the field contract first. All undecided fields remain unchanged; the tables above are proposed review targets only.

## 10. Safety and validation record

This document is documentation-only. No Supabase connection, SQL, Prisma schema/migration command, database modification, seed, commit, push, or deployment was performed. Review-only whitespace validation: `git diff --check` is the only check intended after writing this document.
