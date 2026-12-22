# Phase 13 — Institution Admin Admission "Validation Incomplete" Root Cause & Repair Report

- **Phase:** 13 — fix Institution Admin "Validation Incomplete" admission error, audit the Institution Admin Portal, report, PR (no merge/deploy)
- **Date:** 2026-12-21
- **Worktree:** `C:\SST-ERP-Isolated\Institution-Admin-Audit` — branch `fix/institution-admin-admission-and-portal-audit`, HEAD `e978d0479df40cddc10e75178a94fae42b9ba234`
- **Status:** REPAIR DELIVERED AND VALIDATED IN ISOLATED PGlite. Follow-up migration added; historical migration NOT modified. No real-database migration executed; no commit/push/merge/deploy.
- **Decision:** use a **follow-up migration** instead of editing `20261217_admission_application_department` in place, because deployment history is inconclusive and the task forbids in-place historical edits without confident evidence.

---

## 1. Symptom and error chain

Institution Admin → Admissions → create an application with a department returns HTTP 503 / UI **“Validation Incomplete”**.

Observed chain:

1. `app/api/admin/admissions/route.ts` (POST) → `createAdmissionApplication`.
2. `lib/services/institution-admin.service.ts` → `AdmissionDepartmentMigrationPendingError` (HTTP 503, code `SCHEMA_MIGRATION_PENDING`), message:
   `Application department assignment requires pending database migration 20261217_admission_application_department to be deployed.`
3. `lib/services/department-compat.ts` probes `information_schema.columns` for `admission_applications.departmentId` (cached; resettable via `resetAdmissionDepartmentCapabilityForTests`).
4. `handleAdminApiError` renders the “Validation Incomplete” alert in `app/admin/admissions/page.tsx` (~line 2026).
5. `students` page is **not** affected: it uses `Student.currentDepartmentId`, a different relation.

Root cause is not the UI and not the service guard: the guard is correct. The database migration that is supposed to add the column is defective on a schema-accurate database and never completes.

---

## 2. Root cause

`prisma/migrations/20261217_admission_application_department/migration.sql` requires a unique **CONSTRAINT** on `Department(id, institutionId)` before adding a tenant-scoped **composite** foreign key:

- Lines 49–56: queries `pg_constraint` for `contype IN ('p','u')` with `conkey = [Department.id, Department.institutionId]`.
- If absent: `RAISE EXCEPTION '"Department"(id, institutionId) must have a matching unique key before adding the tenant-scoped foreign key'` (P0001).
- Lines 58–81: composite FK branch on `(departmentId, institutionId)` → `Department(id, institutionId)`.
- Lines 82–184: legacy branch for mismatched `institutionId` types (simple FK on `departmentId` + two tenant triggers).
- Lines 186–207: index `(departmentId, institutionId)`.

The check happens **before** the legacy type branch, so even a legacy `TEXT` vs `UUID` schema fails when the unique is only an index.

Prisma represents `@@unique([id, institutionId])` as a unique **INDEX**, not a `pg_constraint` constraint. Evidence:

- `prisma/schema.prisma` line ~627: `Department` has `@@unique([id, institutionId])`.
- `prisma/schema.prisma` lines ~917–952: `AdmissionApplication.departmentId String? @db.Uuid` (nullable), relation `department Department? @relation("AdmissionApplicationDepartment", fields: [departmentId], references: [id], onDelete: Restrict)` (simple FK on `id`), and `@@index([departmentId, institutionId])`.

Therefore, on a schema-accurate PostgreSQL database created from the Prisma schema, the original migration raises P0001 and rolls back as a whole (single DO block / migration transaction), leaving `admission_applications.departmentId` absent. The compat guard then returns 503.

Additional latent drift: the original composite-FK branch diverges from the Prisma schema’s simple FK on `departmentId → Department(id)`. The schema never expects the composite FK.

---

## 3. Deployment-history verification (inconclusive)

Checked:

