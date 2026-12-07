# SST-ERP — Phase 3 Stage C: Database Index Optimization Audit

**Worktree:** `C:\Users\dega parthiv\Downloads\sst-erp-phase3-stage-c`  
**Branch:** `audit/phase3-stage-c-index-optimization` (based on `origin/main` @ `9d34f83`)  
**Audit Mode:** Strictly read-only (`BEGIN TRANSACTION READ ONLY` on live PostgreSQL + static codebase scan).  
**Safety Confirmation:** Zero Prisma schema changes, zero migrations, zero DDL (`CREATE INDEX` / `DROP INDEX` / `ALTER TABLE`), zero data modifications, zero commits/pushes.

---

## 1. Executive Summary

- **Live Database Inventory:** `292` indexes exist in the `public` schema on live PostgreSQL (`aws-0-ap-south-1.pooler.supabase.com:6543/postgres`).
- **P3-IDX-01 (Existing Index Audit):** `audit_logs` (`1,016` live rows) leads all tables in sequential reads (`8,915` `seq_scan`s, **`7,176,281` `seq_tup_read`**), followed by `institutions` (`1,303,511` `seq_tup_read`), `students` (`1,240,975` `seq_tup_read`), `"Institution"` (`549,975`), and `attendance_records` (`517,112`).
- **P3-IDX-02 (Missing Indexes):** Confirmed missing indexes on `fee_payments` (`gatewayOrderId`, `(institutionId, status)`, `invoiceId`), `students` (`(institutionId, "createdAt" DESC, id DESC)` for Stage B pagination), `guardian_links` (leading `institutionId`), and `teacher_portal_sessions` (`(institution_id, user_id)`).
- **P3-IDX-03 (Redundant Indexes):** Confirmed **3 redundant/duplicate indexes** in live PostgreSQL:
  1. `biometric_event_receipts_event_idx` (exact duplicate of `biometric_event_receipts_event_id_unique`).
  2. `User_otpMobile_idx` on `users` (exact duplicate of `User_otpMobile_key`).
  3. `Role_institutionId_idx` on `"Role"` (`idx_scan = 0`, left-prefix of `"Role_institutionId_code_key"`).
- **P3-IDX-04 (`::text` Conversions):** Found **`87` `::text` casts across `16` files** in `app/` and `lib/`. Live `information_schema.columns` proves legacy snake_case tables use `text` IDs while `"Institution"`, `"User"`, and `"AuditLog"` use `uuid` IDs—meaning `::text` on snake_case `text` columns is redundant, while `::text` on `uuid` PKs (`"Institution".id::text = ${id}`) defeats B-tree PK index lookups.

---

## 2. Existing Index Inventory (Key Tables — Live DB Verified)

| Table | Live Indexes (`pg_indexes`) | `seq_scan` / `seq_tup_read` | `idx_scan` |
| --- | --- | --- | --- |
| `audit_logs` | `pkey`, `createdAt_idx`, plus tenant/entity indexes | `8,915` / `7,176,281` | `1,378` |
| `AuditLog` | `pkey`, `createdAt_idx`, `(entity, entityId)`, `(institutionId, createdAt)`, `requestId_idx` (`0` scans), `(userId, createdAt)` | `1,588` / `262,171` | `1,552` |
| `students` | `pkey`, `userId_key`, `(institutionId, admissionNumber)`, `(institutionId, rollNumber)`, `(currentDivisionId, institutionId)` | `8,619` / `1,240,975` | `20,314` |
| `fee_invoices` | `pkey`, `(institutionId, invoiceNumber)`, `(institutionId, studentId)`, `(institutionId, divisionId)` | Low (11 rows) | Active |
| `fee_payments` | `pkey`, `transactionRef_key`, `(institutionId, studentId)` | Low (61 rows) | Active |
| `guardian_links` | `pkey`, `(guardianAccountId, studentId)`, `(studentId)` | `2,806` / `138,438` | `1,202` |
| `teacher_portal_sessions` | `pkey`, `token_hash_key` | Low | Active |
| `Role` | `pkey`, `(id, institutionId)`, `(institutionId, code)`, `(institutionId)` (`0` scans) | `1,138` / `34,446` | `23,189` |
| `users` | `pkey`, `email_key`, `email_lower_idx`, `(institutionId, email)`, `(institutionId, role)`, `User_otpMobile_key`, `User_otpMobile_idx` | `1,675` / `135,374` | `51,933` |

---

## 3. Slow Query Candidates

