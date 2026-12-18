# SST ERP Database Migration Recovery — Implementation Blueprint

**Status:** Review/approval preparation only. This document makes no schema, migration, database, or production change.

**Inputs reviewed:** DATABASE_CANONICAL_RECONCILIATION_SPECIFICATION.md and DATABASE_ARCHITECTURE_DECISION_REGISTER.md.

## 1. Goals and non-negotiable design

- Keep application registries institutions/users/audit_logs and platform registries "Institution"/"User"/"AuditLog" independent.
- Match Prisma scalar types to the approved physical schema. Preserve application TEXT identifiers and platform UUID identifiers unless a separate conversion is approved with data analysis.
- Preserve all six required compatibility views and their security behavior until code dependencies and replacement parity are verified.
- Preserve RLS intent. Provision database roles and grants explicitly before applying policies that target them.
- Treat the exported schema as evidence for a reviewed baseline, not as SQL to execute.
- Keep existing migration folders and checksums immutable. A clean-install migration path must not accidentally execute the legacy 42-migration path first.
- Keep the partially migrated sst_erp_test unchanged. Use a separate, new disposable database for all future replay testing.
- Do not use migration resolution/adoption to conceal schema differences or an unresolved failed migration.

## 2. Key architecture choice before implementation

The repository currently has one active Prisma migration directory containing 42 legacy folders. A new timestamped migration added to that directory would sort after those names, so a fresh database would attempt the incomplete legacy history before reaching a new baseline. The baseline therefore cannot simply be appended to the current directory.

**Recommended interim architecture: two explicitly selected migration lineages.**

1. Preserve prisma/migrations as the legacy/existing-installation lineage; do not rename or rewrite its folders.
2. Create a separate canonical lineage at prisma/migrations-canonical for new installations. Add an explicit Prisma config selecting that directory; do not infer a target from an ambiguous URL.
3. Keep a separate deployment command/config for each lineage. Add a fail-closed target assertion for database name, host, port, environment mode, and lineage selection.
4. Every future schema feature must either have compatible changes in both lineages or be blocked until an owner-approved convergence/adoption plan is in place.
5. Do not direct a shared environment to the canonical lineage until the database owner has compared its physical schema and migration ledger and approved a specific adoption plan.

This avoids replaying legacy folders against an empty database while retaining the existing history. It has a maintenance cost: two lineages must not drift. The application/database owners must approve this approach or choose another explicit migration-history architecture before implementation.

## 3. Phased implementation plan

### Phase A — Schema alignment

**Purpose:** Make Prisma accurately describe the selected, supported objects without changing production behavior or physical schema.

**Files expected to change**

- Modify prisma/schema.prisma only after per-model owner approval.
- Add tests/database-schema-reconciliation.test.ts to assert model maps, scalar types, nullability, enum labels, and the six view mappings.
- Add tests/database-registry-boundaries.test.ts to assert that app IDs and platform IDs are never implicitly treated as the same identity.
- Regenerate Prisma Client as a generated local artifact; do not commit generated credentials or database content.

**Exact change scope**

- Preserve app institutions.id, users.id, events.id, teachers.id, students.id, courses.id, and enrollments.id as TEXT where the export defines TEXT.
- Preserve platform Institution.id and User.id as UUID.
- Align all app tenant/user/reference fields to actual TEXT or UUID types per the export, not by a blanket conversion. The detailed field-level list is in specification section 4.
- Align Institution.type/status, Course.degreeType/status, Subject.type/status, Student.status/gender, and other enum/text differences to individually approved database representations.
- Align nullability and defaults only after application write paths are checked; do not make nullable export fields required without a safe data and application plan.
- Account for export-only columns and missing Prisma fields, including password reset/OTP fields and admission/application snapshot fields.
- Resolve the five model objects absent from export and five exported tables without Prisma models through explicit owner disposition. Do not create or drop them automatically.
- Keep AuditLog and PlatformAuditLog models distinct, including their different IDs, columns, and relation targets.

