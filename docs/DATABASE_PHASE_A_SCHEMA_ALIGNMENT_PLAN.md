# SST ERP Phase A — Schema Alignment Plan

**Status:** Review proposal only. No Prisma schema, migration, database, production configuration, or data was changed or accessed for this plan.

**Repository revision scope:** This plan predates the GitHub synchronization to `f60f079`, which includes Prisma changes from `0414642`. Its schema diff is based on the earlier repository state and must be reconciled against the synchronized schema before implementation.

**Purpose:** Define the proposed Prisma-to-physical-schema alignment using the previously reviewed schema-only export and reconciliation documents. This is not an execution authorization. The live schema export is a structural snapshot; it does not prove the current live catalog, runtime compatibility, grants, data contents, or migration ledger.

**Decision already approved:** Keep application registries `institutions` / `users` and platform registries `"Institution"` / `"User"` separate, including IDs, relations, foreign keys, and security boundaries. No cross-registry mapping is inferred.

## 1. Evidence and limits

This plan is based on:

- [Canonical reconciliation specification](DATABASE_CANONICAL_RECONCILIATION_SPECIFICATION.md), including its complete scalar mismatch inventory and object inventories.
- [Architecture decision register](DATABASE_ARCHITECTURE_DECISION_REGISTER.md).
- [Migration recovery blueprint](DATABASE_MIGRATION_RECOVERY_IMPLEMENTATION_BLUEPRINT.md).
- [Final approval checklist](DATABASE_FINAL_APPROVAL_CHECKLIST.md).
- The private schema-only export previously reviewed at `C:\Users\<your-user>\Desktop\sst-erp-schema-only.sql`. The export is not copied into the repository.

The export reported 187 tables, 6 compatibility views, 61 PostgreSQL enums, 372 foreign keys, 474 indexes, 149 RLS-enabled tables, and 295 policies. Prisma declares 186 models and 62 enums. The report found 84 model-mapped tables with no `CREATE TABLE` in the tracked 42 migrations, 5 Prisma-mapped tables absent from the export, and 5 exported tables with no Prisma model. These are inventory findings, not instructions to create or drop objects.

The listed differences below are proposals to make Prisma describe the exported physical types. Before implementation, recheck the current catalog and establish the target environment, schema owner, app compatibility, and migration state. Stop if those differ from the reviewed export.

## 2. Proposed Prisma alignment

### 2.1 Identifier and tenant-key types

Use the export's type for each exact physical column. Do not apply a blanket UUID conversion or infer types from values or names.

**Propose removing `@db.Uuid` / UUID Prisma declarations and using Prisma `String` for the following export-TEXT fields:**

