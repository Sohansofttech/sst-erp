# SST-ERP Vercel Production Readiness Audit

**Audit date:** 2026-11-30
**Worktree / branch:** `sst-erp-vercel-prod-fixes-wt` / `fix/vercel-production-errors`
**Starting HEAD:** `403dc256b7c7cc4f0651fba20975a1e761b33d0a`

## Executive status

Safe Preview verification remains **BLOCKED**. Local build and targeted tests pass. Opening Draft PR #70 triggered the repository’s Vercel GitHub integration, which reported a Ready Preview for the feature branch. Its environment variables and database separation remain unverified, so the deployment was not opened or exercised. Production catalog and migration history are also unavailable. No Production connection, migration, deployment, or Preview promotion was performed by the agent.

| Issue | Status |
| --- | --- |
| `institutionDivision.findUnique()` receives `__ALL__` | **RESOLVED** |
| PostgreSQL connection timeouts | **PARTIALLY RESOLVED** |
| Missing `public."Staff"` table | **PARTIALLY RESOLVED** |
| Invalid notification `userId` filter | **RESOLVED** |
| Next.js unstable Date/Date.now prerendering | **PARTIALLY RESOLVED** |
| Missing-row `loginRateLimit.delete()` error | **RESOLVED** |
| Institution Admin/departmental authorization failure | **PARTIALLY RESOLVED** |
| Production schema comparison | **BLOCKED** |
| Vercel Preview readiness | **BLOCKED** |

“Resolved” describes the code path and listed checks, not live production telemetry.

## 1. Original Vercel errors

### Division sentinel

**Status: RESOLVED.** `__ALL__` is a UI sentinel rather than a UUID. `lib/security/division-context.ts` now normalizes it to an unscoped selection and validates concrete UUIDs before Prisma queries. The report API also rejects malformed division identifiers. Tests verified sentinel handling, rejection before lookup, and foreign-institution division rejection. The remediation suite passed **5/5**, division security **18/18**, and division parameter tests **16/16**. Production traffic was not exercised; unscoped access remains dependent on each caller’s authorization options.

### PostgreSQL timeouts

**Status: PARTIALLY RESOLVED.** The prior pool used 15-second connect/query limits and a 3-second idle timeout. `lib/db.ts` and `lib/db/role-pools.ts` now use 20-second connect, 25-second query, and 15-second idle timeouts; AUTH and SUPER_ADMIN defaults increased to two connections. Root and role clients are cached globally per warm process. Prisma generation, TypeScript, and build passed. The deployed endpoint and database limits are unknown; multiple Vercel instances multiply pools, and longer timeouts do not fix saturation or slow queries.

### Missing Staff table

**Status: PARTIALLY RESOLVED.** `StaffDivisionAssignment` references Prisma model `Staff`; a missing physical table produces `P2021`. The teacher-division GET route now falls back to memberships/default division when that table is missing. The new migration proposes the Staff table schema. The remediation test simulated `P2021` and passed. The route’s POST handler still queries Staff relations and requires the table. Production table state was not inspected, and the migration was not run.

### Notification count

**Status: RESOLVED.** The old query applied `userId`/`isRead` to notifications rather than recipients. `lib/services/teacher.service.ts` now counts `notificationRecipient` records, scoped by user, unread status, and related notification institution. A stubbed query-shape test passed within the **5/5** remediation suite. Production DB behavior and query performance were not measured.

### Next.js unstable date rendering

**Status: PARTIALLY RESOLVED.** Request/current-time rendering could be prerendered under Cache Components; the original Vercel trace was unavailable. `app/dashboard/layout.tsx` and `app/campus/[slug]/teacher/layout.tsx` now call `connection()` in request-time boundaries. The dashboard’s student/parent/guardian session guard remains enforced. Build passed with **263 routes**. No browser hydration test or Preview rendering check was performed.

### Login rate-limit cleanup