- `prisma/migrations/migration_lock.toml` exists.
- No `_prisma_migrations` dump, deploy log, rollout record, runbook, or migration document in the repo (excluding `node_modules`/`.git`).
- Grep for `20261217_admission_application_department` returns only `lib/services/department-compat.ts:13` and the new regression-test references; no history artifact.
- Live/production/staging databases are not accessible from this environment; the DBA’s 7 evidence artifacts were not received.

Conclusion: **no repo evidence establishes whether `20261217` was ever successfully deployed.** The live institution DB lacking `departmentId` (compat 503) suggests it was not applied there, but other environments could differ. Per the task rule, the historical migration was therefore **not edited in place**.

---

## 4. Decision and deliverables

- **Follow-up migration:** `prisma/migrations/20261221_admission_application_department_fk_repair/migration.sql`
  - SHA-256: `1E9D0746C86C062FFDCB7BC50DE36B7FEE63A681C65469B4F1447ACF02020E7F`
- **Regression test:** `tests/admission-department-migration-enables-assignment.test.ts`
  - SHA-256: `DE1517CD1B692B9787BD9E7B8F6A37B78F2F7D19141DE7B16BBD5A63146EFFB2`
- **Backup of the original SQL (outside `prisma/migrations/`, non-executable `.txt`):** `PHASE_13_BACKUP_20261217_admission_application_department_migration.sql.txt`
  - SHA-256: `65703736E08CEB7AF5606AD6567F870FAAB11BA3839B807DDD0FB64AC1C7573D` (identical to the original; verified)
- The original migration is tracked and unmodified: `git diff` is empty; `git status` shows only the three new untracked items above.

Why a follow-up: it converges both possible states (original not applied vs original applied with the unique constraint), is idempotent, requires no unique constraint, and avoids rewriting history without evidence.

---

## 5. Corrected design

The follow-up is a single idempotent `DO` block that:

1. Adds `admission_applications.departmentId UUID` (nullable) if absent; rejects an existing column with an incompatible type or non-nullable nullability.
2. Detects whether the original composite FK `admission_applications_departmentId_institutionId_fkey` exists:
   - **If yes** (original applied on a database that had the unique CONSTRAINT): verify its definition (target, columns, `ON DELETE RESTRICT`, `ON UPDATE CASCADE`) and leave tenant enforcement intact. It does not add a redundant simple FK or triggers.
   - **If no** (original not applied, or only partially applied with the column): add the single-column FK `admission_applications_departmentId_fkey` on `departmentId → Department(id)` (`ON DELETE RESTRICT ON UPDATE CASCADE`) if absent; verify it if present.
3. Adds the two tenant-ownership triggers if absent:
   - `admission_applications_department_tenant_trigger` (BEFORE INSERT OR UPDATE OF `departmentId`, `institutionId`): rejects a department from another institution with SQLSTATE `23503`.
   - `department_admission_applications_tenant_trigger` (BEFORE UPDATE OF `institutionId` on `Department`): rejects reassigning a referenced department to another institution while applications from another institution reference it.
4. Adds/validates the index `admission_applications_departmentId_institutionId_idx` on `(departmentId, institutionId)`.
5. Never backfills, rewrites, or deletes data; never weakens RLS/tenant isolation; never drops objects; never edits the historical migration.

Behavior matrix:

| Starting state | Follow-up result |
|---|---|
| Original not applied (column absent) | Adds column, simple FK, both triggers, index; assignment works; cross-tenant blocked |
| Original partially applied (column only) | Adds simple FK, triggers, index; same as above |
| Original applied with unique CONSTRAINT (composite FK exists) | Verifies composite FK + index; no redundant objects; idempotent |
| Applied twice / rerun | No-op after first successful run; object counts unchanged |

Safety-rule mapping (from the approved plan): nullable column; explicit clear behavior; missing/mismatched tenant rejection via triggers and FK; no RLS bypass; INSERT/UPDATE trigger paths reviewed; idempotent create-if-missing + verify; no backfill/data rewrite; no RLS/tenant-isolation weakening; no destructive changes; composite-FK prerequisite removed from the repair path.

