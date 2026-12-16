# SST ERP — School ERP Implementation & Live Verification Final Report

**Generated:** 2026-12-16  
**Repository:** `D:\sst-erp_1\sst-erp`  
**Git Branch:** `fix/teacher-portal-2026-12-14` (`HEAD`: `0b7b52f`)  
**Verification Scope:** Read-only live PostgreSQL (`information_schema` & `SELECT`) audit, Git status/diff/history review, Prisma schema + migration folder verification, Phase 1–8 tests, targeted ESLint, `tsc --noEmit`, and `npm run build`.

---

## 1. PDF Section-Wise Status (Sections 1–23)

| PDF Section | Module / Area | Status | One-Line Verification Summary |
| :--- | :--- | :--- | :--- |
| **1** | User Roles & Portals | **Done** | Implemented all School ERP roles (`PRINCIPAL`, `VICE_PRINCIPAL`, `ADMISSIONS_OFFICER`, `TEACHER`, `ACCOUNTANT`, `LIBRARIAN`, `INVENTORY_STAFF`, `TRANSPORT_OFFICER`, `HOSTEL_WARDEN`, `PARENT`, `STUDENT`, `SUPER_ADMIN`) with landing routes and page guards in `lib/security/rbac.ts`. |
| **2** | School Setup & Academic Configuration | **Done** | Implemented `SchoolPolicy`, `AcademicHoliday`, grading scales/CBSE defaults, period structure, classes/sections with seat capacity and class teacher mapping (`/admin/settings`, `/admin/academics/*`). |
| **3** | Admission & Enquiry Management | **Done** | Implemented `AdmissionEnquiry` CRM, application assessment stage, document verification (`student_documents`), atomic `Section.maxCapacity` check, admission conversion, and lifecycle emails (`/admin/admissions`). |
| **4** | Student Information Management | **Done** | Implemented master profile fields (medical conditions, allergies, doctor contacts, authorised pickups JSON), verified/expiring documents, student statuses, and bulk import validation (`/admin/students`, `/admin/students/import`). |
| **5** | Staff & Teacher Management | **Done** | Implemented staff profiles, roles/permissions assignment, faculty attendance & regularisation, leave requests/approvals, and class/subject allocation (`/admin/staff`, `/admin/roles-permissions`). |
| **6** | Attendance Management | **Done** | Implemented student daily attendance, `SchoolPolicy` working-day/holiday exclusions (`attendance-calculator.ts`), faculty check-in/regularisation, and low-attendance alerts (`/admin/attendance`, `/campus/[slug]/teacher/attendance`). |
| **7** | Timetable & Substitution Management | **Done** | Implemented period timings (breaks/activity periods), class/teacher/room conflict detection (`timetable-conflicts.ts`), `TimetableSubstitution` with staff notification, `TimetableRevision` snapshots & publishing, and portal views. |
| **8** | Homework, Assignments & Learning Materials | **Done** | Implemented class/section/subject assignments, `allowResubmission` resubmission flow, teacher grading/feedback, LMS repository, and `allowDownload` controls across Admin, Teacher, Student, and Parent portals. |
| **9** | Examinations, Assessments & Report Cards | **Done** | Implemented exam scheduling, IA/Exam weightage (`school-grading.ts`), `showRankOnReportCard` policy gating, draft-to-published marks workflow, PDF report cards (`report-card-pdf.service.ts`), and audit logging. |
| **10** | Fees & School Finance | **Done** | Implemented instalments (`instalmentsJson`), daily overdue late-fee engine (`school-finance-rules.ts`), cash/cheque/UPI/bank payment modes, part payments, permission-gated receipt cancellation/reprints, and finance reports (`/admin/fees`). |
| **11** | Parent & Student Communication | **Partial** | Notices, targeted announcements, emergency acknowledgements, email, and PTM scheduling/booking (`/admin/communication`, `/parent/notices`) are complete; live WhatsApp Business Cloud gateway dispatch is not wired (preference flags only). |
| **12** | Library Management | **Partial** | Relational schema (`library_books`, `library_book_copies`, `library_issues`, `library_reservations`, `library_policies`), RBAC, circulation reports, and `/admin/library` + `/student/library` portals are complete; **26 legacy `ApprovalRequest` library blobs (`9 LIBRARY_BOOK`, `17 LIBRARY_ISSUE`) remain unmigrated in live DB**. |
| **13** | Transport Management | **Partial** | Normalized tables (`transport_vehicles`, `transport_routes`, `transport_route_stops`, `transport_maintenance_logs`), 30-day expiry alerts, and printable route rosters are complete (`/admin/transport`); **1 existing `transport_allocations` row still has `NULL` normalized FK IDs and live GPS feed requires a provider**. |
| **14** | Inventory, Assets & Procurement | **Done** | Implemented categories, suppliers, stock ledger movements (`INWARD`, `ISSUE`, `RETURN`, `ADJUSTMENT`, `TRANSFER`), min-stock alerts, purchase requests, POs, atomic GRN receiving, fixed-asset register, and maintenance logs (`/admin/inventory`). |
| **15** | Hostel & Student Welfare (Optional) | **Partial** | Hostel management and restricted Student Welfare (`student_health_incidents`, `student_discipline_records` under `/admin/welfare` & teacher view with confidential redaction) are complete; Parent Portal lacks a dedicated `/parent/welfare` tab for `sharedWithParent` items. |
| **16** | Certificates & Student Lifecycle | **Done** | Implemented student certificates (`/admin/certificates`, `/student/certificates`), public verification (`/admin/certificates/verify`), academic promotions, and multi-module clearance withdrawal + TC issuance (`/api/admin/students/[id]/withdrawal`). |
| **17** | Dashboards, Reports & Analytics | **Partial** | Principal/VP executive monitor, at-risk student indicators, CSV exports with formula-injection sanitization, and RBAC export guards are complete (`/admin`, `/admin/reports`); reports use CSV + browser Print/PDF rather than native `.xlsx`/`.pdf` downloads across every tab. |
| **18** | Settings, Support & Audit | **Partial** | School branding, policies, RBAC matrix, helpdesk queries, audit logs, and bulk CSV/PDF imports are live; automated backup/restore execution UI and scheduled retention-purging workers are not implemented. |
| **19** | Portal Requirements (Admin, Teacher, Parent, Student) | **Done** | All four role-scoped portals (`/admin`, `/campus/[slug]/teacher`, `/parent`, `/student`) enforce role authorization, school-mode UI filtering (`collegeOnly`), and `GuardianLink` child isolation. |
| **20** | Technical, Security & Quality Requirements | **Partial** | Multi-tenant `institutionId` isolation, PostgreSQL RLS, server-side RBAC, transactional finance/library/GRN flows, and `Phase 1–8` automated tests are implemented; malware scanning on uploaded files and non-Super-Admin MFA are not wired. |
| **21** | Recommended Implementation Order | **Done** | Followed sequentially from Foundation (Phase 1) through Lifecycle/Operations/Welfare/Verification (Phases 2–8). |
| **22** | Acceptance Checklist | **Partial** | RBAC, tenant isolation, seat capacity, timetable conflicts, fee/grade math, export guards, and build pass verified tests; full browser E2E walkthrough and legacy Library/Transport data backfill remain pending. |
| **23** | Decisions to Confirm Before Development | **Partial** | Configurable defaults (CBSE grading, single/multi-division flags, instalment/late-fee rules, notification toggles) are implemented via `SchoolPolicy`, while commercial/provider decisions remain open (see Section 6). |

