# SST ERP Production Database Migration Proposal

**Status:** Planning proposal only. It does not approve implementation, production access, migration execution, or deployment.

**Repository revision scope:** This proposal incorporates the earlier Phase A/Phase A1 planning documents. GitHub `main` was subsequently fast-forwarded to `f60f079`, including Prisma/schema-related changes from `0414642`. Refresh the Phase A1 field diff and reconcile any new migration artifacts against the present checkout before proposing a production artifact. The synchronization did not execute a migration or verify production state.

**Purpose:** Establish a safe process for aligning Prisma and recovering repeatable migration paths while preserving the existing production schema and records.

## 1. Confirmed evidence versus pending decisions

### Confirmed by the previously reviewed schema-only export and repository inspection

- The export is a structural snapshot; it is not executable migration input and does not prove the current live schema, data, grants, role membership, or migration ledger.
- Export inventory: 187 tables, 6 compatibility views, 61 PostgreSQL enums, 372 foreign keys, 474 indexes, 149 RLS-enabled tables, and 295 policies.
- Prisma inventory: 186 models and 62 enums. Five Prisma-mapped tables were absent from the export; five export tables had no Prisma model. Eighty-four model-mapped tables had no `CREATE TABLE` in the tracked 42 migration folders.
- Application registry `institutions` / `users` uses TEXT IDs. Platform registry `"Institution"` / `"User"` uses UUID IDs. They are separate identity domains. **Preserving them separately is approved.** No implicit mapping is valid.
- The six compatibility views are `academic_years`, `admission_applications`, `courses`, `students`, `subjects`, and `timetable_slots`; preserve them unless a later approved parity and dependency review establishes otherwise.
- Phase A1 identifies 336 type-difference entries and 40 nullability-difference entries from the export comparison, including TEXT/UUID, timestamp, enum/text, varchar/text, and possible equivalent numeric spellings. The inventory is review evidence, not blanket authorization to edit.
- Known migration-lineage defects include a platform-only `0_init`, later migrations that assume application tables already exist, legacy ordering/dependency issues, a `"PlatformUser"` reference, and UUID references where exported application keys are TEXT.
- Existing 42 migration folders and their checksums must remain unchanged unless a separate owner decision explicitly authorizes a specific change.
- The prior local test database was partially migrated. It is not a candidate for reset or baseline replay. Use a new, separately verified disposable database for validation.

### Pending or unverified

- Current production catalog and `_prisma_migrations` contents.
- Whether the reviewed export still matches production.
- Current production data counts, nulls, duplicates, orphan references, constraint validation state, and active application usage.
- Production backup completeness, point-in-time recovery coverage, restore success, recovery time, and owner.
- Authoritative field-by-field Prisma contract; enum/text choices; nullability/default semantics; timestamp interpretation; varchar bounds.
- Ownership and lifecycle of five export-only operational tables and five absent transport tables.
- Compatibility view definitions, security options, and dependencies as currently deployed.
- RLS role memberships, grants, default privileges, connection identities, and least-privilege test roles.
- Approved migration-lineage/adoption model and production release process.

No production change should proceed while any relevant item remains unresolved.

## 2. Recommended migration strategy and phases

Keep two goals separate: accurately describing the approved current schema in Prisma, and evolving the physical production schema. Prisma alignment does not itself require DDL; physical changes require a separately approved migration.

### Phase 0 — Contract and environment evidence

1. The database owner supplies an authorized current schema-only snapshot and migration ledger; compare both to the reviewed export and 42 tracked migration folders.
2. Confirm exact production target identity and deployment path without exposing credentials.
3. Approve per-model contracts for tables/views, every mapped field, defaults, nullability, native types, PK/FK actions, indexes, enums, RLS and grants.
4. Complete application usage analysis for changed generated Prisma types and identify owning services for operational tables.
5. Stop if production differs materially from the reviewed export; revise the contract before preparing DDL.

### Phase A — Prisma-only alignment