- AcademicYear: `id`, `institutionId`; AcademicTerm: `institutionId`, `academicYearId`; AcademicHoliday: `academicYearId`.
- Course: `id`, `institutionId`; Subject: `id`, `institutionId`, `courseId`.
- AdmissionApplication: `id`, `institutionId`, `academicYearId`, `courseId`, `convertedStudentId`; AdmissionEnquiry: `academicYearId`.
- Staff: `institutionId`, `userId`, `departmentId`; TeacherQualification: `institutionId`; TeacherDocument: `institutionId`, `reviewedByUserId`; TeacherBankInformation: `institutionId`; TeacherProfileCorrectionRequest: `institutionId`, `requestedByUserId`, `reviewedByUserId`.
- Guardian: `institutionId`, `userId`; StudentGuardian: `studentId`, `institutionId`; FacultySubjectAssignment: `institutionId`, `academicYearId`, `subjectId`; PeriodConfig: `institutionId`, `academicYearId`.
- TimetableSlot: `id`, `institutionId`, `courseId`, `subjectId`, `teacherId`; TimetableSubstitution: `timetableSlotId`, `originalTeacherId`, `substituteTeacherId`; TimetableRevision: `academicYearId`.
- AttendanceThresholdConfig: `institutionId`, `academicYearId`, `courseId`; StudentAttendance: `institutionId`, `studentId`, `academicYearId`, `subjectId`, `timetableSlotId`; AttendanceCorrectionAudit: `institutionId`, `correctedByUserId`; FacultyAttendance: `institutionId`, `verifiedByUserId`.
- ExamHall: `institutionId`; Examination: `institutionId`, `academicYearId`; ExamSubjectSlot: `institutionId`, `subjectId`; ExamEligibilityOverride: `institutionId`, `studentId`, `requestedByUserId`, `approvedByUserId`.
- IAAssessment: `institutionId`, `academicYearId`, `courseId`, `subjectId`; IAComponent: `institutionId`; MarksSheet: `institutionId`, `academicYearId`, `courseId`, `subjectId`, `submittedByUserId`, `reviewedByUserId`; StudentAssessmentMark: `institutionId`, `studentId`; StudentComponentScore: `institutionId`, `studentId`; MarksAuditLog: `institutionId`, `changedByUserId`.
- GradingScale: `institutionId`, `courseId`; ResultBatch: `institutionId`, `academicYearId`, `courseId`, `approvedByUserId`; StudentSemesterResult: `institutionId`, `studentId`, `academicYearId`, `courseId`; StudentSubjectResult: `institutionId`, `studentId`, `subjectId`; ResultAuditLog: `institutionId`, `changedByUserId`.
- PromotionHistory: `institutionId`, `studentId`, `fromAcademicYearId`, `fromCourseId`, `toAcademicYearId`, `toCourseId`, `executedByUserId`; PromotionAuditLog: `institutionId`, `studentId`, `performedByUserId`.
- CertificateNumberConfig: `institutionId`; CertificateApplication: `institutionId`, `studentId`, `reviewedByUserId`, `approvedByUserId`; CertificateAuditLog: `institutionId`, `studentId`, `performedByUserId`.
- StudentDocument: `id`; GuardianAccount: `id`, `institutionId`, `userId`; GuardianLink: `id`, `guardianAccountId`.
- Teacher: `id`, `institutionId`, `userId`; Enrollment: `id`, `academicYearId`, `courseId`; AttendanceRecord: `id`, `enrollmentId`, `subjectId`; CampusInOutLog: `id`; AssessmentRecord: `id`, `enrollmentId`, `subjectId`.
- ExamSchedule: `id`, `institutionId`, `academicYearId`; ExamSlot: `id`, `examScheduleId`; ExamAdmitCard: `id`, `examScheduleId`; ExamResult: `id`, `examScheduleId`, `subjectId`.
- FeeInvoice: `id`, `enrollmentId`, `academicYearId`; FeeInvoiceItem: `id`, `invoiceId`; FeePayment: `id`, `invoiceId`; FeeReceipt: `id`, `institutionId`, `feePaymentId`; CashierSettlementAdjustment: `relatedPaymentId`; NotificationDeliveryLog: `feePaymentId`, `feeReceiptId`.
- LmsCourseMaterial: `id`, `institutionId`, `subjectId`; Assignment: `id`, `institutionId`, `subjectId`; AssignmentSubmission: `id`, `assignmentId`; Quiz: `id`, `institutionId`, `subjectId`; QuizQuestion: `id`, `quizId`; QuizAttempt: `id`, `quizId`.
- ElectiveCourse: `id`, `institutionId`, `courseId`, `subjectId`; ElectiveSelection: `id`, `electiveCourseId`.
- HostelBlock: `id`; HostelRoom: `id`; HostelBed: `id`; HostelAllocation: `id`; HostelLeaveRequest: `id`; HostelMaintenanceTicket: `id`; HostelAttendance: `id`.
- TransportAllocation: `id`; Event: `id`, `institutionId`, `hostTeacherId`; ResourceBooking: `id`; MentoringRecord: `id`, `mentorTeacherId`; LogBookEntry: `id`; Feedback: `id`; ParentTeacherMeeting: `teacherId`, `guardianId`.
- ApprovalRequest: `id`, `institutionId`, `userId`, `reviewedByUserId`; StudentImportFeeDetail: `academicYearId`; StudentFeeAssignment: `academicYearId`, `invoiceId`; StudentFeeOpeningBalance: `amount` is numeric, not an identifier.

