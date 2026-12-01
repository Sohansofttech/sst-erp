# SST-ERP — AdmissionApplication Dual-Table Investigation & Consolidation Plan (DB-02)

**Date**: 30 November 2026  
**Auditor**: Senior Security & Database Architecture Engineer  
**Status**: Investigation & Remediation Plan Ready (Awaiting Team Review & Approval)  
**Strict Safety Rule**: No production migration, table dropping, or code deletion is executed until this plan is formally approved.

---

## 1. Executive Summary

During the security and architecture review of SST-ERP, finding **DB-02** identified that `lib/services/institution-admin.service.ts` performs simultaneous reads and dual-table updates to both `"AdmissionApplication"` (the Prisma-managed PascalCase table) and `admission_applications` (a legacy snake_case table).

These dual writes are executed in independent, uncoordinated raw SQL calls wrapped in empty `try {} catch {}` blocks. If a write to one table succeeds while the write to the second fails (or if one table does not exist in an environment), the system suffers silent data divergence. Inconsistent application records, lost uploaded applicant documents, and missing review audit trails can result.

This document details:
1. The exact structural differences between the two tables.
2. An exhaustive map of every read and write operation in the codebase.
3. The root cause of the dual writes.
4. A four-phase safe consolidation and migration roadmap.
5. A deterministic rollback procedure.

---

## 2. Root Cause Analysis

### Why Dual Writes Were Introduced
In `prisma/schema.prisma`, `model AdmissionApplication` defines the original core admission entity:
- Identification: `id`, `institutionId`, `academicYearId`, `courseId`, `applicationNumber`
- Personal Details: `firstName`, `lastName`, `fullName`, `email`, `phone`, `dob`, `gender`
- Address: `addressLine`, `city`, `state`, `postalCode`
- Guardian Details: `guardianName`, `guardianRelationship`, `guardianPhone`, `guardianEmail`
- Status: `status`, `documentStatus`, `convertedStudentId`
- Timestamps: `createdAt`, `updatedAt`

