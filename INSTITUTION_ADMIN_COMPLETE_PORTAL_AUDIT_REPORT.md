# Institution Admin — Complete Portal Audit Report

- **Phase:** 13 — Institution Admin admission fix + complete portal audit
- **Date:** 2026-12-21
- **Worktree:** `C:\SST-ERP-Isolated\Institution-Admin-Audit` — branch `fix/institution-admin-admission-and-portal-audit`, base `e978d0479df40cddc10e75178a94fae42b9ba234` (origin/main, includes PR #168)
- **Scope:** Institution Admin Portal only (Dashboard, Admissions, Students, Academics, Finance/fees, Examinations/Results, Staff, Roles/Permissions, Settings, Audit Logs, Notifications, and remaining admin modules). Student/Hostel/Super Admin and payment/Razorpay behavior were not changed unless a shared defect was proven.
- **Method:** static/behavioral audit of pages, components, APIs, services, and store; confirmed bugs reproduced where feasible; read-only PGlite/static harnesses for regressions; no production DB access.
- **Status:** Confirmed fixes applied and typechecked/linted. Several confirmed defects remain (listed explicitly) because they require new API/schema capability or product decisions. No commit/push/merge/deploy was performed during the audit.

---

## 1. Executive summary

- **Admission fix (prior deliverable):** `20261217_admission_application_department` is defective on schema-accurate databases because it requires a unique **CONSTRAINT** on `Department(id, institutionId)` while Prisma creates a unique **INDEX**. A follow-up migration (`20261221_admission_application_department_fk_repair`) converges the schema without that prerequisite. See `INSTITUTION_ADMIN_ADMISSION_ROOT_CAUSE_REPORT.md`.
- **Portal audit:** 4 parallel read-only audits covered Dashboard/Admissions/Students, Academics/Finance/Examinations, Staff/RBAC/Notifications/Additional modules, and remaining modules.
- **Fixed in this worktree:** auth-cookie omissions across 8 admin pages; dashboard metric inconsistency/empty department panel; student create/edit/restore persistence; bulk-approve route; departments edit persistence; examinations edit persistence; results delete/transition honesty; notification dropdown navigation race; admission create guardian/contact/address persistence.
- **Remaining confirmed defects:** staff/guardian deactivate/toggle persistence, settings mock guard, class-section persistence, results post-publication correction, transport fire-and-forget/duplicate functions, plus several Low/potential issues and schema/UI limitations. These are documented with recommended fixes and were not faked.

---

## 2. Findings and disposition

| ID | Area | Finding | Severity | Status |
|---|---|---|---|---|
| F-01 | Examinations page | API calls omitted `credentials: "include"`, causing 401 on most loads/saves | High (Critical impact) | **Fixed** (helper + all calls) |
| F-02 | Results page | Same auth-cookie omission | High (Critical impact) | **Fixed** |
| F-03 | Fees page | Same auth-cookie omission; two void fire-and-forget operations | High | **Fixed** for auth; silent void operations **remaining** |
| F-04 | Expenses page | Same auth-cookie omission on list/save/actions | High | **Fixed** |
| F-05 | Departments page | Same auth-cookie omission | High | **Fixed** |
| F-06 | Departments edit | PUT dropped `headOfDepartment`, email, phone, `studentCapacity`; route updated only name/code/description/division | Medium | **Fixed** for supported columns; `facultyCount` derived/not a column |
| F-07 | Subjects page | Same auth-cookie omission | High | **Fixed** |
| F-08 | Classes page | Agent reported missing auth; **incorrect** — all 5 fetches already had credentials. Real issue: section edits are client-only and not persisted | Medium (sections) / Low (auth claim) | Auth claim **corrected**; section persistence **remaining** |
| F-09 | Examinations edit | PUT persisted only `status`; edits to name/dates/year were dropped | High | **Fixed** for schema-supported fields; `code/course/class/section/description` have no columns |
| F-10 | Results correction | Post-publication correction was client-side/fake; not implemented | Medium | **Remaining** (requires audit/log/endpoint design) |
| F-11 | Results transitions | Unsupported actions returned success without changes | Medium | **Fixed** (400 for unsupported actions) |
| F-12 | Results delete | Deleting a published batch returned success without deleting | Low | **Fixed** (404/409, delete only drafts) |
| B-01 | Staff deactivate/toggle | Store updated local state only; API supports RESTORE, not DEACTIVATE | High | **Remaining** (needs PATCH action + store wiring) |
| B-02 | Guardian deactivate/toggle | Same as B-01 | High | **Remaining** |
| B-03 | Settings | Client-side hardcoded mock guard blocks saves for default email/id | High (design/security) | **Not changed** — requires product/security decision; documented |
| B-04 | Notifications dropdown | Action link navigated before mark-read completed; unread state could race | Medium | **Fixed** (await mark-read, then `router.push`; rollback on failure) |
| B-05 | Notifications API role routing | Agent reported STUDENT/PARENT-only routing | — | **False positive** — route already handles ADMIN/TEACHER/departmental roles |
| B-06 | Audit logs filter | Agent reported case mismatch | — | **False positive** — `matchesAuditTag` uses lowercase literals |
| B-07 | NotificationDropdown mark-read | Agent reported UI update before API confirmation | — | **False positive** — implementation already awaited/`res.ok`/rolled back |
| S-01 | Students create | Create persisted a subset; dropped address, category, batch, admission date, and enrollment assignment | High | **Fixed** (create + page payload) |
| S-02 | Students edit | PUT dropped class/section/course/year/department and address fields | High | **Fixed** (update + page payload) |
| S-03 | Restore student | Restore did not reactivate the linked login | High | **Fixed** (user reactivation in transaction) |
| S-04 | Bulk Approve | UI called a non-existent endpoint (404) | High | **Fixed** (new `bulk-approve` route delegating to `bulkApproveAdmissions`) |
| S-05 | Dashboard | Department Enrollment panel hardcoded/empty | High for colleges | **Fixed** (real per-department metrics) |
| S-06 | Dashboard | Two different Admissions numbers in different places | Medium | **Fixed** (single pending-admissions source with consistent subtitle) |
| S-07 | New student enrollment | Enrollment lacked class/section/course/year/department linkage | Medium | **Fixed** on create (assignment fields persisted) |
| S-08 | Convert admission → student | Conversion creates no login/portal account | Medium | **Remaining** (product/security decision) |
| S-09 | Admission mapping defaults | Default fallbacks for course/AY/class/section/department | Low | **Remaining** (acceptable fallback; document) |
| S-10 | Admission application number | Count-based application number not transactional | Low | **Remaining** (race under concurrency) |
| S-11 | Student mapping defaults | Default course/AY fallbacks in create | Low | **Remaining** (acceptable fallback; document) |
| A-01 | Admissions create | Create dropped guardian/contact/address/previous-education fields | High | **Fixed** for schema fields; previous-education fields have no columns and are **unsupported** |
| T-01 | Transport save | `SAVE_VEHICLE` fire-and-forget; silent failure | High | **Remaining** (await + error handling) |
| T-02 | Transport code | Duplicate function declarations / dead code | Low | **Remaining** (cleanup) |

---

## 3. Fixed changes (summary)

### 3.1 Auth-cookie propagation
Added a small `adminFetch(input, init)` helper to the admin pages that omitted cookies and replaced their `fetch` calls. It preserves explicit `credentials` and defaults to `"include"`. Files: `app/admin/examinations/page.tsx`, `results/page.tsx`, `fees/page.tsx`, `expenses/page.tsx`, `academics/departments/page.tsx`, `academics/subjects/page.tsx`, `students/page.tsx`, `admissions/page.tsx`. `classes/page.tsx` was already correct and was not changed.

Remaining risk: `fees/page.tsx` still has two fire-and-forget `void adminFetch(...)` operations; adding cookies fixes auth, but silent failures remain.

### 3.2 Students
- `createStudent` now persists address/city/state/postalCode/bloodGroup/category/batch/admissionDate and resolves/persists current course, academic year, class, section, and department; it still creates the mandatory enrollment record.
- `updateStudent` now persists the editable profile/assignment fields (including clearing when provided) and the page sends them.
- `restoreStudent` now reactivates the linked `user` (`isActive: true`, `status: "ACTIVE"`) inside the same transaction.
- `app/admin/students/page.tsx` PUT payload includes bloodGroup/category/address/city/state/postalCode/academicYear/department/course/class/section/batch/roll/admission number/date and uses the credential-aware helper.

### 3.3 Dashboard
- `getDashboardMetrics` now populates `departmentMetrics.departmentEnrollment` with real per-department counts (institution/tenant scoped) instead of an empty/hardcoded panel.
- `AdminDashboard` uses one admissions source for the headline and subtitle, removing the duplicate/inconsistent numbers.

### 3.4 Bulk Approve
New `app/api/admin/admissions/bulk-approve/route.ts` resolves the admin context/permissions, delegates to the existing `bulkApproveAdmissions` service, and returns the expected success/error shape. The admissions page now uses the credential-aware helper for this call.

### 3.5 Departments / Examinations / Results
- Departments route delegates to a new `updateDepartment` service that persists `headOfDepartment` (matching by full name when needed), email, phone, and `studentCapacity`, plus the existing division/name/code/description behavior. `facultyCount` is derived/legacy and not a writable column.
- Examinations route delegates to a new `updateExamination` that persists name/type/academic year/start/end/status (mapped to `isPublished`), validates dates/AY ownership, and audits the change. Schema-limited form fields are reported, not faked.
- Results DELETE now rejects missing/not-found (404), published batches (409), and deletes only drafts; it returns success only when a row was deleted.
- Results PUT now returns 400 for unsupported batch actions instead of pretending success.

### 3.6 Admission create / notification navigation
- Admission create POST now sends address/city/state/postalCode and guardian name/relationship/phone/email/occupation; the service already persists schema fields (guardian occupation via a raw column that must exist in production) and updates documents/remarks/occupation. Previous-education fields are not persisted because the schema has no columns.
- `NotificationDropdown` now awaits mark-read before closing/opening navigation, rolls back local state on failure, and uses `router.push` after success.

---

## 4. Remaining issues and recommended fixes

1. **Staff/Guardian deactivate/toggle (B-01/B-02, High):** add `DEACTIVATE`/`ACTIVATE` actions to the staff/guardian PATCH routes (or a dedicated status endpoint) and wire `lib/store.tsx` `deactivateStaff`/`deactivateGuardian` to call them, refresh, and roll back on failure. The store currently changes local state only; the API only implements RESTORE.
2. **Settings mock guard (B-03, High/design):** the client blocks saves when `id`/`email` equal seeded mock defaults. Replace with a server-side/flag-based policy or product sign-off; do not blindly remove without confirming mock-data protection.
3. **Class-section persistence (F-08, Medium):** classes page edits are client-only. Add a sections API/service (create/update/delete/reorder) and wire the UI, with tenant scoping and validation.
4. **Results post-publication correction (F-10, Medium):** implement a controlled correction workflow (new revision/audit, permissions, status rules) rather than client-side mutation.
5. **Transport (T-01/T-02, High/Low):** await `SAVE_VEHICLE`, handle/return errors, and remove duplicate/dead functions.
6. **Fee void fire-and-forget (F-03 residual, Low/Medium):** await and surface errors for the two void operations.
7. **Convert admission → student login (S-08, Medium):** product decision; if conversion should provision portal access, implement it with a security review.
8. **Defaults/transactional numbering (S-09/S-10/S-11, Low):** document fallbacks; consider a DB sequence/advisory lock for application numbers if concurrency matters.
9. **Schema/UI limitations:** examinations `code/course/class/section/description` and departments `facultyCount` are not writable columns; previous-education fields have no schema columns. Add columns/migrations only through the approved migration process if these are required.

---

## 5. Verification performed

- `npx tsc --noEmit` → exit 0 across the worktree after all edits.
- `npx eslint` on all changed files → 0 errors (pre-existing warnings only; several large admin pages have pre-existing `any`/react-hooks warnings).
- `npx prisma validate` → valid.
- Targeted PGlite/static suites: admission create contact/guardian regression (1/1), dashboard performance (4/4), admission bulk approval/export (1/1), admission institution-type (2/2), admission department migration regression (4/4), phase6b admin global fixes (10/10), timetable/student creation (24/28, 4 pre-existing CSS assertions).
- `phase-2-academic-integration` could not run: `DATABASE_URL` is required (`.env.test` is missing).
- `admission-creation-duplicates` (1/1 fail) and `phase2-admissions-students-lifecycle` (5/6) are pre-existing/unrelated and were not changed.
- No tracked unrelated files were modified; `git diff` is limited to the files listed above plus new tests/route/report/backup/migration.

See `INSTITUTION_ADMIN_REGRESSION_VERIFICATION_REPORT.md` for exact commands, exit codes, and the full test matrix.