The report additionally identifies export-TEXT IDs and references for `Student` and multiple associated academic/finance models. Apply the exact per-field entries in section 4 of the reconciliation specification as the authoritative checklist; do not infer additional type changes from this summary. Keep platform `"Institution"` / `"User"` UUID identifiers as UUID. Keep app `institutions.id` and `users.id` as TEXT. `SubscriptionPlan`, `InstitutionSubscription`, `Invoice`, `Payment`, and other platform billing relations must follow their own mapped platform object contracts, not the application tenant-key pattern.

The reconciliation report's raw type-difference list also includes decimal declarations whose precision/scale match the export (for example `Decimal(5,2)` versus `numeric(5,2)`). These are not type changes unless the actual Prisma native annotation differs; validate each before editing. Likewise `text` versus `varchar(n)` requires an explicit owner decision about bounds and write validation; it is not a mechanical widening/narrowing exercise.

### 2.2 Other scalar and enum differences

Propose these exact corrections to Prisma declarations, subject to the current catalog and application review:

| Model.field | Exported physical contract | Proposed Prisma treatment | Compatibility note |
|---|---|---|---|
| `Institution.type`, `Institution.status` | Nullable `text` | Represent as nullable `String`; retain domain validation in application code until an enum contract is approved | Existing Prisma enums constrain callers and may not match arbitrary stored values |
| `Institution.country` | Nullable | Make nullable in Prisma | Review all readers/writers for assumptions |
| `Institution.code` | Non-null | Make required in Prisma only after confirming all rows and create paths satisfy it | Existing nullable writes could fail |
| `User.fullName`, `User.role` | Non-null | Make required in Prisma after usage review | API/UI optionality must be reconciled |
| `User.emailVerifiedAt` | `timestamp with time zone` | Add `@db.Timestamptz(3)` (or exact precision from export) | Verify timezone expectations in serializers |
| `AcademicYear.updatedAt` | Nullable `timestamptz` | Nullable Prisma field with matching native type | Required writes must not be assumed |
| `AcademicTerm.name`, `code`, `status` | `varchar(255)`, `varchar(50)`, `varchar(50)` | Match native varchar bounds or keep broader Prisma String only if accepted by contract | Validate max lengths at API boundary |
| `Course.degreeType`, `Course.status` | Nullable text | Nullable `String` | Retire enum assumptions only after call-site audit |
| `Course.durationYears`, `totalCredits`, `updatedAt` | Nullable; updatedAt `timestamptz` | Match nullability/native timestamp | Defaults and optional write paths need review |
| `Subject.type`, `Subject.status` | Nullable text | Nullable `String` | Same enum compatibility requirement |
| `Subject.courseId`, `code`, `semester` | Non-null | Required Prisma fields | Backfill/validation needed if live nulls exist |
| `Subject.hoursPerWeek`, `updatedAt` | Nullable; updatedAt `timestamptz` | Match export | Review calculations and ordering |
| `Staff.departmentId` | Nullable TEXT | Nullable String | Do not make relation required without data and app review |
| `Student.dob` | `timestamptz` | Match timestamp native type | Review date-only semantics and timezone conversion |
| `Student.gender` | text | String (nullable only if export says nullable) | Preserve values; enum validation moves to app pending approval |
| `Student.status` | PostgreSQL enum `public."StudentStatus"` | Map to approved Prisma enum only after exact labels/mapping review | Prisma currently String; migration/schema enum parity must be validated |
| `StudentEnrollmentHistory.status` | text | String, not enum | Preserve legacy values |
| `TimetableSlot.status` | nullable text | nullable String | Existing enum labels are not physical enum labels |
| `TimetableSlot.updatedAt` | nullable `timestamptz` | nullable timezone-aware timestamp | Review timestamp semantics |
| `PromotionHistory.decision` | text with a different value set than Prisma enum | String pending an approved domain translation | Do not translate persisted values implicitly |
| `CertificateNumberConfig.certificateType` | text with different labels than Prisma enum | String pending an approved mapping | Existing data may use export-only labels |
| `CertificateApplication.status` | text with different labels than Prisma enum | String pending an approved mapping | Requires UI/API compatibility review |
| Decimal fields listed in reconciliation section 4 | Matching `numeric(p,s)` precision/scale | Retain equivalent Prisma Decimal mapping; correct only confirmed precision/scale differences | Avoid needless type churn |
| Export `varchar(n)` versus Prisma `text` fields | Bounded varchar in export | Match exact native varchar where the bound is part of the contract | API validation must enforce bounds |