**Dependencies:** Owner-approved model inventory; authoritative export; code-usage map; decision on legacy/view-backed models.

**Rollback/recovery:** Schema-only changes can be reverted in Git before deployment. No database change belongs in Phase A. If a schema alignment causes type/build failures, stop and revert only the approved Phase A commit after preserving all concurrent work.

**Local tests:** Prisma validate/generate; schema contract tests; representative CRUD tests with TEXT non-UUID IDs; app/platform ID separation; compatibility view reads; generated query type checks.

**Acceptance:** Every supported Prisma model maps to an exported table/view; all scalar differences are resolved or have an owner-approved exception; no code casts arbitrary TEXT identifiers to UUID; no registry joins rely on names.

**Risks/approvals:** Application owner approves model support and API compatibility. Database owner approves physical mappings. No production migration is authorized.

### Phase B — Canonical baseline design

**Purpose:** Prepare a reproducible empty-install baseline without rewriting the legacy history.

**Files expected to create or modify**

- Create prisma.canonical.config.ts, selecting only prisma/migrations-canonical and requiring an explicit canonical-test target.
- Create prisma/migrations-canonical/migration_lock.toml.
- Create prisma/migrations-canonical/<approved timestamp>_baseline/migration.sql only after Phase A contract approval.
- Create docs/DATABASE_ROLE_PROVISIONING_RUNBOOK.md describing roles, memberships, grants, default privileges, ownership, and rotation without secrets.
- Create docs/MIGRATION_LINEAGE_POLICY.md describing how legacy and canonical paths receive future changes.
- Modify package.json with explicit canonical status/validation commands only after wrapper implementation.
- Modify scripts/run-local-test-command.cjs or add a separate scripts/run-canonical-migration-test.cjs to fail closed on the new disposable DB identity. Never broaden the existing test wrapper silently.

**Exact baseline contents, when approved**

- Export-derived physical tables, indexes, keys, constraints, enum types, and the six approved compatibility views.
- Separate application and platform registry objects; preserve their types and relations independently.
- RLS enablement and policy SQL only after required roles exist and policy expressions are reviewed.
- No row data, credentials, production role passwords, or production migration-ledger edits.
- Do not create the operational tables with no Prisma model or the missing transport tables until their owners decide their disposition.
- Treat _prisma_migrations as Prisma-managed metadata; do not copy production/local migration rows from the dump into the baseline.

**Dependencies:** Approved Phase A schema contract; decision on two-lineage strategy; role/grant matrix; view projection/security review; data-retention/FK decisions.

**Rollback/recovery:** Baseline is only exercised against a newly created disposable database. On any failure, stop and retain logs. Do not mark migrations applied or alter an existing database. Rebuild a fresh disposable database only through an explicitly approved disposable-test procedure.

**Local tests:** Static SQL review; baseline object diff; fresh database replay; repeatability in two independent databases; FK and index inventory comparison; RLS checks using non-owner roles.

**Acceptance:** A new empty disposable database receives precisely the approved schema and policy surface; replay succeeds from start to finish; no production or existing local test DB is targeted.

**Risks/approvals:** Database owner approves baseline and role model. Security owner approves roles, grants, and RLS. Application owner approves compatibility views and table scope.

### Phase C — Fresh local database validation

**Purpose:** Prove the canonical lineage on a completely new disposable PostgreSQL instance/database.

**Files/environment expected**

- Create ignored local .env.canonical-test; never reuse .env, .env.local, or the existing .env.test.
- Add tracked .env.canonical-test.example with placeholders only.
- Add a guarded canonical test runner script and explicit package scripts, for example db:canonical:status:test and db:canonical:deploy:test.
- Keep the new canonical database name in a dedicated safety allowlist. The current wrapper hard-codes sst_erp_test; do not silently change that allowlist.

**Exact changes:** No application schema change in this phase. Test-only configuration targets loopback and a new database, e.g. sst_erp_canonical_test, on the verified local port. Verify current_database(), current_user, inet_server_addr(), and port before Prisma commands. Test role is not superuser unless a separately documented test bootstrap requires elevated DDL; never reuse the container admin as the app runtime role.