1. **`getAuditLogs` (`lib/services/institution-admin.service.ts:8223-8255`):** Executes `UNION ALL` across `audit_logs` and `"AuditLog"` using `WHERE "institutionId"::text = ${institutionId} ORDER BY "createdAt" DESC, id DESC LIMIT ... OFFSET ...`. On `"AuditLog"` (`uuid` `institutionId`), `"institutionId"::text` prevents using `"AuditLog_institutionId_createdAt_idx"`, contributing to `7.17M` `seq_tup_read` on `audit_logs` + `262K` on `"AuditLog"`.
2. **`getStudents` (`lib/services/institution-admin.service.ts:1225-1275`):** Stage B paginates with `WHERE "institutionId" = $1 ORDER BY "createdAt" DESC, id DESC LIMIT ... OFFSET ...`. `students` has no index on `("institutionId", "createdAt" DESC, id DESC)`.
3. **`settleCapturedFeePayment` & Webhook Settlement (`lib/services/fee-payment.service.ts`, `webhook-handler.ts`):** Queries `fee_payments` by `gatewayOrderId` and `(institutionId, status)` without indexes.
4. **Guardian Login Lookup (`app/api/auth/login/route.ts:481`):** Queries `guardian_links` by `("guardianAccountId", "institutionId")`; `guardian_links` has no leading `institutionId` index.

---

## 4. Missing Index Recommendations (`P3-IDX-02`)

| # | Table & Columns | Related Query Pattern | Evidence | Expected Benefit | Write / Storage Cost | Risk Level |
| --- | --- | --- | --- | --- | --- | --- |
| **M-1** | `fee_payments ("gatewayOrderId")` | Razorpay capture/webhook lookup (`fee-payment.service.ts`) | Verified absent in `pg_indexes` | Eliminates full table scan on `gatewayOrderId` | Negligible (~16 KB at 61 rows; 1 B-tree update/insert) | **Low** (with `CONCURRENTLY`) |
| **M-2** | `fee_payments ("institutionId", status)` | Pending/settled fee payment filtering & reconciliation | Verified absent in `pg_indexes` | Supports tenant-scoped status dashboards | Negligible (1 B-tree update/insert) | **Low** |
| **M-3** | `fee_payments ("invoiceId")` | Invoice payment history & FK joins | Verified absent in `pg_indexes` | Prevents seq scan when loading invoice payments | Negligible | **Low** |
| **M-4** | `students ("institutionId", "createdAt" DESC, id DESC)` | Stage B `GET /api/admin/students` pagination | `8,619` `seq_scan`s / `1.24M` `seq_tup_read` in `pg_stat_user_tables` | Index-only/index-ordered pagination without sort | Low (~32 KB at 316 rows; 1 index update/insert) | **Low** |
| **M-5** | `guardian_links ("institutionId", "guardianAccountId")` | Guardian login & portal lookup (`login/route.ts:481`) | `2,806` `seq_scan`s / `138K` `seq_tup_read`; no `institutionId` index | Enables tenant-scoped index scan on guardian auth | Negligible | **Low** |
| **M-6** | `teacher_portal_sessions (institution_id, user_id)` | Teacher session lookup & revocation (`teacher-session.ts`) | Only `pkey` and `token_hash_key` exist | Avoids seq scan when revoking/listing teacher sessions | Negligible | **Low** |
| **M-7** | `audit_logs ("institutionId", "createdAt" DESC)` | `getAuditLogs` & Stage B `GET /api/admin/audit-logs` | `7,176,281` `seq_tup_read` (highest in DB) | Major reduction in `seq_tup_read` on audit pagination | Low-Medium (1 B-tree update per audit insert) | **Low** |

---

## 5. Redundant Index Candidates (`P3-IDX-03`)

| # | Table & Index | Redundant With | Evidence (`pg_stat_user_indexes` / `pg_index`) | Expected Benefit | Risk Level |
| --- | --- | --- | --- | --- | --- |
| **R-1** | `biometric_event_receipts.biometric_event_receipts_event_idx` | `biometric_event_receipts_event_id_unique` (`("institutionId", "eventId")`) | Exact duplicate `indkey` verified in `pg_index` | Removes duplicate write overhead on every biometric scan | **Low** |
| **R-2** | `users."User_otpMobile_idx"` | `users."User_otpMobile_key"` (`("otpMobile")`) | Exact duplicate `indkey` verified in `pg_index` | Removes duplicate write overhead on `users` | **Low** |
| **R-3** | `"Role"."Role_institutionId_idx"` | `"Role_institutionId_code_key"` (`("institutionId", code)`) | `idx_scan = 0` (`16,384` bytes); strict left-prefix | Removes unused index maintenance on `"Role"` | **Low** |

*(Note: `academic_terms_academicYearId_idx` is **not** redundant with `academic_terms_one_current_per_year_idx` because the latter is partial `WHERE ("isCurrent" = true)`.)*

---

## 6. `::text` Conversion Findings (`P3-IDX-04`)