---

## 2. Phase-Wise Changes (Phases 1 to 8)

All changes below are verified from `git status --short`, `prisma/schema.prisma`, `prisma/migrations/20261215_*`, and `prisma/migrations/20261216_*`.

### Phase 1 — School Roles, Permissions, Holidays & Policies
- **Migration:** `prisma/migrations/20261215_phase1_school_roles_policies_holidays/migration.sql` (+ `rollback.sql`)
- **Roles & Permissions Added (`Permission` table & `lib/security/rbac.ts`, `lib/security/permission-catalog.ts`):**
  - Roles normalized/configured: `PRINCIPAL`, `VICE_PRINCIPAL`, `ADMISSIONS_OFFICER`, `LIBRARIAN`, `INVENTORY_STAFF`, `TRANSPORT_OFFICER`, `HOSTEL_WARDEN`, `ACCOUNTANT`, `TEACHER`, `STAFF`.
  - **19 Permissions seeded into PostgreSQL `"Permission"`:** `staff:read`, `academics:read`, `academics:write`, `policies:read`, `policies:write`, `attendance:read`, `attendance:write`, `timetable:read`, `timetable:write`, `exams:read`, `exams:write`, `approvals:manage`, `reports:academic`, `library:read`, `library:write`, `inventory:read`, `inventory:write`, `welfare:read`, `welfare:write`.
- **New/Modified Files:**
  - `components/admin/AcademicHolidaysPanel.tsx`, `components/admin/SchoolPoliciesSettings.tsx`, `lib/security/admin-page-auth-rules.ts`
  - APIs: `app/api/admin/academics/holidays/route.ts`, `app/api/admin/settings/policies/route.ts`, `app/api/admin/academics/grading-scales/route.ts`
  - Pages updated: `app/admin/settings/page.tsx`, `app/admin/academics/academic-years/page.tsx`
  - Test: `tests/phase1-school-rbac-policies.test.ts`