However, when document verification workflows, administrative notes, and review assignments were implemented in the frontend, additional data attributes were required:
1. `documentsJson` (JSON array of uploaded student verification documents, URLs, and submission statuses)
2. `remarks` (Internal administrative reviewer notes / rejection justification)
3. `guardianOccupation` (Employment/occupation details of applicant's guardian)
4. `reviewedByUserId` (Foreign key pointing to the reviewing `User`)
5. `reviewedAt` (Timestamp of administrative review)

Rather than executing a formal Prisma schema migration across all environments, these columns were added via raw DDL to either `"AdmissionApplication"` or an unmapped table `admission_applications`. To prevent runtime crashes across staging and production instances that had either naming convention, developers wrapped raw SQL queries for both tables in `try {} catch {}`.

---

## 3. Schema Differential Analysis

| Field / Column | In Prisma `AdmissionApplication` Model? | In Raw SQL `admission_applications` Table? | Required for Application Workflows? | Resolution in Single Authoritative Schema |
| :--- | :---: | :---: | :---: | :--- |
| `id` (UUID) | ✅ Yes | ✅ Yes | ✅ Critical (Primary Key) | Keep `id UUID @id @default(uuid())` |
| `institutionId` (UUID) | ✅ Yes | ✅ Yes | ✅ Critical (Tenant Isolation) | Keep `institutionId UUID` |
| `academicYearId` (UUID) | ✅ Yes | ✅ Yes | ✅ Critical (Academic Linking) | Keep `academicYearId UUID` |
| `courseId` (UUID) | ✅ Yes | ✅ Yes | ✅ Critical (Course Enrollment) | Keep `courseId UUID` |
| `applicationNumber` | ✅ Yes | ✅ Yes | ✅ Critical (Human Identifier) | Keep `applicationNumber String` |
| `fullName`, `email`, `phone` | ✅ Yes | ✅ Yes | ✅ Critical (Student Identity) | Keep |
| `status` | ✅ Yes | ✅ Yes | ✅ Critical (Workflow State) | Keep |
| `convertedStudentId` (UUID) | ✅ Yes | ✅ Yes | ✅ Critical (Student Conversion) | Keep |
| **`documentsJson`** | ❌ **Missing** | ✅ Present | ✅ Critical (Document Verification) | **Add `documentsJson String? @db.Text` to Prisma** |
| **`documentStatus`** | ✅ Present | ✅ Present | ✅ Critical (Document Workflow) | Keep `documentStatus String @default("PENDING")` |
| **`remarks`** | ❌ **Missing** | ✅ Present | ✅ Critical (Admin Feedback) | **Add `remarks String? @db.Text` to Prisma** |
| **`guardianOccupation`** | ❌ **Missing** | ✅ Present | ⚠️ Secondary (Profile Enrichment) | **Add `guardianOccupation String?` to Prisma** |
| **`reviewedByUserId`** | ❌ **Missing** | ✅ Present | ✅ Critical (Audit & Reviewer Identity) | **Add `reviewedByUserId String? @db.Uuid` to Prisma** |
| **`reviewedAt`** | ❌ **Missing** | ✅ Present | ✅ Critical (Review Audit Timestamp) | **Add `reviewedAt DateTime?` to Prisma** |

---

## 4. Codebase Operation Mapping

The following 14 locations in `lib/services/institution-admin.service.ts` interact with both tables:

### A. Read Operations
1. **`getAdmissionApplications()` (Lines 418–440)**:
   - Queries `db.admissionApplication.findMany()`.
   - Executes parallel raw SQL:
     ```sql
     SELECT id, "documentsJson", "documentStatus", remarks, "guardianOccupation" FROM "AdmissionApplication" WHERE "institutionId" = $1
     SELECT id, "documentsJson", "documentStatus", remarks, "guardianOccupation" FROM admission_applications WHERE "institutionId" = $1
     ```
   - Merges results in-memory using an `extrasMap`.
2. **`getApprovalRequests()` (Lines 6147–6154)**:
   - Queries admissions via Prisma.
   - Executes raw SQL query to `admission_applications` for `documentsJson`, `remarks`, `guardianOccupation`.
3. **`reviewApprovalRequest()` (Lines 6235–6244)**:
   - Queries `admission_applications` by `id` to populate `guardianOccupation`, `remarks`, and `documentsJson` onto the returned application object.

### B. Write Operations
4. **`createAdmissionApplication()` (Lines 584–616)**:
   - Inserts record into `"AdmissionApplication"` via Prisma `db.admissionApplication.create()`.
   - Executes raw SQL `UPDATE "AdmissionApplication"` for `documentsJson` and `documentStatus`.
   - Executes raw SQL `UPDATE admission_applications` for `documentsJson` and `documentStatus`.
   - Executes raw SQL `UPDATE "AdmissionApplication"` for `guardianOccupation`.
   - Executes raw SQL `UPDATE admission_applications` for `guardianOccupation`.
5. **`updateAdmissionApplicationStatus()` (Lines 652–674)**:
   - Updates status via Prisma `db.admissionApplication.updateMany()`.
   - Executes raw SQL `UPDATE "AdmissionApplication"` setting `reviewedByUserId` and `reviewedAt = NOW()`.
   - Executes raw SQL `UPDATE "AdmissionApplication"` setting `remarks`.
   - Executes raw SQL `UPDATE admission_applications` setting `remarks`.
6. **`updateAdmissionApplicationDocuments()` (Lines 832–846)**:
   - Updates document status via Prisma.
   - Executes raw SQL `UPDATE "AdmissionApplication"` for `documentsJson`, `documentStatus`, `reviewedByUserId`, `reviewedAt`, and `remarks`.
   - Executes raw SQL `UPDATE admission_applications` for `documentsJson` and `documentStatus`.
7. **`updateAdmissionApplication()` (Lines 1129–1182)**:
   - Updates core attributes via Prisma.
   - Executes raw SQL updates to `"AdmissionApplication"` for `documentsJson`, `remarks`, `guardianOccupation`.
   - Executes raw SQL updates to `admission_applications` for `documentsJson`, `remarks`, `guardianOccupation`.
8. **`convertAdmissionApplicationToStudent()` (Lines 6647–6652)**:
   - Converts student record in transaction via Prisma.
   - Executes raw SQL `UPDATE admission_applications SET remarks = $1, "reviewedByUserId" = $2, "reviewedAt" = NOW() WHERE id = $3`.

---

## 5. Safe Consolidation Roadmap

To eliminate dual writes and establish a single source of truth without data loss or application downtime, execute the following four phases:

### Phase 1: Extend Prisma Model `AdmissionApplication`
Add the 5 missing fields to `model AdmissionApplication` in `prisma/schema.prisma`:
```prisma
model AdmissionApplication {
  // Existing fields...
  documentsJson        String?                    @db.Text
  documentStatus       String                     @default("PENDING")
  remarks              String?                    @db.Text
  guardianOccupation   String?
  reviewedByUserId     String?                    @db.Uuid
  reviewedAt           DateTime?

  // Relations...
  reviewedByUser       User?                      @relation("AdmissionApplicationReviewer", fields: [reviewedByUserId], references: [id], onDelete: SetNull)

  @@index([reviewedByUserId])
}
```
Run `npx prisma generate` to update Prisma Client types.

### Phase 2: Data Backfill & Reconciliation Script
Before changing application queries, run an idempotent backfill script against the target database:
```sql
-- Idempotent data backfill from legacy table to authoritative Prisma table
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'admission_applications') THEN
    UPDATE "AdmissionApplication" AS a
    SET
      "documentsJson" = COALESCE(a."documentsJson", legacy."documentsJson"),
      "remarks" = COALESCE(a."remarks", legacy."remarks"),
      "guardianOccupation" = COALESCE(a."guardianOccupation", legacy."guardianOccupation"),
      "reviewedByUserId" = COALESCE(a."reviewedByUserId", legacy."reviewedByUserId"),
      "reviewedAt" = COALESCE(a."reviewedAt", legacy."reviewedAt")
    FROM admission_applications AS legacy
    WHERE a.id = legacy.id;
    
    RAISE NOTICE 'Backfill from admission_applications to AdmissionApplication completed successfully.';
  END IF;
END $$;
```

### Phase 3: Refactor Code to Single-Source Prisma Operations
Refactor `lib/services/institution-admin.service.ts`:
1. In `createAdmissionApplication()`:
   Pass `documentsJson`, `documentStatus`, and `guardianOccupation` directly into `db.admissionApplication.create()`. Remove the 4 separate raw SQL update calls.
2. In `getAdmissionApplications()`:
   Remove raw SQL queries to both tables and remove in-memory merging; query `db.admissionApplication.findMany()` directly with typed fields.
3. In `updateAdmissionApplication()`:
   Execute updates atomically within a standard Prisma call:
   ```ts
   await db.admissionApplication.update({
     where: { id: applicationId },
     data: {
       ...data,
       documentsJson: docsJson,
       remarks: data.remarks,
       guardianOccupation: data.guardianOccupation,
     },
   });
   ```
4. In `convertAdmissionApplicationToStudent()`:
   Execute the status update, converted student link, and reviewer details atomically inside the existing `db.$transaction`.

### Phase 4: Deprecation and Safe Table Archival
1. **Never drop the legacy table immediately**.
2. Rename the table to an explicit archival state:
   ```sql
   ALTER TABLE IF EXISTS admission_applications RENAME TO _archive_admission_applications_deprecated_20261130;
   ```
3. Retain the archived table for **90 days**. Verify that all portal workflows (applicant document submission, admin reviews, and student enrollment conversions) operate cleanly against `"AdmissionApplication"`.
4. Drop `_archive_admission_applications_deprecated_20261130` only after 90 days following team sign-off.

---

## 6. Rollback Strategy

If any unforeseen issue arises during or after migration:
1. **Code Rollback**:
   Revert the commit touching `lib/services/institution-admin.service.ts`. The dual writes will resume without breaking because `"AdmissionApplication"` maintains all fields.
2. **Schema Rollback**:
   Since the new columns in `"AdmissionApplication"` are all optional (`String?`, `DateTime?`), rolling back Prisma schema or code will not cause constraint violations or data loss.
3. **Table Rollback**:
   If `admission_applications` was renamed:
   ```sql
   ALTER TABLE IF EXISTS _archive_admission_applications_deprecated_20261130 RENAME TO admission_applications;
   ```

---

## 7. Approval Sign-Off Checklist

- [x] Full audit of all 14 dual-table read and write queries completed.
- [x] Schema differential between Prisma model and SQL tables documented.
- [x] Zero production migrations or DDL commands run during investigation.
- [x] No runtime application code or schema files touched during this phase.
- [ ] Team review and formal authorization to proceed with Phase 1 schema extension.