The enum inventory has actual divergences, not just ordering: `DepartmentStatus`, `SectionStatus`, `PromotionBatchStatus`, `PromotionDecision`, `PromotionRecordStatus`, `CertificateType`, `CertificateApplicationStatus`, and `IssuedCertificateStatus` have differing or missing physical labels/types; `StudentStatus` exists in PostgreSQL but is absent in Prisma, while `EnrollmentStatus` and `TimetableSlotStatus` are Prisma-only in the export comparison. Do not make bulk enum changes. Confirm each model's actual column type and stored values before choosing enum or text representation.

### 2.3 Field coverage differences

**Prisma-declared but absent from export (14 fields):**

- `TransportAllocation.startDate`, `endDate`, `status`, `changeRequestReason`, `changeRequestedAt`, `changeApprovedBy`, `changeApprovedAt`.
- `TransportVehicle.routeNumber`, `routeName`, `driverId`, `attendantId`, `registrationExpiry`.
- `InstitutionSubscription.institutionSnapshot`.
- `Invoice.institutionSnapshot`.

These are not automatically safe to add: first inspect runtime use, intended data, provider constraints, and whether the feature belongs in a separate lineage. Adding nullable columns without database defaults is usually additive at storage level, but still requires API/UI compatibility and application behavior tests. Snapshot fields need an owner-approved serialization and retention contract.

**Export-only fields missing from Prisma (21 fields):**

- `User.passwordResetTokenHash`, `passwordResetExpiresAt`, `otpMobile`, `otpMobileVerifiedAt`.
- `AdmissionApplication.guardianOccupation`, `documentsJson`, `remarks`, `reviewedByUserId`, `reviewedAt`.
- `PromotionStudentRecord.enrollmentId`, `currentSemester`, `currentCgpa`, `currentSgpa`, `backlogCount`, `earnedCredits`, `totalCredits`.
- `HostelAllocation.hostelName`, `roomNumber`, `bedNumber`, `wardenName`, `wardenContact`.

These are schema-only Prisma additions when their physical columns are confirmed. Adding Prisma fields does not alter the database. Confirm nullability, exact DB native types, defaults, and whether sensitive values should be selected/returned by general queries (notably password-reset hashes and OTP data).

**Model/object coverage requiring explicit disposition:**

- Prisma-mapped tables absent from the export: `transport_vehicle_documents`, `transport_drivers`, `transport_attendants`, `transport_stops`, `transport_schedules`.
- Export tables without Prisma models: `otp_rate_limits`, `teacher_portal_seed_batches`, `teacher_portal_seed_records`, `teacher_portal_seed_state`, `teacher_sessions`.
- Preserve six view-backed mappings: `AcademicYear` → `academic_years`, `AdmissionApplication` → `admission_applications`, `Course` → `courses`, `Student` → `students`, `Subject` → `subjects`, `TimetableSlot` → `timetable_slots`. Confirm object kind and view definition before changing model mapping or attempting DDL.

