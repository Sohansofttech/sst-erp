# SST-ERP — Phase 3 Stage C Implementation Readiness Review

**Worktree:** `C:\Users\dega parthiv\Downloads\sst-erp-phase3-stage-c`  
**Branch:** `audit/phase3-stage-c-index-optimization` (based on `origin/main` @ `9d34f83`)  
**Source Audit:** [PHASE3_STAGE_C_INDEX_OPTIMIZATION_AUDIT.md](./PHASE3_STAGE_C_INDEX_OPTIMIZATION_AUDIT.md)  
**Mode:** Read-only validation — no source code, schema, migrations, or database records modified.

---

## 1. Stage B Dependency & Branch Coordination

- **Stage B Status:** `origin/perf/phase3-stage-b-pagination-query-performance` (`29f48c7`) is **NOT** yet merged into `origin/main` (`9d34f83`).
- **Impact & Integration Order:**
  1. Stage C must **not** duplicate Stage B's pagination logic (`lib/pagination.ts`, `getStudents`, `getAuditLogs`, `getCampusInOutLogs`, `getInstitutionTickets`).
  2. Stage C's `M-4` (`students ("institutionId", "createdAt" DESC, id DESC)`) and `M-7` (`audit_logs ("institutionId", "createdAt" DESC)`) indexes directly back Stage B's new `ORDER BY ... DESC LIMIT ... OFFSET ...` queries.
  3. **Order:** Merge Stage B PR → branch Stage C off updated `main` (or keep Stage C DDL/schema changes cleanly independent of Stage B's route files).

---

## 2. P3-IDX-01: Live 292-Index Inventory Classification

Verified via `BEGIN TRANSACTION READ ONLY` on live PostgreSQL (stats accumulating since `2026-11-03T02:02:40Z` — ~30 days):

| Category | Count | Notes |
| --- | --- | --- |
| Total `public` indexes | **292** | `pg_indexes` |
| Primary key indexes (`indisprimary`) | **100** | 1 per base table |
| Unique non-PK indexes (`indisunique`) | **67** | Enforcing business & composite `[id, institutionId]` uniqueness |
| Composite indexes (`indnkeyatts > 1`) | **129** | Multi-column B-tree indexes |
| FK-covering indexes | **121** | Leading/covering foreign-key columns |
| Zero-scan non-PK indexes (`idx_scan = 0`) | **35** | Includes `Role_institutionId_idx`, `AuditLog_requestId_idx`, unused unique tokens |
| Exact duplicate `indkey` pairs | **2** (+1 partial) | `biometric_event_receipts_event_idx` & `User_otpMobile_idx` (plus non-redundant partial `academic_terms`) |

---

## 3. P3-IDX-02: Missing Index Validation (7 Validated, 0 Rejected)

All **7** proposed missing indexes are **VALIDATED** against live `pg_indexes` and `pg_stat_user_tables`:

| ID | Target Table & Columns | Live Gap Verified | Query / Constraint Impact | Approval |
| --- | --- | --- | --- | --- |
| **M-1** | `fee_payments ("gatewayOrderId")` | Absent (`fee_payments` has only `pkey`, `transactionRef_key`, `institutionId_studentId_idx`) | Razorpay settlement/webhook lookups | **DDL Approval Required** |
| **M-2** | `fee_payments ("institutionId", status)` | Absent | Tenant-scoped fee status filtering | **DDL Approval Required** |
| **M-3** | `fee_payments ("invoiceId")` | Absent | Invoice payment lookups & FK joins | **DDL Approval Required** |
| **M-4** | `students ("institutionId", "createdAt" DESC, id DESC)` | Absent (`8,619` `seq_scan`s / `1.24M` `seq_tup_read`) | Stage B `GET /api/admin/students` pagination | **DDL Approval Required** |
| **M-5** | `guardian_links ("institutionId", "guardianAccountId")` | Absent (`2,806` `seq_scan`s / `138K` `seq_tup_read`; no `institutionId` index) | `app/api/auth/login/route.ts:481` guardian auth | **DDL Approval Required** |
| **M-6** | `teacher_portal_sessions (institution_id, user_id)` | Absent (only `pkey` and `token_hash_key` exist) | `lib/auth/teacher-session.ts` session queries | **DDL Approval Required** |
| **M-7** | `audit_logs ("institutionId", "createdAt" DESC)` | Absent (`audit_logs` has `createdAt_idx` and `(institutionId, entityType, entityId)` only; **`7,176,281` `seq_tup_read`**) | `getAuditLogs` & Stage B `GET /api/admin/audit-logs` | **DDL Approval Required** |

---

## 4. P3-IDX-03: Redundant Index Validation (3 Validated, 0 Rejected)

Live `pg_constraint` (`conindid`) and `pg_stat_user_indexes` confirm **none** of the 3 candidates back any `UNIQUE`, `PRIMARY KEY`, or `FOREIGN KEY` constraint (`backing_constraints: null`, `indisunique: false`):

| Index | Table | `idx_scan` (30d) | Equivalent Surviving Index | Verdict |
| --- | --- | --- | --- | --- |
| `Role_institutionId_idx` | `"Role"` | `0` | `"Role_institutionId_code_key"` (`("institutionId", code)`) | **Safe to drop (`DROP INDEX CONCURRENTLY`)** |
| `User_otpMobile_idx` | `users` | `11` | `"User_otpMobile_key"` (`UNIQUE ("otpMobile")`) | **Safe to drop (`DROP INDEX CONCURRENTLY`)** |
| `biometric_event_receipts_event_idx` | `biometric_event_receipts` | `2` | `biometric_event_receipts_event_id_unique` (`UNIQUE ("institutionId", "eventId")`) | **Safe to drop (`DROP INDEX CONCURRENTLY`)** |

*(Rejected candidate not recommended for drop: `academic_terms_academicYearId_idx` — kept because `academic_terms_one_current_per_year_idx` is a partial index `WHERE ("isCurrent" = true)`.)*

---

## 5. P3-IDX-04: Classification of All `::text` Conversions (`87` occurrences across `16` files)

### Category 1 — Safe Redundant Cast Removal (`text` column compared to `text` param)
- `lib/billing/student-capacity.ts:18` (`institutions.id`)
- `lib/services/student-pdf-import.service.ts:182` (`institutions.id`)
- `lib/services/institution-admin.service.ts:8201` (`audit_logs."institutionId"`)
- `lib/db/concurrency.ts:15,33` *(on Phase 1 branch: `fee_invoices`, `admission_applications`)*
- `app/api/auth/login/route.ts:481,524` *(on Phase 1 branch: `guardian_links`, `teachers`)*

### Category 2 — UUID Comparison Requiring Typed Parameters (`WHERE col = ${validatedUuid}::uuid`)
- `app/api/auth/setup-password/route.ts:122,330,331,336,337,353` (`"Institution"`, `"User"` — validate UUID with `isValidUuid` before `::uuid` cast to avoid `22P02`)
- `lib/services/institution-admin.service.ts:8214` (`"AuditLog"."institutionId"` — `uuid` column)
- `lib/services/institution-provisioning.service.ts:411` (`"Institution".id` — `uuid` column)
- `lib/services/institution-sync.service.ts:31` (`"Institution".id` — `uuid` column)

### Category 3 — Cast Required for Compatibility (KEEP as-is)
- `SELECT ...::text` projections & `UNION ALL` column-type alignment: `app/api/admin/academics/academic-years/route.ts:304`, `lib/auth/otp-accounts.ts:57,62,63,65,69`, `lib/services/institution-admin.service.ts:2820-2822,8191,8196-8198,8204,8209-8211`, `lib/subscriptions/portal-data.ts:312,322,421`
- `to_regclass(...)::text`: `academic-years/route.ts:190,352`, `institution-admin.service.ts:2816,2960`
- `jsonb_build_object(..., ${val}::text)`: `lib/services/payment-gateway.service.ts:681-684,761-764`
- Cross-table `uuid` ↔ `text` joins (`"Institution"`/`"User"`/`"Course"` vs `users`/`students`/`institutions`): `lib/auth/otp-accounts.ts:72-73`, `lib/services/institution-admin.service.ts:1261-1262`, `lib/services/institution-lifecycle.ts:78-79`, `lib/subscriptions/portal-data.ts:314,572`

### Category 4 — Requires Additional Investigation (Table Type Check Before Changing)
- `app/api/admin/settings/route.ts:126,293` (confirm target table `institutions` vs `"Institution"` before removing `::text` vs switching to `::uuid`)
- `lib/security/tenant-context.ts:94-95,116-117` & `lib/services/teacher.service.ts:354-355,1357-1358,5479` (confirm live column types of `Department`/`Section` `uuid` vs `text`)

---

## 6. Separation of DDL vs. Application Changes, Order & Rollback

### Phase 1: Database DDL (Requires Explicit Production DDL Approval + `DIRECT_MIGRATION_URL` Port 5432)
1. Execute `CREATE INDEX CONCURRENTLY IF NOT EXISTS` for `M-1` through `M-7` **outside** any `BEGIN...COMMIT` transaction block.
2. Execute `DROP INDEX CONCURRENTLY IF EXISTS` for `R-1` (`biometric_event_receipts_event_idx`), `R-2` (`User_otpMobile_idx`), and `R-3` (`Role_institutionId_idx`).
3. **Rollback:** `DROP INDEX CONCURRENTLY IF EXISTS <new_idx>` / `CREATE [UNIQUE] INDEX CONCURRENTLY <dropped_idx>`.

### Phase 2: Prisma Schema & Application Code PR (Separate Reviewable PR After Stage B + DDL)
1. Mirror `M-1`–`M-7` and remove `Role_institutionId_idx` / `biometric_event_receipts_event_idx` in `prisma/schema.prisma`.
2. Update Category 1 & Category 2 `::text` queries in application code (always guard `::uuid` with `isValidUuid(...)` first so invalid IDs fail safely without `22P02` errors).
3. **Rollback:** Standard `git revert`.

### Explicit Approval Gates
- **Gate 1 (Database DDL):** Requires `DIRECT_MIGRATION_URL` (port `5432`), verified backup/PITR, and explicit approval to run non-blocking `CONCURRENTLY` index DDL.
- **Gate 2 (App Code / Schema PR):** Requires Stage B PR merge and `npx prisma validate`, `tsc --noEmit`, `eslint`, unit/regression tests, and `npm run build` verification on the Stage C branch.