**Dependencies:** Reviewed baseline, local PostgreSQL availability, separate test role, explicit config selection.

**Rollback/recovery:** Keep the database disposable and separate. Stop on first error. Do not use the existing partially migrated sst_erp_test. No destructive recovery commands without explicit authorization even for test data.

**Local tests:** Guard rejects non-loopback host, wrong port, wrong DB, missing env file, Vercel/cloud markers, and wrong migration lineage. Status before deploy; verify empty migration ledger before baseline replay.

**Acceptance:** Two new isolated databases can be created and migrated repeatably; only canonical lineage is visible to the canonical Prisma config; exact database identity is logged without secrets.

**Risks/approvals:** Local database owner confirms disposable status. Application/security owner approves synthetic test role permissions.

### Phase D — Forward migration validation and legacy reconciliation

**Purpose:** Add future schema changes while retaining the existing 42 folders and their history.

**Files expected to create or modify**

- Create timestamped forward folders under prisma/migrations-canonical for the canonical lineage.
- For existing-installation path, create only separately reviewed additive migrations under prisma/migrations after owner approval; do not edit old migration.sql or rename folders.
- Add/maintain separate Prisma configs and wrappers for each lineage.
- Add scripts/compare-migration-ledgers.ts for read-only comparison of exported/local catalog contract and migration names/checksums; it must never call migrate resolve.
- Add tests/migration-lineage-consistency.test.ts to ensure approved schema changes are represented in both lineages or explicitly exempted.

**Exact change scope:** Build dependency order from the approved schema: role prerequisites, enums, registry/core domain objects, dependent application tables, constraints, indexes, views, and RLS policies. Correct known defects only by approved forward migrations where needed: PlatformUser reference, TEXT/UUID mismatches, Staff and period-config relations, and missing baseline dependencies. Do not assume the reviewed export alone proves any shared target's current state.

**Dependencies:** Fresh canonical baseline passes; shared database migration ledgers/schema snapshots are separately approved for inspection; owners choose per-environment adoption plan.

**Rollback/recovery:** Prefer additive migrations and explicit reversible operations. For type changes, require preflight counts, data/orphan reports, backup/restore proof, and rollback rehearsal. Never resolve a failed migration to bypass schema verification. Existing histories remain unchanged until an environment-specific adoption plan is approved.

**Local tests:** Replay all forward migrations from empty on canonical lineage; test upgrade path from representative legacy fixture schema on a separate disposable database; compare checksums; test failure/rollback; verify no dropped history.

**Acceptance:** Both lineages have documented intended targets and no accidental cross-execution; all 42 old migration files/checksums remain unchanged; no migration relies on order ambiguity or undocumented out-of-band tables.

**Risks/approvals:** Database owner approves migration-history strategy; application owner approves behavior; security owner approves RLS/role alterations. Any shared database mutation requires separate explicit authorization.

### Phase E — Authenticated ERP workflow tests

**Purpose:** Verify tenant isolation and real app behavior against the canonical schema using synthetic records.

**Files expected to create or modify**

- Add tests/integration/database-authenticated-workflows.test.ts.
- Add tests/fixtures/canonical-three-institutions.ts with synthetic IDs only.
- Add a test-only authentication/session helper that uses existing auth code and local secrets from .env.canonical-test.
- Modify specific service tests only when a real incompatibility is proven.
- Do not use production users, institution identifiers, access tokens, or session cookies.

**Exact change scope:** Synthetic application and platform identities remain separate. Create two or more application institutions and an independently scoped platform institution/admin; exercise cross-tenant denial, institution login, Super Admin listing, and read/write endpoints.

**Dependencies:** Phase C/D schema passes; dedicated test roles and safe sessions; fixture cleanup/transaction strategy.

**Rollback/recovery:** Use transaction-scoped fixtures or dedicated disposable database cleanup. Never seed or clean the existing sst_erp_test. If cleanup fails, discard only the explicitly disposable new test database under approved test operations.