---

## 6. PGlite validation (new regression test)

Command (worktree `C:\SST-ERP-Isolated\Institution-Admin-Audit`):

```
$env:NODE_OPTIONS="--conditions=react-server"
.\node_modules\.bin\tsx --test tests/admission-department-migration-enables-assignment.test.ts
```

Result: **4/4 pass, exit 0** (~10.0s).

1. **Original blocked + atomic rollback** — full schema, drop `departmentId` to simulate “not deployed”, apply original → P0001 containing `must have a matching unique key`; assert column, both FKs, and triggers are all still absent (no partial objects).
2. **Follow-up on schema-accurate full schema** — pre-follow-up service call returns the exact 503 `SCHEMA_MIGRATION_PENDING`; apply follow-up; assert column, simple FK, no composite FK, ≥2 triggers, index; service creates an application with the correct department and loads the relation; cross-institution service create rejected (`does not belong to this institution`); raw cross-tenant insert rejected `23503`; nullable department insert succeeds (`departmentId IS NULL`); re-applying the follow-up leaves FK count 1 and triggers intact and still allows creation.
3. **Follow-up on the original composite-FK path** — minimal schema with both `institutionId` columns UUID and a real unique CONSTRAINT; original succeeds and adds the composite FK (no simple FK); follow-up verifies/preserves it, adds no redundant simple FK, and is idempotent when applied twice.
4. **Follow-up on legacy TEXT vs UUID with a unique INDEX only** — no unique CONSTRAINT; apply twice (idempotent); existing row stays NULL; same-tenant insert succeeds; cross-tenant insert, cross-tenant `departmentId` update, application institution reassignment, and referenced-department institution reassignment all rejected `23503`.

Notes: the test builds the schema-accurate DDL with `prisma migrate diff --from-empty --to-schema`, then simulates the production failure by dropping the column. The `[db] Idle pg pool error: Connection terminated unexpectedly` lines and the `client.query() while already executing a query` deprecation warning are harness teardown/parallelism noise, not assertion failures.

---

## 7. Regression suite results

All commands run in the Phase 13 worktree with `NODE_OPTIONS="--conditions=react-server"`.

| Suite | Exit | Result | Notes |
|---|---|---|---|
| `admission-department-migration-enables-assignment.test.ts` (new) | 0 | 4/4 pass | Follow-up + original reproduction + composite + legacy |
| `admission-institution-type.test.ts` | 0 | 2/2 pass | Pre-existing `documentsJson` raw-query log noise only |
| `admissions-divisions-regression.test.ts` | 0 | 1/1 pass | — |
| `admission-bulk-approval-export.test.ts` | 0 | 1/1 pass | Pre-existing `reviewedByUserId`/`documentsJson` log noise only |
| `phase6b-admin-global-fixes.test.ts` | 0 | 10/10 pass | — |
| `admission-creation-duplicates.test.ts` | 1 | 0/1 pass | **Pre-existing, unrelated** — test applies the full schema directly (not `prisma/migrations`) and expects a duplicate rejection the schema does not enforce; worktree has no tracked modifications and the new files are not read by this test |
| `phase2-admissions-students-lifecycle.test.ts` | 1 | 5/6 pass | **Pre-existing, unrelated** — static assertion on an exact formatting string in `app/api/shared/files/route.ts`; file untouched |

Other checks:

- `npx prisma validate` → valid.
- `npx prisma generate` → Prisma Client v7.10.1 generated successfully.
- `npx tsc --noEmit` → exit 0, no errors.
- `npx eslint tests/admission-department-migration-enables-assignment.test.ts` → file is lint-ignored by project config: 0 errors, 1 warning (“File ignored because of a matching ignore pattern”).
- `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` → **blocked**: `DIRECT_MIGRATION_URL is required for Prisma database and migration commands.` (offline drift check not run).
- `.env.test` is missing, so the full isolated suite was not run; only the targeted suites above were executed.
- No tracked files were modified in this worktree (`git diff` empty); only the three new untracked deliverables exist.