### Phase 2 — Admissions Enquiries, Assessment Stage, Student Documents & Withdrawal/TC
- **Migration:** `prisma/migrations/20261215_phase2_enquiries_documents_withdrawal/migration.sql` (+ `rollback.sql`)
- **New/Modified Files:**
  - `components/admin/AdmissionEnquiriesPanel.tsx`, `components/admin/StudentDocumentsAndExitPanel.tsx`
  - `lib/services/institution-admin.service.ts` (enquiries, assessment updates, atomic `Section.maxCapacity` enforcement in `convertAdmissionApplicationToStudent`, document verification, multi-module withdrawal & TC)
  - `lib/services/portal-file-storage.ts`, `lib/services/student-profile-update.ts`
  - APIs: `app/api/admin/admissions/enquiries/route.ts`, `app/api/admin/admissions/route.ts`, `app/api/admin/students/[id]/documents/route.ts`, `app/api/admin/students/[id]/withdrawal/route.ts`, `app/api/shared/files/route.ts`
  - Pages updated: `app/admin/admissions/page.tsx`, `app/admin/students/page.tsx`
  - Test: `tests/phase2-admissions-students-lifecycle.test.ts`

### Phase 3 — Daily Operations (Timetable Substitutions/Revisions, Attendance, LMS, Homework, PTM)
- **Migration:** `prisma/migrations/20261215_phase3_operations_substitutions_ptm/migration.sql` (+ `rollback.sql`)
- **New/Modified Files:**
  - `lib/academics/timetable-conflicts.ts`, `lib/services/attendance-calculator.ts`, `lib/services/attendance-calendar-context.ts`, `lib/services/notification.service.ts`, `lib/services/teacher.service.ts`
  - `components/admin/TimetableOperationsPanels.tsx`, `components/admin/FacultyAttendancePanel.tsx`, `components/admin/CommunicationOperationsTabs.tsx`
  - APIs: `app/api/admin/academics/periods/route.ts`, `app/api/admin/timetable/route.ts`, `app/api/admin/timetable/substitutions/route.ts`, `app/api/admin/timetable/revisions/route.ts`, `app/api/admin/attendance/alerts/route.ts`, `app/api/admin/attendance/faculty/route.ts`, `app/api/admin/attendance/thresholds/route.ts`, `app/api/admin/communication/route.ts`, `app/api/admin/communication/ptm/route.ts`, `app/api/shared/notifications/route.ts`
  - Teacher/Student UIs updated: `app/admin/timetable/page.tsx`, `app/admin/attendance/page.tsx`, `app/admin/communication/page.tsx`, `app/campus/[slug]/teacher/assignments/assignments-client.tsx`, `app/campus/[slug]/teacher/lms/lms-client.tsx`, `app/campus/[slug]/teacher/timetable/timetable-client.tsx`, `app/campus/[slug]/teacher/hod/faculty-attendance/faculty-attendance-client.tsx`, `app/student/lms/page.tsx`
  - Tests: `tests/phase3-daily-school-operations.test.ts`, `tests/phase3-stage-a-regression.test.ts`

### Phase 4 — Portals, School Grading & Reports Isolation
- **New/Modified Files:**
  - `lib/academics/school-grading.ts`, `lib/services/section-results.service.ts`, `lib/services/report-card-pdf.service.ts`
  - `components/layout/Sidebar.tsx`, `components/layout/PortalLayout.tsx`, `components/layout/PortalBrandingProvider.tsx`, `lib/portal-branding.ts`
  - New Parent/Student UI & APIs: `app/parent/examinations/page.tsx`, `app/parent/homework/page.tsx`, `app/parent/study-materials/page.tsx`, `app/parent/notices/page.tsx`, `app/api/parent/notices-ptm/route.ts`, `app/student/certificates/page.tsx`, `app/api/student/certificates/route.ts`
  - Result/Marks APIs: `app/api/admin/academics/report-cards/route.ts`, `app/api/admin/results/route.ts`
  - Test: `tests/phase4-portals-grading-reports.test.ts`

### Phase 5 — School Finance Enhancements
- **Migration:** `prisma/migrations/20261215_phase5_school_finance_enhancements/migration.sql` (+ `rollback.sql`)
- **New/Modified Files:**
  - `lib/fees/school-finance-rules.ts` (`buildInstalmentInvoiceDrafts`, `calculateOverdueLateFee`)
  - `components/admin/SchoolFinanceOperationsPanel.tsx`
  - APIs: `app/api/admin/fees/route.ts`, `app/api/admin/fees/operations/route.ts` (late-fee accrual, receipt cancellation & tracked reprint, reminders)
  - UI updated: `app/admin/fees/page.tsx`
  - Test: `tests/phase5-school-finance.test.ts`