1. After owners approve the field contract, update only the approved mappings in `prisma/schema.prisma`.
2. Preserve application TEXT and platform UUID identity domains; do not infer a join or convert identifiers globally.
3. Preserve six compatibility views and separate application/platform audit models.
4. Add schema-contract and registry-boundary tests. Search and update affected API validators, DTOs, forms, queries, relations, timestamps, and enum handling.
5. Validate and generate Prisma Client using an isolated test configuration. Do not use a production datasource for generation or validation.

### Phase B — Canonical baseline architecture

1. Do not append a baseline after the current legacy migrations: a fresh database would run the incomplete legacy chain first.
2. The earlier blueprint recommends a separately selected canonical migration lineage for fresh installs, while preserving `prisma/migrations` as legacy/existing-install lineage. This remains pending database/application/release-owner approval.
3. Create a baseline only from the approved contract. Keep schema DDL distinct from role/grant bootstrap and secrets.
4. Define an explicit adoption path for existing installations; do not copy production `_prisma_migrations` records, mark migrations applied, or silently rewrite checksums.

### Phase C — Fresh disposable database validation

1. Use a newly created, isolated PostgreSQL database that is not either existing local test database and cannot fall back to production `.env` files.
2. Assert host, port, database, current role, and selected migration lineage before every database command.
3. Apply the proposed canonical baseline from empty, stopping on the first failure.
4. Compare catalog objects to the approved contract; test Prisma, application workflows, RLS, and tenant isolation.

### Phase D — Existing-install forward migration validation

1. Prepare timestamped, dependency-ordered forward migrations only for individually approved physical changes.
2. Preserve all existing migration directories and checksums. Do not rename or edit old folders to correct history.
3. Rehearse the upgrade path against a separate production-like disposable database with representative schema and synthetic data.
4. Compare migration history and catalog before proposing a target-specific adoption procedure.

### Phase E — Production readiness and controlled execution

1. Complete backup/restore evidence, approvals, change window, rollback/recovery rehearsal, deployment sequencing, monitoring, and stop conditions.
2. Have an authorized database operator execute the specifically approved migration plan. This proposal itself does not authorize that execution.
3. Verify catalog, data invariants, app behavior, RLS/tenant boundaries, and monitoring before reopening normal change activity.

## 3. Production backup and restore requirements

Before any production schema mutation, the database owner must provide evidence of a **complete, restorable recovery point**. A schema-only export is not a data backup.

Required evidence:

- **Full logical or provider-native backup** covering all required databases/schemas, table data, sequences/identity state, large objects if used, views/materialized views, functions, triggers, extensions, enum types, constraints, indexes, ownership/security metadata as applicable, and all records required for recovery.
- **Recovery-point coverage:** document backup timestamp, retention window, point-in-time recovery/WAL coverage if enabled, expected RPO/RTO, storage location/replication, encryption, access control, and responsible restore operator. Do not place secrets in this document or repository.
- **Consistency:** record the production database identity, snapshot time, backup tool/provider and version, completion status, size/checksum or provider verification, and whether the backup is transactionally consistent.
- **Restore drill:** restore the backup to a separate isolated environment with production network access disabled. Validate database startup, object counts, row counts for critical tables, key constraints, representative audit/financial/academic records, application connectivity, and recovery of required roles/grants through an approved secure process.
- **Integrity evidence:** compare pre-backup and restored counts/checksums for agreed critical data sets (both registries separately; users; students; academic history; attendance; fee/payment/receipt/invoice/subscription records; audit/compliance history). Explain tables where exact row equality is not an appropriate check.
- **Usability evidence:** perform a smoke test of authentication and read-only Super Admin and Institution Admin workflows against the restored copy, with secrets and production email/payment integrations disabled.
- **Retention and access:** ensure backup retention satisfies legal, financial, audit, and security obligations; restrict and audit restore access; define secure cleanup of the restored test copy.
- **Approval:** database owner signs the backup/restore report and confirms restore success, recovery point, and recovery operator before production execution.

**Stop condition:** if a complete backup is unavailable, incomplete, stale beyond the approved recovery point, or cannot be restored and verified, do not execute production DDL.

## 4. Production preflight checklist

### Scope and target