---

## 8. DBA deployment runbook (no real-DB migration was executed here)

Preflight:

1. Take a backup/snapshot of the target database.
2. Check whether `20261217_admission_application_department` is recorded:
   `SELECT id, migration_name, started_at, finished_at FROM _prisma_migrations WHERE migration_name = '20261217_admission_application_department';`
3. Inspect current objects: column existence, FK names/definitions, triggers, index.

Case A — `20261217` is recorded as applied:

- Run `prisma migrate deploy` (applies `20261221_...`). The follow-up verifies the existing composite FK and/or adds the missing simple FK/triggers/index, then no-ops on re-run.
- Run post-deploy verification and a smoke test (create an admission with a department; attempt a cross-tenant insert and expect `23503`).

Case B — `20261217` is **not** recorded (the likely case, given the live 503):

- **Do not run `prisma migrate deploy` directly**: Prisma applies migrations in order and would retry the defective `20261217` first, fail, and stop before the follow-up.
- Apply the follow-up SQL manually in a transaction (it is idempotent and safe on both “column absent” and “column only” states). Verify the objects.
- Then reconcile history deliberately with DBA/lead sign-off. Because Prisma still expects `20261217` before `20261221`, a bookkeeping step such as `prisma migrate resolve --applied 20261217` may be needed after the follow-up is verified — **this records that a migration ran when it did not itself run**, so it must be an explicit, documented DBA/lead decision, not a silent workaround. Do not edit `20261217` without a separate evidence-based decision.
- Then run `prisma migrate deploy` (the follow-up will verify/no-op) and the same post-deploy verification/smoke test.

Post-deploy verification queries:

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'admission_applications' AND column_name = 'departmentId';

SELECT conname, contype, conrelid::regclass, confrelid::regclass, conkey, confkey, confdeltype, confupdtype
FROM pg_constraint
WHERE conrelid = 'public.admission_applications'::regclass
  AND conname IN ('admission_applications_departmentId_fkey',
                  'admission_applications_departmentId_institutionId_fkey');

SELECT tgname, tgrelid::regclass
FROM pg_trigger
WHERE NOT tgisinternal
  AND tgrelid IN ('public.admission_applications'::regclass, 'public."Department"'::regclass)
  AND tgname IN ('admission_applications_department_tenant_trigger',
                 'department_admission_applications_tenant_trigger');

SELECT indexname, indexdef FROM pg_indexes
WHERE tablename = 'admission_applications'
  AND indexname = 'admission_applications_departmentId_institutionId_idx';
```

Rollback: the follow-up is additive. Prefer a forward fix. If rollback is unavoidable, drop in reverse order (index → triggers → FK → column) only with a backup and explicit approval; dropping the column removes department assignments (none were backfilled, so only rows already assigned are affected). Do not drop the historical migration or rewrite its checksum.

---

## 9. Limitations

- PGlite (in-process PostgreSQL) only; no live/staging/prod database was connected or changed.
- The Prisma migrate/DB drift check could not run offline (`DIRECT_MIGRATION_URL` required).
- `.env.test` is missing; the full isolated suite was not run.
- Two unrelated/pre-existing suite failures remain (`admission-creation-duplicates`, `phase2-admissions-students-lifecycle`); they are not caused by this change.
- The composite-FK path was exercised with a synthetic minimal schema, not production DDL.
- The claim that Prisma emits a unique INDEX rather than a CONSTRAINT is validated on the tested PostgreSQL/PGlite version; a production catalog check is included in the runbook.

---

## 10. Confirmation

- Original migration `20261217_admission_application_department/migration.sql` is untouched (SHA-256 matches the backup; `git diff` empty).
- The follow-up migration and regression test are new untracked files, not staged, committed, pushed, or merged.
- No SQL/migration was executed against a real database in this phase; no `db push`, no destructive SQL, no dependency install/build, no secrets in this report.
- No merge, deploy, or PR merge was performed.