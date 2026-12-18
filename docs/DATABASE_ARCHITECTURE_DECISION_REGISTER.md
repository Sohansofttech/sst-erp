# SST ERP Database Architecture Decision Register

**Status:** Owner review required; design only. No schema, migration, database, or production configuration was changed.

**Basis:** Read the complete DATABASE_CANONICAL_RECONCILIATION_SPECIFICATION.md. Evidence comes from its offline schema-only export comparison and repository history. It does not establish current production row counts, actual grants, live role membership, runtime usage, or migration state.

## Decision register

| Group | Decision and evidence | Choices | Recommendation | Consequences and risk if wrong | Owner |
|---|---|---|---|---|---|
| Institution and user registry architecture | The export has application institutions/users with TEXT IDs and platform "Institution"/"User" with UUID IDs. Application audit_logs and platform "AuditLog" are distinct. Their foreign keys remain within their respective domains. | Keep distinct registries; consolidate into one registry; retain separate registries with an explicit mapping bridge. | Keep registries distinct until an independently verified mapping contract is approved. If the product needs linkage, add an explicit mapping design after ID and orphan analysis. | Accidental merging can attach users, tenants, subscriptions, or audit history to the wrong identity. Assuming names or UUID equivalence risks cross-tenant access and irreversible data corruption. | Database owner and application owner; security owner for any bridge. |
| TEXT versus UUID strategy | Exported legacy application keys for institutions, users, teachers, students, courses, enrollments, and events use TEXT. Multiple Prisma fields and several migrations declare UUID. The platform registry uses UUID. | Align affected Prisma fields to exported TEXT; convert application data to UUID in staged migrations; use mixed types temporarily with explicit constraints/bridges. | Preserve current physical TEXT types in the compatibility phase; plan any UUID conversion separately with non-UUID, orphan, FK, and rollback analysis. Never cast blindly. | Changing schema types without data profiling can fail mid-migration, break IDs in URLs/tokens, or orphan relationships. Leaving Prisma wrong causes runtime comparison/serialization failures. | Database owner for physical types and transformations; application owner for model and API compatibility. |
| Prisma model alignment | The export has 187 tables and six views; 186 Prisma models exist. Five Prisma-mapped tables are absent from the export, five exported tables lack Prisma models, and there are broad column/type/null/default differences. | Treat current Prisma schema as target; align Prisma to export; divide models into supported, view-backed, legacy, and unimplemented domains. | Approve a per-model contract first. Align Prisma to the export for active live objects; quarantine/remove unimplemented models only after application-owner usage review. | Blind schema-driven migration could create duplicates, conflict with views, or silently change semantics. Removing an apparently unused model can break a dormant but required workflow. | Application owner; database owner validates physical representation. |
| Compatibility views | The six views are AcademicYear, AdmissionApplication, Course, Student, Subject, and TimetableSlot, over the corresponding snake_case objects. | Keep views and map Prisma to them; migrate consumers to base tables and retire views; replace views with new compatibility projections. | Preserve current views until dependency searches and view-definition parity tests prove they can change. | Replacing or dropping views can break existing queries and alter security-invoker behavior. Treating a view as a table can make DDL fail. | Application owner; database owner for view/security semantics. |
| RLS policies and database roles | Export shows 149 tables with RLS enabled and 295 policies: tenant and Super Admin policy families. Policies reference erp_app_user and erp_super_admin. Export contains no role creation, role membership, grants, or default privileges. RLS FORCE was not found. | Provision roles outside migration; add a reviewed role bootstrap; remove/rewrite policies; retain current externally provisioned roles. | Preserve policy expressions pending owner review. Obtain an authoritative role/grant matrix, provision least-privilege roles separately, and validate policies under actual non-owner roles before baseline use. | Missing privileges can break app operations; excessive grants or BYPASSRLS can defeat tenant isolation. Rebuilding policies without role evidence can lock out Super Admin or expose tenant data. | Database/security owner (roles and grants); application owner (tenant behavior). |
| Missing operational tables | Five exported tables have no Prisma model: otp_rate_limits, teacher_portal_seed_batches, teacher_portal_seed_records, teacher_portal_seed_state, and teacher_sessions. Five transport model tables are absent from the export. | Keep externally managed tables; add Prisma models; add missing transport tables; retire only after use/ownership analysis. | Identify each table’s owning service and runtime use. Preserve export-only tables until their owner approves a lifecycle; do not create missing transport tables just to satisfy Prisma. | Dropping or duplicating tables can lose session/security history or desynchronize a second service. Creating empty tables can mask an incomplete schema rather than fix it. | Application/service owner and database owner. |
| Existing migration defects | 0_init is platform-only. 10_event_host_teacher assumes existing tables and its TEXT column matches export but conflicts with Prisma UUID. Other known issues: "PlatformUser" reference, Staff UUID FKs against TEXT targets, period-config UUID/platform relation, lexicographic folder ordering, and forward migrations that assume an application baseline. | Repair forward through new timestamped migrations; retain old folders and redesign a clean baseline; change old migrations only if proven unapplied everywhere. | Do not edit or rename existing migration folders. For shared history, preserve immutable migration files and prepare an owner-approved adoption/forward plan based on each environment’s ledger. | Rewriting applied SQL creates checksum/history drift. Marking failed migrations applied can conceal missing schema. Reordering names can replay or skip shared changes. | Database owner decides history/adoption; application owner approves behavior. |
| Baseline and forward migration strategy | Active migrations are not a complete baseline; 84 model-mapped tables lack tracked CREATE TABLE statements. Existing environments may already have the physical schema and migration records. | Replay all 42 folders; create a new canonical baseline; generate a baseline from current Prisma; adopt the export into a fresh migration history. | Design one reviewed, timestamped baseline for a truly empty disposable database from an approved physical contract, plus timestamped forward changes. Handle existing databases using a separate adoption plan; never silently reset or rewrite their history. | Replaying current folders from empty is known to fail; a Prisma-generated baseline could diverge from production; unreviewed adoption can make later deploys skip or duplicate DDL. | Database owner approves baseline and adoption; application owner approves canonical model contract. |

