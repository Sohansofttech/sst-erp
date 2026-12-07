# SST-ERP Phase 1 (P0) SQL Migration Proposal

> **STATUS: PROPOSAL ONLY — NOT EXECUTED**  
> Per Phase 1 safety rules, no production DDL was executed and `prisma/schema.prisma` was left unmodified where a live database constraint/column change is required first. Review and approve before executing against production.

---

## 1. DB-019: Scope `fee_payments.transactionRef` Uniqueness to `(institutionId, transactionRef)`

### Why a DB Change Is Required
Live `fee_payments` currently has global unique index `"fee_payments_transactionRef_key"` on `("transactionRef")`. Application lookups in `lib/services/payment.service.ts` and `lib/services/institution-admin.service.ts` now scope by `(institutionId, transactionRef)`, but PostgreSQL will still reject `"CASH-001"` in a second institution until the global unique index is replaced with a tenant-scoped composite unique index.

### Step 1 — Pre-Check (Read-Only)
Verify there are no existing duplicate `(institutionId, transactionRef)` pairs:
```sql
SELECT "institutionId", "transactionRef", COUNT(*) AS cnt
FROM public.fee_payments
GROUP BY "institutionId", "transactionRef"
HAVING COUNT(*) > 1;
```

### Step 2 — Non-Blocking Index Migration (Direct Migration Connection, Port 5432)
```sql
-- 1. Create the tenant-scoped unique index concurrently (no table write lock)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "fee_payments_institutionId_transactionRef_key"
ON public.fee_payments ("institutionId", "transactionRef");

-- 2. Drop the legacy global unique index/constraint after verifying the new index is valid
ALTER TABLE public.fee_payments
DROP CONSTRAINT IF EXISTS "fee_payments_transactionRef_key";
DROP INDEX CONCURRENTLY IF EXISTS "fee_payments_transactionRef_key";
```

### Step 3 — Post-Migration Prisma Schema Sync
Update `prisma/schema.prisma` (`FeePayment` model):
- Remove `@unique` from `transactionRef String`
- Add `@@unique([institutionId, transactionRef])`

### Rollback Plan
```sql
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "fee_payments_transactionRef_key"
ON public.fee_payments ("transactionRef");
DROP INDEX CONCURRENTLY IF EXISTS "fee_payments_institutionId_transactionRef_key";
```

---

## 2. DB-034: Add `institutionId` Column to `student_documents`

### Why a DB Change Is Required
Live `student_documents` currently has no `institutionId` column (`lib/services/storage.service.ts` now validates student ownership when `institutionId` is passed, but database-level tenant scoping and RLS require `institutionId` on `student_documents`).

### Proposed SQL (Direct Migration Connection, Port 5432)
```sql
-- 1. Add nullable column first
ALTER TABLE public.student_documents
ADD COLUMN IF NOT EXISTS "institutionId" TEXT;

-- 2. Backfill from authoritative students table
UPDATE public.student_documents sd
SET "institutionId" = s."institutionId"
FROM public.students s
WHERE sd."studentId" = s."id"
  AND sd."institutionId" IS NULL;

-- 3. Verify zero unmapped rows before enforcing NOT NULL
SELECT COUNT(*) AS unmapped_rows
FROM public.student_documents
WHERE "institutionId" IS NULL;

-- 4. Enforce NOT NULL and index (only after unmapped_rows = 0)
ALTER TABLE public.student_documents
ALTER COLUMN "institutionId" SET NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS "student_documents_institutionId_studentId_idx"
ON public.student_documents ("institutionId", "studentId");
```