## 3. Safe additive versus compatibility-sensitive work

### Prisma-only, no physical database change

After owner-approved contracts, these changes are physically non-mutating:

1. Change Prisma scalar/native type annotations to match already-existing physical columns.
2. Correct Prisma optionality/default metadata to match the catalog (application behavior still needs testing).
3. Add Prisma scalar fields for confirmed export-only columns.
4. Correct `@@map` / `@map` metadata to point at verified existing tables or views.
5. Align Prisma enum declarations only when the physical column is actually that enum and every persisted label is represented.

“Prisma-only” does not mean risk-free: generated client signatures change. Rebuild all callers and run authenticated CRUD, authorization, and tenant-isolation tests before deployment.

### Additive database changes, if owners approve them later

The export alone does not establish that any new database column is required. For a confirmed missing physical field/object that the active application needs, prepare a separate timestamped forward migration only after scope approval. Prefer nullable columns first, with no destructive default rewrite; add indexes and constraints after duplicate/orphan checks. New FKs should be added `NOT VALID` where PostgreSQL supports the exact constraint, then validated after data inspection. Avoid long blocking index builds; use an owner-reviewed concurrent strategy and its transaction limitations. RLS policies, grants, enums, views, and operational tables require separate security/service-owner approval.

### Data migration or application work required

- Any physical UUID↔TEXT conversion: **not proposed as Phase A**. Requires data profiling for non-UUID strings, dependent FK graph analysis, staged dual-read/write or shadow columns, backfill, validation, app compatibility, and tested rollback.
- Requiredness changes where export has NULLs: migration/backfill and writer compatibility required; do not tighten based only on Prisma declarations.
- enum label/value changes or text↔enum conversion: persisted-value inventory and application mapping/backfill required.
- timestamp without time zone↔with time zone: semantics decision and explicit conversion rules required; this can change instants.
- adding required columns, defaults that rewrite or semantically populate existing rows, unique constraints, and validated FKs: data checks and constraint validation required.
- any new FK, relation, view, RLS policy, or role/grant change: dependency/security review and workflow testing required.

No migration SQL is included in this proposal.

## 4. Migration and dependency strategy

1. Preserve all existing 42 migration directories, SQL, and checksums. Do not rename or rewrite historical migrations.
2. Do not replay the current legacy lineage on a fresh database: reconciliation found it is not a complete application baseline and known migrations assume objects already exist.
3. Before implementation, compare the target's current catalog and `_prisma_migrations` against the reviewed export and record exact differences. This Phase A plan does not authorize production access or mutation.
4. Use an owner-approved migration architecture for a fresh-install baseline separately from existing-installation forward changes. The earlier blueprint proposes a separate canonical lineage; that strategy remains subject to database-owner approval and must not silently change the existing lineage.
5. Order any future canonical baseline by dependencies: required database types and independently provisioned roles; separate registry/core tables; dependent application tables; keys/FKs; indexes; views; RLS policies after roles/policy semantics are approved. This is a design order, not generated SQL.
6. For existing installs, author only timestamped additive forward migrations after catalog and ledger comparison. Do not use `migrate resolve` to conceal missing objects or failed migrations.

Known migration concerns to resolve in a later, separately reviewed migration phase include: `0_init` being platform-only; `10_event_host_teacher` requiring pre-existing application objects; `20261127_super_admin_mfa_and_rate_limit` referring to `"PlatformUser"`; `12_staff_table_sync` using UUID references against exported TEXT application keys; `20261216_timetable_period_configs` using a platform/UUID relation where export indicates application/TEXT ownership; `10_multi_division_core` assuming existing tables; and lexicographic ordering of the existing folder names. No existing folder should be edited as part of Phase A alignment.

## 5. Preflight, verification, and recovery gates

### Required preflight before any implementation