### Phase 6 — Library Management (Relational Schema & Portals)
- **Migration:** `prisma/migrations/20261216_phase6_library_relational_schema/migration.sql` (+ `rollback.sql`)
- **Roles & Permissions Enforced:** `LIBRARIAN` (`library:read`, `library:write`, `reports:academic`), `PRINCIPAL` / `VICE_PRINCIPAL` (`library:read`), student/teacher member self-service endpoints.
- **New/Modified Files:**
  - `lib/services/library.service.ts` (rewritten onto `LibraryPolicy`, `LibraryBook`, `LibraryBookCopy`, `LibraryIssue`, `LibraryReservation` with `$transaction` row locks, overdue fines, reservations, lost/damaged handling)
  - `components/library/MemberLibraryPortal.tsx`
  - UI Pages: `app/admin/library/page.tsx`, `app/student/library/page.tsx`, `app/campus/[slug]/teacher/library/page.tsx`, plus circulation/overdue report tab in `app/admin/reports/page.tsx`
  - APIs: `app/api/admin/library/route.ts`, `app/api/student/library/route.ts`, `app/api/admin/reports/route.ts`
  - Test: `tests/phase6-library.test.ts`

### Phase 7 — Inventory, Assets, Procurement & Transport Normalization
- **Migration:** `prisma/migrations/20261216_phase7_inventory_and_transport_normalization/migration.sql` (+ `rollback.sql`)
- **Roles & Permissions Enforced:** `INVENTORY_STAFF` (`inventory:read`, `inventory:write`), `TRANSPORT_OFFICER` (`transport:read`, `transport:write`), plus Admin/Principal read access.
- **New/Modified Files:**
  - `lib/services/inventory.service.ts`, `lib/services/transport.service.ts`
  - APIs: `app/api/admin/inventory/route.ts` (and sub-routes under `app/api/admin/inventory/*`), `app/api/admin/transport/route.ts`
  - Pages: `app/admin/inventory/page.tsx`, updated `app/admin/transport/page.tsx` (expiry alerts & printable route rosters), sidebar wiring in `components/layout/AdminSidebar.tsx`
  - Test: `tests/phase7-inventory-transport.test.ts`

### Phase 8 — Student Welfare, Principal Analytics & Verification Suite
- **Migration:** `prisma/migrations/20261216_phase8_student_welfare_health_discipline/migration.sql` (+ `rollback.sql`)
- **Permissions Enforced:** `welfare:read`, `welfare:write` (`PRINCIPAL`, `VICE_PRINCIPAL`, `ADMIN`); `reports:academic` (`PRINCIPAL`, `VICE_PRINCIPAL`, `ADMIN`, `LIBRARIAN`).
- **New/Modified Files:**
  - `lib/services/welfare.service.ts`, `lib/services/executive-analytics.service.ts`, `lib/security/export-guard.ts`
  - APIs: `app/api/admin/welfare/route.ts`, `app/api/teacher/welfare/route.ts`, updated `app/api/admin/reports/route.ts` (`type=academics`, `type=executive`)
  - Pages & UI: `components/welfare/WelfareManagementClient.tsx`, `app/admin/welfare/page.tsx`, `app/campus/[slug]/teacher/welfare/page.tsx`, updated `components/admin/AdminDashboard.tsx` (Principal/VP Executive & At-Risk Monitor), updated `app/admin/reports/page.tsx` (Executive & At-Risk tab + guarded CSV/Print exports), updated `lib/security/rbac.ts`, `components/layout/AdminSidebar.tsx`, `app/campus/[slug]/teacher/teacher-portal-shell.tsx`
  - Test: `tests/phase8-welfare-analytics-verification.test.ts`

---

## 3. Database Audit (Live PostgreSQL Read-Only Verification)

Verified directly against live Supabase PostgreSQL (`information_schema.columns`, `pg_tables`, `pg_policies`, and `SELECT` counts). **Every table created in Phases 1–8 exists with Row Level Security (`rowsecurity = true`) and dual isolation policies (`tenant_isolation_erp_user`, `super_admin_platform_all`).**

### A. Phase-by-Phase Table & Column Verification