**Status: RESOLVED.** `delete()` threw when a successful login had no rate-limit row. `lib/security/login-rate-limiter.ts` now uses idempotent `deleteMany()`. The missing-row case and key filter passed in the **5/5** remediation suite. Distributed rate-limit behavior was not load-tested.

### Institution Admin and departmental roles

**Status: PARTIALLY RESOLVED.** Live-role verification previously admitted only ADMIN/INSTITUTION_ADMIN, rejecting supported departmental roles. `lib/security/admin-auth.ts` now checks `isAdminPortalRole()`. Full admins still require active institution membership; departmental access remains tied to the live institution and explicit roles/permissions; Super Admin validation remains separate. The remediation test accepted an ADMISSIONS_OFFICER only with its explicit permission. Division security passed **18/18**. Other portal, subscription, support, and session suites did not reach assertions in this worktree because TSX could not resolve `@/lib/db` in those test invocations. End-to-end Vercel authentication was not tested.

## 2. Staff migration review

`prisma/migrations/12_staff_table_sync/migration.sql` is included as an **unexecuted migration proposal**. Prisma model `Staff` has no `@@map`, so it expects case-sensitive `public."Staff"`. SQL fields/types match the model, including UUID keys, text identity/contact fields, nullable user/gender/qualification/joining date, and timestamps.

- Enums match Prisma: `StaffEmploymentType` (`FULL_TIME`, `PART_TIME`, `VISITING`, `CONTRACT`); `StaffStatus` (`ACTIVE`, `ON_LEAVE`, `INACTIVE`); `Gender` (`MALE`, `FEMALE`, `OTHER`).
- Unique indexes match userId, institution/employee ID, institution/email, and composite id/institution. Status and department indexes match the model.
- Foreign keys target `institutions(id)`, `users(id)`, and composite `Department(id, institutionId)`, with the declared cascade/SET NULL/restrict actions. The composite unique index supports `StaffDivisionAssignment`’s `(staffId, institutionId)` relation.
- `12_staff_table_sync` sorts between existing 11 and 13 migrations. The repository has legacy/nonuniform migration names; `_prisma_migrations.applied_at` is authoritative and unavailable.
- `IF NOT EXISTS`/duplicate-object handling does not verify existing object definitions. A differently named staff table could coexist with a newly created `Staff` table. The NOT NULL `updatedAt` has no SQL default, consistent with Prisma `@updatedAt` writes but requiring inserts to set it.

**Production schema verification: BLOCKED.** No approved verified read-only database connection or metadata integration is available. It is unknown whether Production already has `Staff`, an alternate mapping, equivalent constraints, or an applied migration record. Do not apply this migration to Production.

## 3. Connection reliability

`lib/db.ts` and `lib/db/role-pools.ts` cache Prisma clients/pools on `global`, reusing them only within each warm process. Defaults are root 2 connections, AUTH 2, SUPER_ADMIN 2, WORKER 1; `DB_POOL_MAX` can override the root. Aggregate connections multiply by Vercel concurrency, so exhaustion cannot be ruled out without provider limits. Runtime URL selection accepts configured environment fallbacks; no evidence identifies direct/session/transaction pooling. `DIRECT_MIGRATION_URL` safeguards apply to Prisma CLI migrations, not runtime endpoint suitability. No credentials or pool settings were changed.

## 4. Security and tenant isolation

- **Super Admin:** live role/platform-role validation and separate support handling reviewed in source; no authenticated request executed.
- **Institution Admin:** membership and live institution binding retained; departmental role exception is still permission-gated. Targeted admissions-role test passed.
- **Faculty:** teacher division GET fallback test passed; POST requires Staff schema. Full faculty session lifecycle was not exercised.
- **Student/parent:** dashboard role guard remains in place; no dedicated request test run in this audit.
- **Institution/division isolation:** foreign division rejection and role scope verified; existing division security suite passed **18/18**.
- **Subscription/trial:** admin context invokes `assertActiveSubscription()` subject to explicit options; dedicated subscription suite did not reach assertions in this harness.
- **Session expiry/logout:** expiry and revoked teacher-session checks reviewed in source; no live DB lifecycle test.
- **Support session:** cookie-context failure returns `null`, disabling optional support access rather than granting it. Dedicated guard suite did not reach assertions here.

