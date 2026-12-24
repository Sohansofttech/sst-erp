# Phase 1 Implementation Report — Certificate Module (`E1` + `E2`)

- **Repository:** `C:\SST-ERP-Isolated\Institution-Admin-Audit`
- **Branch:** `feat/institution-admin-bugs-1-6`
- **Base HEAD:** `f79855ef` (no new commits created; changes unstaged and preserved cleanly)
- **Database Verified:** Local PGlite (`127.0.0.1:5434/sst_erp_test`)
- **Scope:** Certificate Module **E1** (schema/dropdown alignment) + **E2** (template create/edit, numbering configuration, application lifecycle transitions & duplicate issuance guards)

---

## 1. Files Changed & Created

### Modified Files
- [app/admin/certificates/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/admin/certificates/page.tsx)
  - Aligned template state, catalog cards, request dropdown, filter options, and Templates tab (`Tab 5`) strictly to canonical Prisma `CertificateTemplate` fields (`id`, `name`, `code`, `type`, `description`, `templateBody`, `requiresApproval`, `validityMonths`, `isActive`).
  - Changed default `newAppCertType` from `"Bonafide Certificate"` to `"BONAFIDE"`, filtered New Certificate Request dropdown strictly to `activeCertificateTemplates` (`isActive === true`) with friendly labels (`name — label (code)`), added inline modal error handling, and added processing mode switching (`Submit for Approval Workflow` vs `Issue Directly`).
  - Added `+ Create Template` button and full Create / Configure Template modal backed by `POST` and `PUT /api/admin/certificates` (`type: "TEMPLATE"`).
  - Replaced stubbed `handleSaveNumberingConfig` with real `PUT /api/admin/certificates` (`type: "NUMBER_CONFIG"`) persistence, persisted rules list, read-only sequence display, and live format preview.
  - Replaced stubbed `handleTransition`, `handleExecuteOverride`, and `handleGenerateCertificate` with real `PUT /api/admin/certificates` (`type: "APPLICATION_TRANSITION"`) persistence and DB-backed eligibility evaluation (`feeCleared`, `duesCleared`).
  - Mapped DB `CertificateAuditLog` entries into Tab 8 (`Audit Trail`) and parsed `contentSnapshot` fields for preview display.
- [app/api/admin/certificates/route.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/api/admin/certificates/route.ts)
  - Added sequential read queries in `GET` returning `templates`, `issued`, `applications` (with active linked `issuedCertificates`), `applicationsError`, `numberConfigs`, and `auditLogs` (leaving E3 `?query=` response contract untouched per scope exclusions).
  - Replaced the 8-relation nested Prisma `include` in `db.certificateApplication.findMany` with a shallow `template` include followed by sequential batched lookups (`issuedCertificate`, `student`, `course`, `department`, `academicYear`, `class`, `section`), preventing Prisma 7 `query-interpreter` `Promise.all` wire-query fan-out from causing PGlite `P1017: Server has closed the connection`.
  - Updated `POST` to dispatch `TEMPLATE`, `NUMBER_CONFIG`, `APPLICATION`, and direct issuance through `lib/services/certificate.service.ts` with `CertificateServiceError` HTTP mapping.
  - Extended `PUT` to support `TEMPLATE` update, `NUMBER_CONFIG` save/update, `APPLICATION_TRANSITION` (status transition, override, issuance from application), and existing issued certificate status updates.
- [lib/certificate-dashboard.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/certificate-dashboard.ts)
  - Added additive status label normalizations (`UNDER_REVIEW -> "Under Review"`, `GENERATED -> "Generated"`, `DISPATCHED -> "Issued"`).

### New Files
- [lib/certificates/types.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/certificates/types.ts)
  - Canonical `CertificateType` catalog metadata (`CANONICAL_CERTIFICATE_TYPES`, `normalizeCertificateTypeKey`, `getCertificateTypeLabel`, `getCertificateTypeDefaultMeta`) and `CertificateApplication` lifecycle state machine (`normalizeApplicationStatusKey`, `isValidApplicationTransition`, `getAllowedNextApplicationStatuses`).