| Phase | Migration Applied? | New Tables & Live Columns | Altered Tables & Live Columns |
| :--- | :--- | :--- | :--- |
| **Phase 1** | **Yes** | `academic_holidays` (12 cols: `id`, `institutionId`, `academicYearId`, `divisionId`, `title`, `date`, `endDate`, `holidayType`, `description`, `isRecurringAnnual`, `createdAt`, `updatedAt`); `school_policies` (27 cols: `id`, `institutionId`, `divisionId`, `attendanceMode`, `workingDaysJson`, `lateArrivalGraceMinutes`, `halfDayCutoffTime`, `autoNotifyLowAttendance`, `gradingPattern`, `showRankOnReportCard`, `minPassPercentage`, `iaWeightage`, `examWeightage`, `feeGraceDays`, `lateFeePerDay`, `allowPartialFeePayment`, `promotionMinAttendance`, `promotionMinPassPct`, `autoPromoteWithGrace`, `notifyOnAbsence`, `notifyOnFeeDue`, `notifyOnResultPublish`, `enableSmsNotifications`, `enableWhatsappNotifications`, `enableEmailNotifications`, `createdAt`, `updatedAt`) | `"Permission"`: **19/19** Phase 1 permissions seeded (**33** total rows in `"Permission"`). |
| **Phase 2** | **Yes** | `admission_enquiries` (20 cols: `id`, `institutionId`, `academicYearId`, `divisionId`, `enquiryNumber`, `studentName`, `parentName`, `phone`, `email`, `classAppliedFor`, `courseId`, `source`, `followUpDate`, `assignedStaffUserId`, `assignedStaffName`, `status`, `notes`, `convertedApplicationId`, `createdAt`, `updatedAt`) | `admission_applications` (6/6: `assessmentDate`, `assessmentScore`, `assessmentStatus`, `assessmentRemarks`, `interviewerName`, `preferredSectionId`); `students` (5/5: `medicalConditions`, `allergies`, `doctorName`, `doctorPhone`, `authorisedPickupJson`); `student_documents` (7/7: `institutionId` [text], `verificationStatus`, `expiryDate`, `reminderDate`, `verifiedByUserId`, `verifiedAt`, `remarks`). |
| **Phase 3** | **Yes** | `timetable_substitutions` (13 cols); `timetable_revisions` (13 cols); `parent_teacher_meetings` (18 cols) | `lms_course_materials` (`allowDownload`); `assignments` (`allowResubmission`); `notifications` (`isEmergency`, `requiresAcknowledgement`); `notification_recipients` (`acknowledgedAt`, `acknowledgementNote`). All verified present. |
| **Phase 5** | **Yes** | *(Column-only migration)* | `fee_invoices` (4/4: `instalmentNumber`, `instalmentLabel`, `lateFeeApplied`, `lateFeeCalculatedAt`); `fee_receipts` (7/7: `status`, `cancelledAt`, `cancelledByUserId`, `cancellationReason`, `reprintCount`, `lastReprintedAt`, `lastReprintedByUserId`). |
| **Phase 6** | **Yes** | `library_policies` (17 cols), `library_books` (21 cols), `library_book_copies` (13 cols), `library_issues` (24 cols), `library_reservations` (17 cols) | — |
| **Phase 7** | **Yes** | `inventory_categories` (8 cols), `inventory_suppliers` (12 cols), `inventory_items` (17 cols), `inventory_stock_movements` (16 cols), `purchase_requests` (17 cols), `purchase_orders` (14 cols), `purchase_order_items` (9 cols), `goods_receipt_notes` (11 cols), `fixed_assets` (20 cols), `asset_maintenance_logs` (13 cols), `transport_vehicles` (22 cols), `transport_routes` (15 cols), `transport_route_stops` (9 cols), `transport_maintenance_logs` (14 cols) | `transport_allocations` (`routeId` [uuid], `vehicleId` [uuid], `stopId` [uuid]; `pickupTime` & `dropTime` also present). |
| **Phase 8** | **Yes** | `student_health_incidents` (22 cols), `student_discipline_records` (25 cols) | — |

### B. Missing Tables / Columns / Permissions & Data Migration Audit
- **Missing schema objects:** **None.** All 27 new tables, all altered columns, all 54 RLS policies (2 policies × 27 tables), and all 19 Phase 1 permissions exist in live Supabase.
- **`student_documents` backfill:** Verified **2 total rows, 0 rows with `NULL institutionId`** (backfill from `students` succeeded).
- **Existing Library Data Migration Status — WARNING (`NOT BACKFILLED`):**
  - Live `approval_requests` still holds **9 `LIBRARY_BOOK`** and **17 `LIBRARY_ISSUE`** legacy JSON blob records (`institutionId: "inst-alpha-942519"`).
  - Live `library_books`, `library_book_copies`, `library_issues`, and `library_reservations` currently contain **0 rows**. `library.service.ts` reads only from the new relational tables, so those 26 legacy test/seed records are invisible in `/admin/library` until a one-time backfill script copies them over.