- Owners approve a per-model/per-field contract, including supported models, view-backed models, enum value mapping, nullability/default semantics, and text bounds.
- Obtain a fresh, owner-authorized schema-only snapshot and migration ledger for the intended environment; compare against the reviewed export and stop on any discrepancy.
- Inventory exact tables/views/columns, PostgreSQL types, defaults, constraints, indexes, FK actions, RLS policies, roles, grants, and extensions.
- Search application source for every changed Prisma field/model and test API, auth, and tenant boundary behavior.
- For any proposed DB change, produce an exact dependency/order plan, preflight row/orphan/duplicate counts, lock estimate, backup/restore evidence, and rollback plan.
- Validate target identity from a fail-closed environment wrapper before every database command; never inherit production `.env` variables into local testing.

### Verification after Prisma-only alignment

- `prisma validate` and client generation using isolated test configuration only.
- Automated contract assertions for both registry domains, exact mapped types, nullability, enum labels, and six view mappings.
- CRUD/read tests using synthetic non-UUID TEXT identifiers as well as UUID platform IDs.
- Authenticated Super Admin and Institution Admin workflows; cross-tenant denial tests; verify RLS with least-privilege non-owner roles.
- Compare all generated Prisma model mappings to catalog metadata; no unexplained mismatch remains.

### Verification after a separately approved additive migration

- Before/after catalog diff: expected columns/indexes/constraints only, no missing or changed existing records.
- Verify all FK and unique constraints, validation state, index validity, view definitions, RLS policies, grants, and both registries independently.
- Run application smoke/regression tests and query plans on synthetic or approved non-production data.
- Confirm audit/history and financial records are unchanged; report counts/checksums for protected tables where appropriate.

### Recovery

- For Prisma-only changes: revert only the reviewed code change before release; no database rollback is involved.
- For additive DDL: do not assume rollback is safe after application writes begin. Prefer forward repair; any reverse operation must be separately reviewed for data retention and must not drop populated columns/tables.
- Stop on first failed migration or catalog mismatch. Do not mark it applied, skip it, reset, `db push`, disable constraints, or delete records to make migration pass.
- Restore only from a verified, restorable backup under the database owner's recovery procedure. This proposal does not establish that a production backup has been verified.

## 6. Proposed Phase A file scope and acceptance

After this plan is reviewed and the contract approved, the proposed code-only Phase A changes are:

- Modify `prisma/schema.prisma` only for approved mappings and field contracts described above.
- Add `tests/database-schema-reconciliation.test.ts` to assert selected table/view mappings, scalar types, nullability, and enum labels.
- Add `tests/database-registry-boundaries.test.ts` to assert that application and platform identities remain independent.
- Regenerate Prisma Client locally through the isolated test configuration; do not include generated secrets or database content.

No migration file is part of Phase A unless owners separately approve a specific physical additive change after preflight. No Supabase access, live SQL, migration, database write, test seed, commit, push, or deploy is authorized by this proposal.

**Acceptance criteria:** all supported Prisma models map to verified existing objects; every scalar discrepancy is resolved or explicitly documented as an approved exception; no arbitrary TEXT identifier is cast to UUID; both registries and their security boundaries remain separate; all six compatibility views remain intact; build/tests and isolated authenticated tenant checks pass.

## 7. Approvals still needed

The registry-separation decision is already approved. Before code implementation, request explicit approval from the responsible owners for:

1. Application/database owners: model support and per-field TEXT/UUID contracts.
2. Application owner: enums versus text, enum label translations, nullability/default behavior, and API/client compatibility.
3. Application/service owners: five export-only tables and five absent transport tables.
4. Application/database owners: six compatibility view definitions, ownership, and lifecycle.
5. Security/database owner: RLS role membership, grants, default privileges, connection identities, and least-privilege test approach.
6. Database owner: legacy/canonical migration-lineage strategy and per-environment adoption.
7. Database owner: any actual production forward migration, preflight, backup/restore, lock, and rollback runbook.

**Current status:** Documentation plan prepared for review only. No live database execution or Prisma implementation has begun.