## Architecture recommendation

1. Maintain separate application and platform identity domains. Do not infer mappings or combine IDs.
2. Treat the schema export as a private structural snapshot, not executable production SQL. Obtain a current, owner-verified schema snapshot and migration ledger before any shared-environment action.
3. Approve an object contract covering physical tables, views, enum labels, columns, defaults, nullability, keys, FK actions, indexes, RLS, and role/grant requirements.
4. Align Prisma to that contract only after owners decide canonical types and supported models.
5. Build and replay a clean baseline only on a new disposable database. Keep it separate from a later forward-migration package for existing installations.
6. Preserve all 42 migration folders and checksums. Do not rename, rewrite, resolve, or mark them applied as a shortcut. Compare each target environment's ledger and physical schema before proposing an adoption step.
7. Keep role provisioning and credentials out of schema dumps and application migrations. Approve an explicit least-privilege role/grant plan separately.

## Phased implementation plan

### Phase A — Schema alignment

- Obtain application/database owner approval for every decision above.
- Produce a model-by-model target contract and reconcile all reported column, type, nullability, default, enum, key, FK, unique, and index differences.
- Confirm the two registry domains, six view dependencies, five export-only operational tables, and five absent transport tables.
- No production writes. Validate Prisma schema changes and compatibility tests locally.

### Phase B — Canonical baseline design

- Draft (do not deploy) a baseline from the approved object contract.
- Separate schema baseline from role/grant bootstrap and document ownership/security assumptions.
- Define how _prisma_migrations is initialized on empty databases and how existing installations adopt the baseline without changing shared history.
- Review data retention and FK delete actions for financial, academic, audit, identity, and subscription records.

### Phase C — Fresh local database validation

- Use a new disposable PostgreSQL database, not the partially migrated sst_erp_test.
- Verify target host, port, database, and test role before every command.
- Apply the candidate baseline and role bootstrap only after separate test approval; stop on first error.
- Compare catalog output to the approved contract, then test Prisma validation and client generation.

### Phase D — Forward migration validation

- Author timestamped forward migrations for approved changes; preserve old folder names and checksums.
- Replay in dependency order on a second fresh disposable database.
- Verify idempotency expectations, FK actions, RLS policy behavior, migration checksums, and rollback/recovery steps.
- Compare the plan to each shared environment’s migration history without modifying it.

### Phase E — Authenticated ERP workflow tests

- Seed synthetic institutions and users only in disposable test databases.
- Test Super Admin and Institution Admin authentication, tenant isolation, students, attendance, fees/payments, admissions, subscriptions, and notifications.
- Verify audit/history retention and shared-user behavior with least-privilege test roles.

### Phase F — Performance verification

- Capture baseline API, Prisma query, dashboard, route-navigation, and browser loading measurements on the isolated environment.
- Re-measure after schema alignment and approved indexes.
- Report actual before/after timings and query plans; do not infer performance from index presence alone.

## Approval checklist

Approval should name the approving owner and scope. A “yes” to one item does not authorize another.

- [ ] Application owner approves supported Prisma models, table ownership, and the six view lifecycle.
- [ ] Database owner approves separate registry architecture and any explicit mapping mechanism.
- [ ] Database owner approves TEXT/UUID policy per field and any staged conversion plan.
- [ ] Application owner approves enum labels, nullability, defaults, and API/client compatibility.
- [ ] Service owners identify the five export-only tables and decide the five absent transport tables.
- [ ] Security/database owner provides role memberships, grants, default privileges, connection identities, and RLS test requirements.
- [ ] Database owner approves immutable-history and adoption approach for the existing 42 migrations.
- [ ] Application/database owners approve FK delete actions and retention requirements.
- [ ] Disposable-database owner confirms a separate fresh test database is available; the partially migrated test DB remains preserved.
- [ ] Baseline, role bootstrap, and forward migrations receive independent review before any shared-environment execution.

## Explicitly outside this approval

This register does not authorize schema edits, migration edits or execution, db push, reset/resolve, seeding, production/Supabase access, permission changes, deployment, commit, or push. Those require separate approval after reviewable migration artifacts and isolated test results exist.