- **Existing Transport Data Migration Status — WARNING (`PARTIALLY BACKFILLED`):**
  - Live `"PlatformSetting"` has **0** `transport_%` keys (the lazy helper `ensureLegacyTransportMigrated()` targets `PlatformSetting`).
  - Live `transport_vehicles`, `transport_routes`, and `transport_route_stops` have **0 rows**, while `transport_allocations` contains **1 existing row** (`institutionId: "inst_apex"`, `studentId: "student_john_doe"`, `routeName: "Route 12: Whitefield to Campus Express"`, `vehicleNumber: "KA-01-F-4921"`) whose Phase 7 columns `routeId`, `vehicleId`, `stopId` remain **`NULL`**.

---

## 4. UI Testing Guide (Role-by-Role + Negative Checks)

### A. Admin (`ADMIN` / `INSTITUTION_ADMIN`)
1. **School Setup, Policies & Academic Holidays**
   - **URLs:** `/admin/settings` and `/admin/academics/academic-years`
   - **Steps:** Configure attendance mode (`DAILY`/`PERIOD_WISE`), working days, grace minutes, grading pattern (`PERCENTAGE_GRADE` / `CBSE`), promotion thresholds (`75%` attendance, `33%` pass), fee late fine per day, and notification toggles; then create a holiday on Academic Years.
   - **Expected:** Settings persist on reload; holiday appears in attendance calendar and is excluded by `attendance-calculator.ts`.
2. **Enquiries to Admission & Seat Capacity**
   - **URL:** `/admin/admissions`
   - **Steps:** Create an enquiry in the Enquiries tab -> Convert to Application -> Schedule assessment & record score -> Attempt approval/conversion into a full Section (`enrolled >= maxCapacity`), then convert into a section with free seats.
   - **Expected:** Full section rejects conversion (`409 Seat capacity reached`); valid section creates student & admission number without duplicates.
3. **Student Documents, Withdrawal & TC**
   - **URL:** `/admin/students`
   - **Steps:** Open a student -> Upload/verify a document with an expiry date -> Initiate Withdrawal/Transfer -> Resolve dues clearance checklist -> Confirm withdrawal and generate TC number.
   - **Expected:** Document displays `VERIFIED` badge + expiry reminder; student transitions to `WITHDRAWN`/`TRANSFERRED` with TC number logged.
4. **Substitutions & Timetable Revisions**
   - **URL:** `/admin/timetable`
   - **Steps:** Assign an overlapping teacher/room slot (negative check) -> Create a valid substitution for an absent teacher -> Click Save Draft / Publish Revision.
   - **Expected:** Double-booked slot is rejected; substitution saves & creates notification; versioned revision publishes cleanly.
5. **Fees (Instalments, Late Fine, Receipt Cancel & Reprint)**
   - **URL:** `/admin/fees`
   - **Steps:** Generate fee invoices using an instalment schedule -> Trigger/apply overdue late-fee calculation -> Collect payment & issue receipt -> Reprint receipt (`reprintCount` increments) -> Cancel a receipt with a mandatory reason.
   - **Expected:** Instalments sum cleanly; late fees obey `graceDays` & max cap; cancelled receipt updates status + audit trail without deleting payment history.
6. **Library, Inventory, Transport, Welfare & Reports**
   - **URLs:** `/admin/library`, `/admin/inventory`, `/admin/transport`, `/admin/welfare`, `/admin/reports`
   - **Steps:** Add book copies (ISBN + accession number/barcode) and issue/return; receive stock via GRN and log asset maintenance; add vehicle with expiry dates within 30 days, add route/stops, print route roster; log health incident (`sharedWithParent = false`) and confidential counselling note; open Reports across Finance, Expenses, Library Circulation, and Executive & At-Risk tabs and click Export CSV / Print.
   - **Expected:** Expiry banner highlights `<30` day documents; confidential notes show only in Welfare (`WELFARE_READ`); exported CSV prefixes leading `=`, `+`, `-`, `@` with `'`.

### B. Principal / Vice Principal (`PRINCIPAL` / `VICE_PRINCIPAL`)
- **Executive Dashboard & At-Risk Students**
  - **URLs:** `/admin` and `/admin/reports?type=academics`
  - **Steps:** Sign in as Principal/VP -> View the **Principal / VP Executive School Health & At-Risk Monitor** card on `/admin` -> Click **Academic Reports** -> Inspect At-Risk Students table and click **Export At-Risk CSV**.
  - **Expected:** Displays active at-risk counts (`CRITICAL`/`HIGH`/`WATCH`) computed against `SchoolPolicy` (`promotionMinAttendance`, `minPassPercentage`), overdue fee balances, library overdue loans, low stock, fleet alerts, and open welfare counts.