- [ ] Named database owner, application owner, security owner, release owner, execution operator, and recovery operator.
- [ ] Exact database/cluster, environment, schema, region, and deployment connection path recorded without credentials.
- [ ] Target is confirmed production by the authorized owner; command/config selects the approved migration lineage explicitly.
- [ ] Current schema-only catalog and `_prisma_migrations` ledger captured read-only and compared with reviewed baseline/export.
- [ ] No ambiguous `DATABASE_URL`/`DIRECT_URL`/shadow URL or environment fallback can target the wrong database.

### Contract and dependencies

- [ ] Every changed Prisma model/field has approved old/new declaration, physical type, nullability, default, key and relation contract.
- [ ] Application and platform registries and audit models are listed separately; no inferred identity mappings.
- [ ] All six view definitions/dependencies and write/read expectations are verified.
- [ ] All affected FK dependencies, delete actions, unique constraints, indexes, triggers, functions and policies are inventoried.
- [ ] Existing data checks completed: nulls, duplicates, values outside enum/bounds, non-UUID text, orphan references, and cross-tenant ownership.
- [ ] Required backfills have approved deterministic rules, bounded batches, resumability, progress checks and no-loss reconciliation.
- [ ] Table ownership and disposition decisions exist for export-only and absent-from-export objects.
- [ ] RLS policies, roles, membership, grants and default privileges have a reviewed least-privilege matrix.

### Operational readiness

- [ ] Verified restorable full backup and restore drill meet Section 3.
- [ ] Migration SQL independently reviewed, checksum recorded, lock/runtime estimate measured, and transaction behavior documented.
- [ ] Dry-run rehearsal and failure injection completed on a representative disposable database.
- [ ] Change window, application compatibility/deployment order, monitoring, stop thresholds, communication and recovery operator are scheduled.
- [ ] Explicit approval covers this exact migration artifact, target, date/window, and rollback/recovery plan.

## 5. Phase A1 Prisma alignment risks

The Phase A1 review is an 86 KB field inventory of 336 reported type differences, 40 nullability differences, enum differences, fields present on only one side, and code risks. It is not an approved field contract. Key risks:

1. **TEXT versus UUID:** many application identifiers/references are exported as TEXT but declared UUID in Prisma. Changing generated types may break UUID validators, route schemas, DTOs, Prisma relation inputs, raw SQL parameters, and integrations. Preserve values as TEXT unless separately approved; never blanket cast.
2. **Two identity domains:** app `institutions`/`users` IDs are TEXT; platform `"Institution"`/`"User"` IDs are UUID. A type correction must not merge them, alter foreign-key targets, or infer mappings.
3. **Enum versus text:** institution/course/subject/student/timetable/promotion/certificate fields differ. Export enum labels are not always the same as Prisma labels; unrepresented persisted labels can break reads/writes or silently change behavior. Obtain stored-value and app validation review before selection.
4. **Nullability/defaults:** the 40 reported differences can change accepted writes, required fields, or read typing. Tightening requires null-row checks and an approved backfill. Relaxing changes API/client assumptions. Defaults must be checked in the physical catalog, not inferred from Prisma annotations.
5. **Time semantics:** `timestamp without time zone` versus `timestamptz` can shift interpreted instants. Clarify date-only fields (such as student DOB) and timezone handling before mapping changes.
6. **Varchar/text and numeric spellings:** varchar length bounds may reject existing/application values; numeric spelling differences may be equivalent precision/scale and should not create unnecessary changes.
7. **Object kind and coverage:** six views must stay mapped and must not receive table DDL. Five Prisma-mapped transport tables were absent from export; five operational tables lacked Prisma models. Owner disposition is required.
8. **Sensitive user fields:** export-only OTP and password-reset fields need restricted selection/serialization and security review if added to Prisma.
9. **Relations and constraints:** scalar types alone do not validate relation direction, FK actions, ownership, or tenant isolation. Review exact catalog constraints and application code together.

**Phase A1 rule:** if the exact target contract is not approved, leave the field/model unchanged and record the disagreement. No schema diff is deployable solely because a snapshot reports a mismatch.

## 6. Data preservation and tenant-isolation safeguards