- [lib/services/certificate.service.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/services/certificate.service.ts)
  - Cohesive transactional backend operations: `createCertificateTemplate`, `updateCertificateTemplate`, `getCertificateNumberConfigs`, `saveCertificateNumberConfig`, `allocateNextCertificateNumber`, `createCertificateApplication`, `transitionCertificateApplication`, `issueDirectCertificate`, `updateIssuedCertificateStatus`, `getCertificateAuditLogs`.
- [tests/certificate-e1-e2-regression.test.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/tests/certificate-e1-e2-regression.test.ts)
  - Domain, source-contract, API, RBAC/isolation, numbering sequence, and workflow lifecycle regression suite covering all 10 Phase 1 test criteria against local PGlite.

---

## 2. Root Causes Addressed

1. **Template Schema Property & Default Mismatch (E1):**
   - `app/admin/certificates/page.tsx` previously read mock properties (`t.isEnabled`, `tpl.prefix`, `tpl.category`, `tpl.customBodyTemplate`, `tpl.authorizedSignatoryTitle`) while Prisma `CertificateTemplate` stores `isActive`, `code`, `type`, `templateBody`, `requiresApproval`, and `validityMonths`. Because `t.isEnabled` evaluated to `undefined`, DB templates were hidden from New Certificate Request.
   - `newAppCertType` defaulted to `"Bonafide Certificate"` instead of enum `"BONAFIDE"`.
2. **Stubbed Admin UI Workflows (E2):**
   - `Tab 5` lacked a Create Template control despite backend `POST { type: "TEMPLATE" }`.
   - `updateCertificateTemplate`, `handleSaveNumberingConfig`, `handleTransition`, `handleExecuteOverride`, and `handleGenerateCertificate` were client-only toast/state stubs with no API calls.
   - `loadCertificates` previously hardcoded `canIssue: false` and `canOverride: false` on DB applications, permanently disabling the `"Approve Application"` button.
   - Parallel `Promise.all` DB queries in `GET /api/admin/certificates` could overlap connections on single-worker PGlite; switched to sequential awaits in `GET`.

---

## 3. API & Database Behavior

- **Schema:** No Prisma schema changes or database migrations were introduced; all operations use existing canonical models (`CertificateTemplate`, `CertificateNumberConfig`, `CertificateApplication`, `IssuedCertificate`, `CertificateAuditLog`).
- **Numbering Safety:** `saveCertificateNumberConfig` acquires `acquireInstitutionAdvisoryLock(tx, institutionId, "cert_number_config")` and preserves `existing.currentSequence` monotonically (never resetting counters downward when rules are updated). `allocateNextCertificateNumber` acquires `acquireInstitutionAdvisoryLock(tx, institutionId, "cert_number")` inside `db.$transaction`, increments sequence, checks `issuedCertificate` for existing numbers in a collision-avoidance loop, and persists `currentSequence` atomically.
- **Lifecycle Enforcement:** `transitionCertificateApplication` enforces valid transitions (`SUBMITTED` -> `UNDER_VERIFICATION` / `DOCUMENTS_REQUIRED` / `APPROVED` / `REJECTED` / `CANCELLED`; `APPROVED` -> `GENERATED` / `ISSUED` / `REJECTED` / `CANCELLED`), blocks jumps such as `SUBMITTED -> ISSUED` or edits on terminal statuses (`409`), requires mandatory justification reasons on `REJECTED` / `CANCELLED` / `DOCUMENTS_REQUIRED`, enforces `feeCleared && duesCleared` unless explicitly overridden with reason, and prevents issuing multiple active certificates for the same `applicationId` (`409 DUPLICATE_CERTIFICATE_ISSUANCE`).

---

## 4. Security Controls Verified