### C. Librarian (`LIBRARIAN`)
- **Issue, Return, Renew, Reservation & Fines**
  - **URLs:** `/admin/library` and `/admin/reports?type=library`
  - **Steps:** Update `LibraryPolicy` (borrowing limits & daily overdue fine) -> Issue available copy via barcode/accession lookup -> Renew loan (within `maxRenewals`) -> Place reservation on borrowed title -> Return late/damaged copy and settle/waive fine -> View overdue list in Reports.
  - **Expected:** Student borrowing limit is enforced; returning a reserved book alerts/queues next hold; fine is computed accurately after grace days.

### D. Inventory Staff (`INVENTORY_STAFF`)
- **Stock In, Issue & Purchase Orders**
  - **URL:** `/admin/inventory`
  - **Steps:** Create Category, Supplier & Item (`minStockLevel = 10`) -> Create Purchase Request & Purchase Order -> Record Goods Receipt Note (GRN) -> Issue stock to a department below minimum level.
  - **Expected:** GRN increments `currentStock` & sets PO `RECEIVED` atomically; issuing below `minStockLevel` triggers low-stock alert badge.

### E. Teacher (Subject Teacher, Class Teacher, HOD)
- **Timetable, Substitutions, Homework, Study Materials & Welfare**
  - **URLs (`[slug]` = school slug):**
    - `/campus/[slug]/teacher/timetable` (Timetable & Substitutions)
    - `/campus/[slug]/teacher/assignments` (Homework creation, allow resubmission toggle, review/feedback)
    - `/campus/[slug]/teacher/lms` (Study materials upload & `allowDownload` toggle)
    - `/campus/[slug]/teacher/welfare` (Homeroom / referral welfare log)
    - `/campus/[slug]/teacher/hod/faculty-attendance` (HOD faculty view)
  - **Steps:** View weekly timetable & substitution alerts; create homework with `allowResubmission = true` and grade a student resubmission; toggle `allowDownload = false` on a study material; open Welfare and view an existing mental-wellbeing/safeguarding case.
  - **Expected:** Teacher sees only school/assigned scope; `confidentialNotes` & `counsellingNotes` fields are `null` / masked.

### F. Parent (`PARENT`)
- **Homework, Study Materials, Exam Schedule, Notices & PTM Booking**
  - **URLs:** `/parent/homework`, `/parent/study-materials`, `/parent/examinations`, `/parent/notices`, `/parent/fees`, `/parent/results`
  - **Steps:** Sign in with verified `GuardianLink` parent account -> Inspect linked child selector -> View homework & study materials -> View published exam schedule -> Acknowledge an emergency announcement and request/book a PTM slot on `/parent/notices`.
  - **Expected:** Shows **only** verified linked children; unacknowledged emergency banners track acknowledgement timestamps; `/student/examinations` nav remains hidden where parent-restricted (`Sidebar.tsx`).

### G. Student (`STUDENT`)
- **Certificates, Library & School-Mode Hidden Items**
  - **URLs:** `/student/certificates`, `/student/library`, `/student/lms`, `/student/dashboard`
  - **Steps:** Sign in as student of a `SCHOOL` institution -> Check left sidebar (`Internal Assessment` `/student/assessments` and `Mentoring & Log Book` `/student/mentoring` must be absent) -> Submit/download eligible certificate request -> Search library & reserve an issued book -> Attempt downloading an LMS file marked `allowDownload = false`.
  - **Expected:** College-only items are hidden in `SCHOOL` mode; non-downloadable materials block download; library portal respects `allowSelfReservation`.

### H. Negative Security Checks (RBAC & Tenant Isolation)
1. **Departmental RBAC Isolation:** Sign in as `LIBRARIAN` -> Navigate to `/admin/fees`, `/admin/welfare`, `/admin/inventory` -> Must return unauthorized/redirect to `/admin/library`. Sign in as `INVENTORY_STAFF` -> Navigate to `/admin/welfare` or export Finance CSV -> Blocked (`403 Forbidden`).
2. **Cross-Tenant Isolation:** Attempt via API (`studentId`, `bookId`, `inventoryItemId`, `welfareId`) owned by School B while signed into School A -> Must reject with `404` / `403` and return zero rows across tenants.
3. **Parent & Welfare Privacy Isolation:** Attempt `/api/parent/*` for an unlinked or another school's `studentId` -> Rejected by `authorizeStudentOrParentAccess`; unshared welfare records (`sharedWithParent = false`) never appear to parents, and `confidentialNotes` stay stripped even when `sharedWithParent = true`.