No authorization checks were removed to make tests pass. The dashboard session guard was retained/restored, and support handling fails closed.

## 5. Git hygiene and verification

- Worktree started at baseline `403dc256`; no unrelated paths are included. The preserved recovery stash `stash@{0}` (“SST-ERP Phase 1 and Phase 2 completed backup”) remains present and its commit object is readable.
- Expected untracked deliverables: this report, `prisma/migrations/12_staff_table_sync/migration.sql`, and `tests/vercel-prod-remediation.test.ts`.
- No staged files were present at audit start. No environment files or backup artifacts are among the changed/untracked candidates. Build output is ignored. Temporary test shims were removed.
- `app/api/admin/reports/route.ts` has no broad line-ending diff; `git diff --check` passes after line-ending correction.

| Check | Result |
| --- | --- |
| Prisma validation | **PASS**, with existing SetNull referential-action warning |
| Prisma generation | **PASS** |
| TypeScript compilation | **PASS** |
| Remediation regression suite | **PASS, 5/5** |
| Division security suite | **PASS, 18/18** |
| Division parameter tests | **PASS, 16/16** |
| Production build | **PASS, 263 routes** |

Tests used a localhost-only placeholder DB URL and temporary harness shims because this worktree lacks the declared `server-only` package and sandbox Node user-info lookup fails. No application database or Supabase service was contacted. Build emitted non-fatal request-prerender/Prisma diagnostics while exiting successfully.

## 6. Vercel Preview readiness: BLOCKED for safe verification

No Vercel CLI, `.vercel/project.json`, `vercel.json`, `VERCEL_TOKEN`, `.env.local`, `.env.staging`, or Preview values were found locally. The GitHub PR integration did report a successful Vercel deployment and a Vercel bot comment identified project `sst-erp` and marked its deployment Ready. This verifies that a Vercel GitHub integration is active and that a Preview was generated; dashboard access and the Preview environment configuration are still unavailable here.

| Requirement | Status |
| --- | --- |
| Project access | **PARTIALLY VERIFIED** — Vercel bot identifies the project; no dashboard/config access |
| Git repository connection | **VERIFIED** — PR check and bot comment identify the SST-ERP repository |
| Preview variables | **BLOCKED** — unavailable for inspection |
| Separate staging DB | **BLOCKED** — identity/separation unverified |
| Build configuration | **PARTIALLY VERIFIED** — local build passed and Vercel reported Ready; project overrides unknown |
| Deployment branch | **PARTIALLY VERIFIED** — Vercel generated a Preview for `fix/vercel-production-errors`; production branch settings unavailable |
| Preview URL | `https://sst-erp-git-fix-vercel-production-errors-jio-085a.vercel.app` (auto-generated by the PR integration; not exercised) |

## Next steps

1. Verify Vercel project/repository access and Preview branch settings using authenticated project access.
2. Verify Preview variable names and database identity in provider settings; establish staging/Production separation.
3. With approved read-only access, inspect Production catalog metadata and `_prisma_migrations`; check alternate staff table names before deciding on the migration.
4. Install complete lockfile dependencies and rerun blocked auth/support/subscription/session suites without shims; run integration checks only against confirmed staging.
5. After those gates pass, exercise the already-generated Preview and verify authentication, date rendering, teacher division GET/POST, subscriptions, and database logs. If it is unsafe due to shared Production credentials, disable access through the authorized Vercel project controls before testing.
6. Do not apply this migration to Production or promote/deploy to Production.
