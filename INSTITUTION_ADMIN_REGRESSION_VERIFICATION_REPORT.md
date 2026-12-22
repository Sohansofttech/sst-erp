# Institution Admin — Regression & Verification Report

- **Phase:** 13 — Institution Admin admission fix + portal audit fixes
- **Date:** 2026-12-21
- **Worktree:** `C:\SST-ERP-Isolated\Institution-Admin-Audit` — branch `fix/institution-admin-admission-and-portal-audit`
- **Base:** `e978d0479df40cddc10e75178a94fae42b9ba234` (origin/main, includes PR #168)
- **Scope:** admission department migration follow-up; student/admission/dashboard persistence; bulk-approve route; departments/examinations/results edits; auth-cookie propagation; notification dropdown navigation; admission create payload.
- **Environment:** isolated worktree with `node_modules` installed; PGlite-based tests use an in-process PostgreSQL socket (port 55485). `.env.test` is missing (only `.env.test.example`), so tests requiring `DATABASE_URL`/the full isolated suite cannot run locally. No production/staging DB was connected.

---

## 1. Commands and results

All commands run in the worktree. Exit codes are the actual process exit codes.

### 1.1 Admission migration follow-up (new test)

```
$env:NODE_OPTIONS="--conditions=react-server"
.\node_modules\.bin\tsx --test tests/admission-department-migration-enables-assignment.test.ts
```

**Exit 0 — 4/4 pass.**

1. Original `20261217` migration is blocked on a schema-accurate database with P0001 (`must have a matching unique key`) and rolls back atomically (column/FKs/triggers absent afterward).
2. Follow-up on the full schema: pre-follow-up 503 `SCHEMA_MIGRATION_PENDING`; after apply, column + simple FK + ≥2 triggers + index exist; composite FK absent; valid assignment works; cross-institution service call and raw insert rejected `23503`; nullable department works; re-applying the follow-up is idempotent and still permits creation.
3. Follow-up on the original composite-FK path (minimal schema with a real unique `CONSTRAINT`): original succeeds and adds the composite FK; follow-up preserves it, adds no redundant simple FK, and is idempotent when applied twice.
4. Follow-up on legacy `TEXT` vs `UUID` with a unique **INDEX** only: idempotent; same-tenant insert succeeds; cross-tenant insert/update, application institution reassignment, and referenced-department institution reassignment are rejected `23503`.

Test log note: `42703 ... column "guardianOccupation" ... does not exist` in the new create test is expected — that raw column is absent from the PGlite schema and the service skips it in a try/catch; the eight Prisma columns are asserted as persisted.

### 1.2 Admission create contact/guardian persistence (new test)

```
.\node_modules\.bin\tsx --test tests/admission-create-contact-guardian-regression.test.ts
```

**Exit 0 — 1/1 pass.** Asserts the create path persists address/city/state/postalCode and guardian name/relationship/phone/email; occupation uses a raw column that the test schema lacks (logged and skipped by the service's try/catch).

### 1.3 Portal regression suites

| Suite | Command | Exit | Result |
|---|---|---|---|
| `dashboard-performance.test.ts` | `tsx --test` | 0 | 4/4 pass |
| `admission-bulk-approval-export.test.ts` | `tsx --test` | 0 | 1/1 pass |
| `admission-institution-type.test.ts` | `tsx --test` | 0 | 2/2 pass |
| `admission-department-migration-enables-assignment.test.ts` | `tsx --test` | 0 | 4/4 pass |
| `admission-create-contact-guardian-regression.test.ts` | `tsx --test` | 0 | 1/1 pass |
| `phase6b-admin-global-fixes.test.ts` | `tsx --test` | 0 | 10/10 pass |
| `test-timetable-and-student-creation.ts` | `tsx --test` | 1 | 24/28 pass; 4 failures are pre-existing timetable CSS assertions (`writing-mode:vertical-rl`/inline style) unrelated to these changes |
| `phase-2-academic-integration.test.ts` | `tsx --test` | 1 | Blocked: `DATABASE_URL is required to initialize Prisma` (`.env.test` missing); no code executed |
| `admission-creation-duplicates.test.ts` | `tsx --test` | 1 | Pre-existing/unrelated: applies the full schema directly and expects a duplicate rejection the schema does not enforce; no tracked modifications or new files used by this test |
| `phase2-admissions-students-lifecycle.test.ts` | `tsx --test` | 1 | Pre-existing/unrelated: static assertion on exact formatting in `app/api/shared/files/route.ts`; file untouched |

Pre-existing non-fatal log noise (not failures): `[db] Idle pg pool error: Connection terminated unexpectedly` during PGlite teardown, and `client.query() while already executing a query` deprecation warnings from the test harness.

### 1.4 Static checks

| Check | Result |
|---|---|
| `npx prisma validate` | valid (`The schema at prisma\schema.prisma is valid`) |
| `npx prisma generate` | Prisma Client v7.10.1 generated successfully |
| `npx tsc --noEmit` | exit 0, no errors |
| `npx eslint` on changed files | 0 errors; pre-existing warnings only (e.g., `any`, react-hooks/set-state-in-effect) |
| `npx prisma migrate diff --from-migrations ... --to-schema ...` | Blocked: `DIRECT_MIGRATION_URL is required for Prisma database and migration commands` (offline drift check not run) |

---

## 2. Change inventory (reviewed)

- `prisma/migrations/20261221_admission_application_department_fk_repair/migration.sql` — idempotent follow-up (new).
- `PHASE_13_BACKUP_20261217_admission_application_department_migration.sql.txt` — backup of the untouched original (SHA-256 matches).
- `tests/admission-department-migration-enables-assignment.test.ts` — 4-case regression.
- `tests/admission-create-contact-guardian-regression.test.ts` — create persistence regression.
- `app/admin/admissions/page.tsx` — credential helper, create payload (address/guardian/occupation), bulk-approve/status/delete/follow-up calls.
- `app/admin/students/page.tsx` — credential helper; PUT payload includes address/assignment/batch/roll/admission fields.
- `lib/services/institution-admin.service.ts` — `createStudent` full persistence, `updateStudent` full persistence, `restoreStudent` login reactivation, dashboard department enrollment + consistent admissions counts, `updateDepartment`, `updateExamination`, plus targeted hunks in create/update admission paths.
- `app/api/admin/admissions/bulk-approve/route.ts` — new delegating route.
- `app/api/admin/academics/departments/route.ts` — delegates to `updateDepartment`.
- `app/api/admin/examinations/route.ts` — delegates to `updateExamination`.
- `app/api/admin/results/route.ts` — honest delete (404/409) and 400 for unsupported actions.
- `app/admin/academics/departments/page.tsx` — credential helper; edit payload.
- `app/admin/academics/subjects/page.tsx`, `app/admin/examinations/page.tsx`, `app/admin/results/page.tsx`, `app/admin/fees/page.tsx`, `app/admin/expenses/page.tsx` — credential helper.
- `components/admin/AdminDashboard.tsx` — consistent admissions headline/subtitle.
- `components/shared/NotificationDropdown.tsx` — await mark-read before navigation; rollback on failure.
- `INSTITUTION_ADMIN_ADMISSION_ROOT_CAUSE_REPORT.md`, `INSTITUTION_ADMIN_COMPLETE_PORTAL_AUDIT_REPORT.md`, this report.

No schema/migration changes were made for the portal fixes (no DB columns added). No `prisma db push`, no destructive SQL, no dependency installs/builds, no secrets.

---

## 3. Review notes / residual risks

- The admissions create path persists schema-backed guardian/address fields. Previous-education fields have no schema columns and are intentionally not persisted; guardian occupation uses a raw column that must exist in production (same mechanism as the update path). The PGlite test logs/skipping the missing raw column is expected.
- `updateStudent` treats omitted assignment fields as “unchanged”; clearing an assignment requires an explicit null/empty value handled by the page/service. The current page sends `undefined` for empty selections, so clearing is not represented — document or add explicit clear semantics if required.
- `updateExamination` persists schema-supported fields; form fields without columns (`code`, `course/class/section`, `description`) are not persisted.
- Departments `facultyCount` is not a writable column; the update persists supported fields only.
- Staff/guardian deactivate/toggle, settings mock guard, class-section persistence, results post-publication correction, and transport fire-and-forget remain open (see the complete portal audit report).
- The migration follow-up was validated on PGlite/PostgreSQL; production catalog checks (unique constraint vs index, triggers, FK definitions) are in the root-cause report’s DBA runbook.
- Drift check against migrations was blocked by the missing `DIRECT_MIGRATION_URL`; PGlite tests prove the SQL applies to schema-accurate DDL, but an online `prisma migrate diff` remains recommended before deployment.

---

## 4. Confirmation

- No commit, push, merge, deploy, migration, `db push`, or production connection was performed during this verification.
- The original `20261217` migration remains untouched; the backup hash matches it.
- All edits are confined to the audited worktree and the listed files/tests.
- After the PR is opened, the PR URL will be recorded here (or in the final handoff).