---

## 5. Test Results Run vs Remaining Gaps

### Already Run & Verified (`HEAD` after final Phase 8 edits)
- **Prisma Validate & Client Generate (`.\node_modules\.bin\prisma.cmd validate && generate`):** **Passed** (`v7.10.1`).
- **TypeScript Compiler (`.\node_modules\.bin\tsc.cmd --noEmit`):** **Passed (`exit 0`, 0 errors)**.
- **Phase 1–8 Unit & Regression Tests (`node --conditions=react-server --test --import tsx`):** **50 / 50 Passed (0 failed, `exit 0`)** across:
  - `tests/phase1-school-rbac-policies.test.ts` (5/5)
  - `tests/phase2-admissions-students-lifecycle.test.ts` (6/6)
  - `tests/phase3-daily-school-operations.test.ts` (6/6)
  - `tests/phase3-stage-a-regression.test.ts`
  - `tests/phase4-portals-grading-reports.test.ts`
  - `tests/phase5-school-finance.test.ts`
  - `tests/phase6-library.test.ts` (5/5)
  - `tests/phase7-inventory-transport.test.ts` (5/5)
  - `tests/phase8-welfare-analytics-verification.test.ts` (9/9)
- **Production Next.js Build (`npm run build` — `prisma generate && next build --webpack`):** **Passed (`exit 0`, 369 routes compiled cleanly)**.
- **Targeted ESLint (`eslint` on all 9 Phase 8 files):** **Passed (`exit 0`, 0 errors, 26 warnings)**.
- **Older Repo Test Checks Observed:**
  - `tests/phase3-stage-b-regression.test.ts`: 2 pre-existing unrelated failures (test 27 gate-management `500 !== 200`; test 29 email batching `0 !== 1`).
  - `npm test` (`tsx tests/run-tests.ts`): fails without `--conditions=react-server` due to `import "server-only"` in `lib/auth/support-access.ts`.
  - Full-repo `npm run lint` (`eslint` without path scoping): timed out at >180s across the entire repository tree.

### Still Not Tested
1. **End-to-End Browser UI Walkthrough (Playwright/Manual):** Interactive browser testing against live Supabase across all 7 roles (Principal, Admin, Librarian, Inventory Staff, Teacher, Parent, Student) has not yet been executed post-Phase 8 migration.
2. **Live Integration (`tests/run-tests.ts` with `--conditions=react-server`):** Not re-executed against the live Supabase database in seeded state.
3. **Post-Backfill Library & Transport UI Reads:** Pending backfill of legacy `approval_requests` library rows and `transport_allocations` route/vehicle FK linkage.

---

## 6. Known Gaps & Open Decisions

1. **Legacy Library & Transport Data Backfill (Immediate Data Task):**
   - `approval_requests` contains **9 `LIBRARY_BOOK`** and **17 `LIBRARY_ISSUE`** records in `inst-alpha-942519` that are not yet copied into `library_books` / `library_book_copies` / `library_issues`.
   - `transport_allocations` has **1 row** (`inst_apex`, `student_john_doe`, `KA-01-F-4921`) with `routeId = NULL`, `vehicleId = NULL`, `stopId = NULL`. A one-time idempotent backfill script is recommended if you need those demo/legacy records visible in the normalized UI.
2. **Parent Portal Welfare View (`/parent/welfare`):**
   - Backend sanitization (`sanitizeHealthIncidentForViewer`, `sanitizeDisciplineRecordForViewer` with `sharedWithParent` & `parentVisibleSummary`) is built and unit-tested, but a dedicated `/parent/welfare` tab has not been added to the Parent Portal sidebar yet.
3. **Native Binary Excel/PDF Report Exports:**
   - Operational reports in `/admin/reports` implement RBAC-guarded, formula-safe CSV downloads + Print-to-PDF (`window.print()`). Dedicated server-generated `.xlsx` / `.pdf` streams for non-report-card operational tabs remain optional enhancements.
4. **PDF Section 20 & 23 Product / Infra Confirmations Needed:**
   - **External Messaging Providers:** WhatsApp Business Cloud API & SMS (`Fast2SMS`/DLT) live keys per school.
   - **Optional Paid Add-ons:** GPS live vehicle tracking webhook provider; file upload AV/malware scanning hook; non-Super-Admin MFA policy; automated database backup/retention policy schedules.
   - **School-Specific Launch Defaults:** Curriculum/board profiles beyond default CBSE percentage/grade bands, hostel billing policy for day-schools vs residential schools, and multi-campus vs single-campus launch tiering.