- Every `GET`, `POST`, and `PUT` handler in [app/api/admin/certificates/route.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/api/admin/certificates/route.ts) enforces `resolveAdminContext(req, { requiredPermission: PERMISSIONS.ADMIN_ALL })` plus `requireReadReq` / `requireWriteReq`.
- All queries and updates scope strictly by `institutionId`; cross-institution template edits, student applications, application transitions, and certificate lookups return `404`.
- Inactive templates (`isActive === false`) are excluded in UI selection AND rejected server-side (`400`) on `APPLICATION` creation, `DIRECT_ISSUE`, and `APPLICATION_TRANSITION` (`GENERATED`/`ISSUED`).
- Client payloads cannot supply `institutionId`, force invalid workflow statuses, or reset numbering sequence counters.
- Actor FKs (`performedByUserId`, `reviewedByUserId`, `approvedByUserId`, `issuedByUserId`, `revokedByUserId`) validate against `users` and write structured `CertificateAuditLog` records transactionally.

---

## 5. Checks & Tests Executed (Final Checkpoint Verified)

All commands below were executed sequentially against local PGlite (`127.0.0.1:5434/sst_erp_test`) after the final code edit:

1. **Sequential Certificate Regression Tests (Local PGlite):**
   ```
   node --env-file=.env.local --conditions=react-server --import tsx --test --test-concurrency=1 tests/certificate-dashboard.test.ts tests/student-hostel-password-certificates.test.ts tests/certificate-e1-e2-regression.test.ts
   ```
   - **Exit Code:** `0`
   - **Result:** **8/8 passed** (`0` failed, `0` skipped):
     - Dashboard card destinations & status metric normalization (`certificate-dashboard.test.ts`: 2/2)
     - Student/Hostel/Notification/Password certificate smoke tests (`student-hostel-password-certificates.test.ts`: 4/4)
     - E1 canonical template helpers & UI source verification (`certificate-e1-e2-regression.test.ts`: 1/1)
     - E1 & E2 end-to-end DB tests against PGlite covering template create/edit/duplicate `409`, inactive template exclusion & `400`, Bonafide active retrieval, numbering config create/update without reset, valid/invalid transitions, rejection reason validation, duplicate issuance `409`, colliding number skip, audit log creation, and cross-tenant isolation `404` (`certificate-e1-e2-regression.test.ts`: 1/1)
2. **TypeScript Typecheck:** `npx tsc --noEmit` -> **Exit Code:** `0` (`0` errors)
3. **Prisma Schema Validation:** `npx prisma validate` -> **Exit Code:** `0`
4. **Focused ESLint (Phase 1 + Phase 2 Files):**
   ```
   npx eslint app/admin/certificates/page.tsx app/api/admin/certificates/route.ts lib/services/certificate.service.ts lib/certificates/types.ts lib/certificate-dashboard.ts app/admin/examinations/page.tsx app/api/admin/examinations/route.ts lib/services/examination.service.ts lib/examinations/conflicts.ts
   ```
   - **Exit Code:** `0` (`0` errors, `114` warnings across the 9 files, primarily pre-existing `@typescript-eslint/no-explicit-any`, `react-hooks/set-state-in-effect`, and `@typescript-eslint/no-unused-vars`; `0` warnings in `lib/certificates/types.ts` and `lib/certificate-dashboard.ts`).
5. **`git diff --check`:** Exit Code `0`. PGlite verified clean (`inst_horizon`, `inst_apex` only).

---

## 6. Known Limitations & Explicit Scope Exclusions

- **Excluded by Phase 1 Scope (Untouched):**
  - Verification Registry response mismatch (**E3** in Tab 4 — UI still reads `verifyResult?.found`).
  - Public Registry Desk route/auth policy (`/admin/certificates/verify`).
  - Examination scheduling, Attendance, Expenses, and Hostel/Warden modules.
- **Browser Visual Walkthrough:** Verified via Next.js route/service end-to-end PGlite integration tests, TypeScript, ESLint, and UI source contract checks; interactive Playwright/Chrome clicking was not run in this phase.
- **Clean Repo Verification:** All unrelated tracked and untracked files in `git status` remain preserved; no staging, committing, pushing, or PR creation performed.