**Local tests:** Authenticated Super Admin and Institution Admin dashboards; student, attendance, fees/payments, admissions, subscriptions, notifications; audit retention; shared identity behavior; wrong-tenant IDs; RLS direct query tests under non-owner database roles.

**Acceptance:** Authorized workflows pass; cross-tenant requests return denied/empty as designed; SQL/RLS and application checks agree; no fixture writes escape the dedicated test database.

**Risks/approvals:** Application owner approves test coverage and expected permissions. Security owner approves Super Admin and tenant role tests.

### Phase F — Performance verification

**Purpose:** Measure the verified schema and workflows before and after approved optimization.

**Files expected to create or modify**

- Add scripts/perf/collect-db-query-baseline.ts with test-only connection guards.
- Add tests/performance/dashboard-api-budgets.test.ts.
- Update performance documentation under docs/performance/ with run parameters and measured results.
- Modify application query/index files only after measurements identify a bottleneck and after the required migration is reviewed.

**Exact change scope:** Capture API timings, Prisma query durations, query counts, duplicate requests, route and dashboard loading, bundle sizes, and tenant-scoped query plans. Index additions must include measured plan and write-cost review.

**Dependencies:** Phases C–E pass; stable synthetic dataset; same local configuration and workload for before/after runs.

**Rollback/recovery:** Performance-only code changes remain independently reversible. Index changes require an isolated replay and query-plan comparison before shared-environment approval; do not remove existing indexes based solely on synthetic tests.

**Local tests:** Repeatable warm/cold runs, dashboards for both roles, tenant-specific filters, API timing distributions, browser Web Vitals/Lighthouse where available, and workflow regression suite.

**Acceptance:** Report actual sample size, p50/p95 timings, query counts/plans, bundle sizes, and confidence/variance. No improvement claim without before/after measurements.

**Risks/approvals:** Application owner approves behavior changes; database owner approves indexes and query plans; performance thresholds are agreed before gating CI.

## 4. Exact file plan summary

| Phase | Create | Modify after approval |
|---|---|---|
| A | tests/database-schema-reconciliation.test.ts; tests/database-registry-boundaries.test.ts | prisma/schema.prisma |
| B | prisma.canonical.config.ts; prisma/migrations-canonical/migration_lock.toml; timestamped canonical baseline folder; docs/DATABASE_ROLE_PROVISIONING_RUNBOOK.md; docs/MIGRATION_LINEAGE_POLICY.md | package.json; dedicated test wrapper only |
| C | .env.canonical-test.example; scripts/run-canonical-migration-test.cjs | package.json; Prisma canonical config if needed |
| D | timestamped canonical forward migrations; scripts/compare-migration-ledgers.ts; tests/migration-lineage-consistency.test.ts | only new additive legacy-lineage migrations; never rewrite old folders |
| E | tests/integration/database-authenticated-workflows.test.ts; synthetic fixture and local auth helper | only affected tests/services when measured failure is reproduced |
| F | scripts/perf/collect-db-query-baseline.ts; tests/performance/dashboard-api-budgets.test.ts; docs/performance report | measured query/index implementation files only |

Timestamps and exact migration folder names must be assigned only after the schema contract and owner decisions are approved. No SQL contents are proposed in this blueprint.

## 5. Required approval gates

1. Application owner: supported models, views, API compatibility, and synthetic workflow expectations.
2. Database owner: registry separation, per-field types, baseline architecture, and existing migration adoption.
3. Security owner: role provisioning, least-privilege grants, RLS expressions, and auth/test roles.
4. Service owners: export-only tables and missing transport models.
5. Test-environment owner: new disposable PostgreSQL database and safe cleanup process.
6. Separate execution approval: any migration, seed, production access, permission change, deployment, commit, or push.

## 6. Current phase status

This is an implementation blueprint only. No Prisma schema or migration was changed; no SQL, migration, or seed was run; no local or production database was accessed or modified. The existing partially migrated database remains outside the proposed test plan. Implementation is blocked on the owner decisions and approval gates above.