Static scan found **`87` `::text` casts across `16` files** (`lib/services/institution-admin.service.ts`: `17`, `lib/services/payment-gateway.service.ts`: `8`, `lib/auth/otp-accounts.ts`: `7`, `app/api/auth/setup-password/route.ts`: `6`, `lib/subscriptions/portal-data.ts`: `6`, `lib/services/teacher.service.ts`: `5`, `lib/security/tenant-context.ts`: `4`).

- **Verified Column Type Split (`information_schema.columns`):**
  - Legacy tables (`institutions`, `users`, `students`, `courses`, `academic_years`, `audit_logs`, `fee_invoices`, `fee_payments`, `guardian_links`, `teachers`, `approval_requests`) store IDs as **`text`**.
  - Platform tables (`"Institution"`, `"User"`, `"AuditLog"`) store IDs as **`uuid`**.
- **Impact:**
  1. Comparing `col::text = ${param}` on `"Institution".id` (`uuid`), `"User".id` (`uuid`), or `"AuditLog"."institutionId"` (`uuid`) prevents B-tree index usage (`34,070` `seq_scan`s on `"Institution"`, `16,841` on `"User"`).
  2. Comparing `col::text = ${param}` on `students`/`courses`/`fee_invoices` (`text`) is **redundant** because the column is already `text`.
- **Safe Fix Pattern:** Validate UUID format in JS (`isValidUuid`) and cast the **parameter** (`WHERE id = ${id}::uuid`) on `uuid` tables, while removing redundant `::text` casts on confirmed `text` columns.

---

## 7. Tenant Isolation & Security Impact

- Adding composite `(institutionId, ...)` indexes (`M-2`, `M-4`, `M-5`, `M-6`, `M-7`) strengthens tenant-scoped query plans so institution filters are always index-leading.
- Removing `::text` on `"AuditLog"."institutionId"` and `"Institution".id` (with `::uuid` on validated parameters) preserves strict tenant isolation while restoring index usage.
- Dropping exact-duplicate indexes (`R-1`, `R-2`, `R-3`) has zero impact on uniqueness or tenant isolation because the surviving `UNIQUE` indexes enforce the exact same constraints.

---

## 8. Performance Impact Estimates

- **High Impact (Verified):** Adding `audit_logs ("institutionId", "createdAt" DESC)` + fixing `"AuditLog"."institutionId"::text` targets the #1 sequential-read bottleneck (`7.17M` `seq_tup_read`).
- **Medium-High Impact (Verified):** Adding `students ("institutionId", "createdAt" DESC, id DESC)` + removing redundant `::text` on `"Institution"`/`"User"` targets `1.24M` (`students`), `550K` (`"Institution"`), and `429K` (`"User"`) `seq_tup_read`.
- **Preventative High Impact (Scale Readiness):** Adding `fee_payments` indexes (`M-1`, `M-2`, `M-3`) prevents linear degradation as payment volume grows beyond current `61` rows.

---

## 9. Production Evidence & Limitations

- **Verified Live Evidence:** `pg_indexes` (`292` indexes), `pg_stat_user_tables`, `pg_stat_user_indexes`, `pg_index` duplicate key analysis, and `information_schema.columns` were all queried in `BEGIN TRANSACTION READ ONLY`.
- **Limitations:** `pg_stat_statements` is accessible, but its top-10 entries by `total_exec_time` are dominated by Supabase Studio/pgBouncer introspection queries (`pgbouncer.get_auth`, `pg_timezone_names`, schema introspection), so per-query ERP application latency estimates rely on `pg_stat_user_tables` + code path correlation rather than isolated app `pg_stat_statements` timings.

---

## 10. Recommended Implementation Order (P3-IDX-01 → P3-IDX-04)

1. **Step 1 (`P3-IDX-02` Non-Blocking Index Creation):** Create `M-1` through `M-7` using `CREATE INDEX CONCURRENTLY IF NOT EXISTS` over `DIRECT_MIGRATION_URL` (port `5432`, outside transaction blocks) and mirror in `prisma/schema.prisma`.
2. **Step 2 (`P3-IDX-03` Redundant Index Cleanup):** Drop `R-1`, `R-2`, `R-3` using `DROP INDEX CONCURRENTLY IF EXISTS` after verifying `idx_scan` remains `0` (for `R-3`) and matching `prisma/schema.prisma` (`Role`, `BiometricEventReceipt`).
3. **Step 3 (`P3-IDX-04` `::text` Query Cleanup):** Replace `col::text = ${param}` with `col = ${param}::uuid` (after UUID validation) on `uuid` tables (`"Institution"`, `"User"`, `"AuditLog"`), and remove redundant `::text` on confirmed `text` tables (`students`, `fee_invoices`, `approval_requests`).
4. **Step 4 (`P3-IDX-01` Post-Deploy Verification):** Re-check `EXPLAIN (ANALYZE, BUFFERS)` and `pg_stat_user_tables` after rollout to confirm `seq_scan` reduction.