- Preserve both registries as distinct objects and independently verify their primary keys, foreign keys, and counts. Any future cross-reference requires an explicit approved mapping with uniqueness/orphan policy.
- No table/column drops, destructive casts, registry merges, uncontrolled cascade, FK disabling, truncation, reset, or broad data cleanup.
- Preserve student identities and academic records, staff/teacher records, attendance, assessments, admissions, fees, receipts, payments, invoices, subscriptions, notifications, audit/compliance history, and security/session history.
- Before adding constraints, measure violations and report exact affected rows; never delete or rewrite records to force validation without separately approved data remediation.
- Scope every backfill by verified key and tenant; batch, checkpoint, and reconcile source/target counts. Shared or unowned records are excluded pending ownership resolution.
- Preserve existing RLS policy expressions until security review. Test with non-owner application roles, not only a table owner or superuser. Verify tenant A cannot read/write tenant B and Super Admin access remains authorized.
- Verify all six views and their security behavior remain intact.
- Avoid application downtime or write skew: coordinate app rollout and schema compatibility; use expand/contract only where each intermediate state supports deployed application versions.
- Keep audit history and include migration actor/time/change reference through the approved operational audit mechanism, without embedding secrets.

## 7. Migration execution sequence (future proposal)

The precise SQL and order depend on the approved catalog diff; this is an execution framework only.

1. **Freeze and identify:** confirm approved target, backup recovery point, migration artifact hash, operator, lineage, and current migration ledger.
2. **Preflight snapshot:** capture read-only catalog, data-quality counts, RLS/grants, key/index/FK state, and application health baseline.
3. **Compatible app preparation:** deploy code that can tolerate the approved expand step, only after test results and release-owner approval.
4. **Additive DDL first:** create approved nullable columns or new supporting objects in dependency order; use bounded lock timeouts. Do not modify/drop existing objects.
5. **Backfill if approved:** run resumable, tenant-scoped batches; maintain before/after counts and error reconciliation.
6. **Constraints/indexes:** add reviewed indexes and constraints after duplicates/orphans are resolved. Where supported and appropriate, add FK/check constraints as `NOT VALID`, then validate separately after load checks. Unique index creation must account for concurrency and transaction restrictions.
7. **Views and policies:** preserve view definitions; apply only separately approved view/RLS/grant changes after roles and policy expressions are verified.
8. **Validate:** compare catalog with intended diff; verify constraints are valid; run read-only integrity and data preservation checks.
9. **Application verification:** run smoke and authenticated tenant-isolation workflows, monitor errors/latency, and confirm both registry paths independently.
10. **Closeout:** store artifact checksum, execution log, before/after verification, approvals, and recovery decision. Do not mark a failed migration applied or skip it to proceed.

The existing legacy lineage must not be replayed against a fresh database as if it were a complete baseline. The proposed separate canonical lineage remains pending approval. Do not direct production to either lineage until its adoption plan matches the target's migration ledger and physical schema.

## 8. Rollback and recovery strategy

### Before execution

- Rehearse restore and migration failure on an isolated production-like copy.
- For each statement, classify transactional behavior, lock risk, reversibility, and whether application writes could depend on the new object.
- Establish stop conditions (unexpected catalog difference, lock timeout, validation failure, error-rate/latency threshold, tenant-isolation failure) and a named decision-maker.
- Decide whether recovery is transaction rollback, forward repair, point-in-time restore, or application rollback; do not assume reverse DDL is data-safe.

### During and after execution

- Execute only the approved artifact using the authorized operator and change window; stop at the first unexpected result.
- If a transactional step fails, preserve the exact error and verify transaction state before any retry. Do not bypass constraints or resolve the migration as applied.
- For additive DDL, prefer a reviewed forward fix if dependent writes have occurred. Drop/reverse only objects proven empty and unused, after owner review.
- For any data backfill or incompatible state, restore only through the approved, tested recovery procedure from the verified recovery point; account for writes after that point and the approved RPO.
- Verify restored service, catalog, tenant isolation, audit history, and financial/academic data. Document recovery outcome and incident/change record.

No actual backup or rollback capability is confirmed by this document.

## 9. Testing and verification checklist

### Isolated migration tests

- [ ] Fresh canonical install succeeds twice on separate new disposable databases with exact object parity.
- [ ] Existing-install upgrade path succeeds against a representative production-like fixture without modifying legacy migration files/checksums.
- [ ] Stop-on-first-failure behavior is verified; failed migration remains visibly failed and is not skipped/resolved.
- [ ] Prisma validate/client generation and schema contract assertions pass under explicit test-only configuration.
- [ ] UUID and non-UUID TEXT identifiers are covered; no implicit cast or collision occurs.
- [ ] Enum, nullability, default, timestamp, FK, unique, index, and view behavior matches the approved contract.

### Data and security invariants

- [ ] Application and platform registries retain distinct IDs, FKs, counts, and authentication behavior.
- [ ] Critical table counts and sampled/checksummed history are preserved; there are no unexplained missing records.
- [ ] Student, staff, academic, attendance, fee, payment, receipt, invoice, subscription, audit, and security history remains accessible as authorized.
- [ ] No cross-tenant read/write succeeds under Institution Admin and non-owner/RLS roles.
- [ ] Super Admin workflows remain authorized; no public or institution user gains platform privilege.
- [ ] RLS enabled/policy/grant state matches approved matrix; no role receives unintended BYPASSRLS/superuser privileges.
- [ ] All six compatibility views remain present, semantically equivalent, and readable by intended roles.
- [ ] FK integrity is valid; no unexplained orphans, duplicate keys, or invalid indexes remain.

### Production execution verification

- [ ] Pre/post schema diff contains only approved changes.
- [ ] `_prisma_migrations` state agrees with the approved lineage and execution report.
- [ ] Dashboard and authenticated workflows pass; no hydration/runtime/database errors.
- [ ] Error rates, query latency, locks, connection pool, and key business flows are monitored through the agreed observation window.
- [ ] Backup, restore, change, audit, and approval records are retained according to policy.

## 10. Required approvals before execution

Approval must name the approver, scope, artifact/version, target, date/window, conditions, and recovery authority. Approval of registry separation alone does not approve schema changes or production execution.

- [ ] **Project owner:** confirm project scope and explicitly authorize the reviewed implementation/release plan.
- [ ] **Database owner:** approve authoritative current schema/ledger, every field/model contract, exact SQL, migration lineage/adoption, backup/restore evidence, lock window, and recovery plan.
- [ ] **Application owner:** approve supported models, generated-client/API changes, enum and timestamp behavior, views, rollout compatibility, and acceptance tests.
- [ ] **Security/database owner:** approve RLS policy behavior, role/membership/grant/default-privilege matrix, and tenant isolation evidence.
- [ ] **Service owners:** decide ownership/lifecycle of operational export-only tables and absent transport objects.
- [ ] **Release/change authority:** approve deployment sequence, window, monitoring, stop thresholds, rollback decision-maker, and communication.
- [ ] **Backup/recovery owner:** attest full backup completion and successful isolated restore test with RPO/RTO.
- [ ] **Execution operator:** confirm least-privilege authorized access, exact target, reviewed artifact checksum, and logging/audit procedure.

## 11. Current authorization boundary and unresolved decisions

The project owner has approved preserving the two registry families separately and has authorized careful schema changes in principle. This document does **not** authorize implementation or execution and does not resolve the outstanding per-field contract, current production schema/ledger, backup/restore proof, role/grant model, view security, operational table ownership, or migration lineage/adoption decisions.

Until those are reviewed and separately approved:

- Do not connect to Supabase/production for this proposal task.
- Do not alter Prisma schema, migrations, production schema/data/configuration, or migration history.
- Do not deploy, commit, push, seed, reset, use `db push`, disable constraints, or delete records.
- Keep this document as a proposal and wait for explicit approval of concrete, reviewable artifacts before any production action.

**Recommendation:** Proceed only through the isolated validation phases after owners approve the field contract and migration architecture. Production execution remains blocked until all Section 10 approvals and Section 3 restore evidence are complete.
