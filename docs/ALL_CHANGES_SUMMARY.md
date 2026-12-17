# Summary of All Project Changes

This document lists everything added, changed, removed, or fixed across the **Teacher Portal** updates, **School ERP Phases 1 to 8**, and the **post-test database and code fixes**, written in simple non-technical terms.

---

## 1. New Pages and Features

| Page Name | URL | Who Can Use It | What It Does |
| :--- | :--- | :--- | :--- |
| **Teacher Settings** | `/campus/[slug]/teacher/settings` | Teacher, Class Teacher, HoD | Lets teachers manage their portal preferences and profile link. |
| **Teacher Library** | `/campus/[slug]/teacher/library` | Teacher, Class Teacher, HoD | Lets teachers search library books, borrow/reserve copies, and view loans. |
| **Teacher Welfare** | `/campus/[slug]/teacher/welfare` | Teacher, Class Teacher, HoD | Lets teachers log and review student health visits and behaviour referrals (private admin/counselling notes stay hidden). |
| **Admin Library** | `/admin/library` | Admin, Principal, Vice Principal, Librarian | Manages library rules, book catalogue, barcode/accession copies, issues, renewals, reservations, and late fines. |
| **Admin Inventory & Assets** | `/admin/inventory` | Admin, Principal, Vice Principal, Inventory Staff | Manages stock items, suppliers, purchase requests/orders, goods receipts, low-stock alerts, and fixed assets. |
| **Admin Student Welfare** | `/admin/welfare` | Admin, Principal, Vice Principal | Records student health incidents, infirmary visits, and confidential counselling/discipline cases. |
| **Student Library** | `/student/library` | Student | Lets students search the catalogue, view their borrowed books/fines, and reserve issued books. |
| **Student Certificates** | `/student/certificates` | Student | Lets students view eligible certificates and submit certificate requests. |
| **Parent Homework** | `/parent/homework` | Parent | Shows the linked child's homework and submission status. |
| **Parent Study Materials** | `/parent/study-materials` | Parent | Shows the linked child's study notes and respects download permissions. |
| **Parent Exam Schedule** | `/parent/examinations` | Parent | Shows the linked child's upcoming exam schedule. |
| **Parent Notices & PTM** | `/parent/notices` | Parent | Shows circulars and emergency alerts (with acknowledgement button) and lets parents book PTM slots. |

---

## 2. Changed Existing Pages

| Page | What Changed |
| :--- | :--- |
| **Admin Dashboard** (`/admin`) | Added the **Principal / VP Executive School Health & At-Risk Monitor** card showing at-risk students, overdue fees, library overdues, low stock, fleet alerts, and welfare counts. |
| **Roles & Permissions** (`/admin/roles-permissions`) | Added support for the new school roles (`Principal`, `Vice Principal`, `Librarian`, `Inventory Staff`) and the 19 new permissions. |
| **Settings** (`/admin/settings`) | Added **School Policies** settings (attendance mode, working days, grace minutes, grading pattern, rank toggle, pass %, late fee rules, promotion rules, notification toggles). |
| **Academic Years** (`/admin/academics/academic-years`) | Added the **Academic Holidays** panel to add and manage holidays (excluded from attendance counts). |
| **Admissions** (`/admin/admissions`) | Added **Admission Enquiries**, interview/assessment tracking, atomic seat-capacity checks on section conversion, and lifecycle emails. |
| **Students** (`/admin/students`) | Added student health/pickup details, document upload with expiry & verification badge, and a multi-step withdrawal + Transfer Certificate (TC) flow. |
| **Staff** (`/admin/staff`) | Updated role options and permission assignment for new school staff roles. |
| **Timetable** (`/admin/timetable`) | Added period timings, teacher/room/class overlap conflict checks, **Daily Substitutions**, and **Publish & Revisions** version history. |
| **Attendance** (`/admin/attendance`) | Added attendance thresholds, low-attendance report (excluding holidays), low-attendance alerts, and **Faculty Attendance & Regularisation**. |
| **Communication** (`/admin/communication`) | Added **Emergency Alerts** with read/acknowledgement tracking, **Delivery Logs**, and **PTM Slot** management with overlap conflict checks. |
| **Results** (`/admin/results`) | Added grading scale support and **Publish** workflow so students see results only after Admin/Principal publication. |
| **Fees** (`/admin/fees`) | Added multi-term instalment plans, daily overdue late-fee calculation, receipt reprint counting, and receipt cancellation with audit trail. |
| **Transport** (`/admin/transport`) | Switched to normalized vehicles/routes/stops, added 30-day document expiry alert banners, and added printable route rosters with CSV export. |
| **Reports** (`/admin/reports`) | Added **Library Circulation**, **Executive & At-Risk Students**, and guarded CSV exports (blocks spreadsheet formula injection). |
| **Admin Login** (`/admin/login`) | Updated landing-route redirect logic for the new staff roles (`Librarian` -> Library, `Inventory Staff` -> Inventory, etc.). |
| **Teacher Portal Pages** (`/campus/[slug]/teacher/*`) | Removed heavy loading overlays, added `Suspense` wrappers for Next.js 16 compatibility, added teacher profile photo upload & activity log, added resubmission toggle on assignments, added download toggle on study materials, and updated timetable/faculty attendance views. |
| **Student LMS** (`/student/lms`) | Enforced the `allowDownload` setting so materials with downloads disabled cannot be downloaded. |
| **Student & Parent Menus** | Hid college-only items (`Internal Assessment`, `Mentoring & Log Book`) for schools, and added Parent links (`Homework`, `Study Materials`, `Exam Schedule`, `Notices & PTM`). |

---

## 3. New and Changed API Routes

### New API Routes
| Route | What It Does |
| :--- | :--- |
| `/api/campus/[slug]/teacher/branding` | Loads campus logo and theme colours for the teacher portal. |
| `/api/campus/[slug]/teacher/profile/photo` | Uploads and saves a teacher's profile photo. |
| `/api/admin/settings/policies` | Reads and saves school-wide attendance, grading, fee, and notification policies. |
| `/api/admin/academics/holidays` | Creates, lists, and deletes academic holidays. |
| `/api/admin/academics/periods` | Manages daily bell/period schedules and breaks. |
| `/api/admin/academics/grading-scales` | Manages custom grade bands and pass percentages. |
| `/api/admin/admissions/enquiries` | Creates, updates, and converts admission enquiries into applications. |
| `/api/admin/students/[id]/documents` | Uploads, verifies, and checks expiry of student documents. |
| `/api/admin/students/[id]/withdrawal` | Runs dues clearance, marks student withdrawn/transferred, and issues a TC number. |
| `/api/admin/timetable/substitutions` | Assigns substitute teachers for absent staff and notifies them. |
| `/api/admin/timetable/revisions` | Saves draft timetable snapshots and publishes new timetable versions. |
| `/api/admin/attendance/thresholds` | Configures minimum and warning attendance percentages. |
| `/api/admin/attendance/alerts` | Sends low-attendance alerts to students/parents. |
| `/api/admin/attendance/faculty` | Records and regularises staff/teacher daily attendance. |
| `/api/admin/communication/ptm` | Creates PTM slots (rejecting overlaps) and manages parent bookings. |
| `/api/admin/fees/operations` | Runs overdue late-fee accrual, receipt cancellation, tracked reprints, and reminders. |
| `/api/admin/inventory` | Manages inventory categories, suppliers, items, and stock movements. |
| `/api/admin/inventory/procurement` | Handles purchase requests, purchase orders, and Goods Receipt Notes (GRN). |
| `/api/admin/inventory/assets` | Manages fixed assets and asset maintenance logs. |
| `/api/admin/welfare` | Admin/Principal API to log and view student health and discipline records. |
| `/api/teacher/welfare` | Teacher API for student welfare logs with confidential notes stripped out. |
| `/api/parent/notices-ptm` | Parent API to read/acknowledge notices and book PTM slots. |
| `/api/student/certificates` | Student API to view available certificates and apply for one. |

### Changed API Routes
| Route | What Changed |
| :--- | :--- |
| `/api/campus/[slug]/auth/switch-role` | Updated Teacher/Class Teacher/HoD role switching for the refreshed Teacher Portal. |
| `/api/admin/roles` & `/api/admin/staff` | Support the 4 new school roles and 19 new permissions. |
| `/api/admin/academics/academic-years` & `/api/admin/academics/report-cards` | Integrated school policies, grading scales, and rank/weightage rules into report cards. |
| `/api/admin/admissions` | Enforces section seat capacity (`maxCapacity`) and assessment stage updates. |
| `/api/admin/approvals`, `/api/admin/dashboard`, `/api/admin/dashboard/multi-division` | Wired Principal executive analytics, at-risk counts, and approval flows. |
| `/api/admin/attendance`, `/api/admin/timetable`, `/api/admin/communication` | Added holiday exclusions, slot overlap checks, emergency notices, and delivery logs. |
| `/api/admin/results`, `/api/admin/fees`, `/api/admin/fees/receipts` | Added publish gating, instalment plans, receipt cancel/reprint fields. |
| `/api/admin/library` & `/api/student/library` | Switched from legacy `ApprovalRequest` blobs to real relational library tables. |
| `/api/admin/transport` | Switched to normalized vehicle/route/stop tables, expiry alerts, and route rosters. |
| `/api/admin/reports` | Added executive at-risk and library circulation reports with CSV safety guards. |
| `/api/auth/me` | Returns institution mode and active permissions cleanly for UI menus. |
| `/api/shared/files` & `/api/shared/notifications` | Enforces role upload rules and notification acknowledgement/delivery updates. |
| `/api/student/assignments`, `/api/student/attendance`, `/api/student/lms` | Supports homework resubmissions, holiday-aware attendance, and LMS download blocks. |
| `/api/admin/export` & `lib/security/export-guard.ts` | Sanitizes CSV cells starting with `=`, `+`, `-`, or `@` with a leading apostrophe. |
| `/api/parent/requests` & `/api/parent/hostel` | Fixed unauthenticated error status from `500` to `401`. |

---

## 4. New Roles and Permissions

- **4 New Roles Added:**
  - `PRINCIPAL` (full academic, policy, welfare, admissions, exams, and executive report access; read-only finance/library/inventory/transport/hostel)
  - `VICE_PRINCIPAL` (same school executive & academic oversight permissions as Principal)
  - `LIBRARIAN` (`library:read`, `library:write`, `students:read`, `reports:academic`; lands on `/admin/library`, blocked from fees/inventory/welfare)
  - `INVENTORY_STAFF` (`inventory:read`, `inventory:write`; lands on `/admin/inventory`, blocked from welfare/finance)
- **19 New Permissions Added:**
  `staff:read`, `academics:read`, `academics:write`, `policies:read`, `policies:write`, `attendance:read`, `attendance:write`, `timetable:read`, `timetable:write`, `exams:read`, `exams:write`, `approvals:manage`, `reports:academic`, `library:read`, `library:write`, `inventory:read`, `inventory:write`, `welfare:read`, `welfare:write`.
- **School Mode Menu Filtering:** `Sidebar.tsx` hides college-only items (`Internal Assessment`, `Mentoring & Log Book`) when the institution is a `SCHOOL`.

---

## 5. Database Changes and Live Database Status

### A. Teacher Portal Migration (`20261214130000_teacher_profile_data`) — **Applied on Live DB**
- **New tables (4):** `teacher_qualifications`, `teacher_documents`, `teacher_bank_information`, `teacher_profile_correction_requests`.
- **New columns on `Staff` (15):** `dateOfBirth`, `bloodGroup`, `nationality`, `maritalStatus`, `personalEmail`, `experienceYears`, `previousInstitution`, `reportingManager`, `staffCategory`, `presentAddress`, `permanentAddress`, `emergencyContactName`, `emergencyContactRelationship`, `emergencyContactPhone`, `emergencyContactEmail`.

### B. School ERP Phases 1–8 Migrations (`20261215_*`, `20261216_*`) — **Applied on Live DB**
- **New tables (27), all with tenant Row Level Security (RLS):**
  - Phase 1: `academic_holidays` (school holidays), `school_policies` (attendance/grading/fee/promotion/notification settings).
  - Phase 2: `admission_enquiries` (admissions leads & follow-ups).
  - Phase 3: `timetable_substitutions` (absent teacher cover), `timetable_revisions` (published timetable versions), `parent_teacher_meetings` (PTM slots & bookings).
  - Phase 6: `library_policies`, `library_books`, `library_book_copies`, `library_issues`, `library_reservations`.
  - Phase 7: `inventory_categories`, `inventory_suppliers`, `inventory_items`, `inventory_stock_movements`, `purchase_requests`, `purchase_orders`, `purchase_order_items`, `goods_receipt_notes`, `fixed_assets`, `asset_maintenance_logs`, `transport_vehicles`, `transport_routes`, `transport_route_stops`, `transport_maintenance_logs`.
  - Phase 8: `student_health_incidents` (infirmary/medical logs), `student_discipline_records` (behaviour/counselling logs).
- **New columns on existing tables (Phase 2, 3, 5, 7) — All Applied on Live DB:**
  - `admission_applications`: `assessmentDate`, `assessmentScore`, `assessmentStatus`, `assessmentRemarks`, `interviewerName`, `preferredSectionId`
  - `students`: `medicalConditions`, `allergies`, `doctorName`, `doctorPhone`, `authorisedPickupJson`
  - `student_documents`: `institutionId`, `verificationStatus`, `expiryDate`, `reminderDate`, `verifiedByUserId`, `verifiedAt`, `remarks`
  - `lms_course_materials`: `allowDownload`
  - `assignments`: `allowResubmission`
  - `notifications`: `isEmergency`, `requiresAcknowledgement`
  - `notification_recipients`: `acknowledgedAt`, `acknowledgementNote`
  - `fee_invoices`: `instalmentNumber`, `instalmentLabel`, `lateFeeApplied`, `lateFeeCalculatedAt`
  - `fee_receipts`: `status`, `cancelledAt`, `cancelledByUserId`, `cancellationReason`, `reprintCount`, `lastReprintedAt`, `lastReprintedByUserId`
  - `transport_allocations`: `routeId`, `vehicleId`, `stopId`

### C. Post-Test Reconciliation Migration (`prisma/sql/reconcile_missing_tables_and_columns.sql`) — **Applied on Live DB**
- **18 missing PostgreSQL enum types** created idempotently (`GuardianRelationship`, `PeriodType`, `AttendanceStatus`, `ExamStatus`, `ResultBatchStatus`, etc.).
- **44 missing tables created** (with grants and tenant RLS policies):
  - Guardians & Faculty: `Guardian`, `StudentGuardian`, `FacultySubjectAssignment`.
  - Academics & Attendance: `PeriodConfig`, `AttendanceThresholdConfig`, `StudentAttendance`, `AttendanceCorrectionAudit`, `FacultyAttendance`.
  - Exams, IA & Results: `ExamHall`, `Examination`, `ExamSubjectSlot`, `ExamEligibilityOverride`, `IAAssessment`, `IAComponent`, `MarksSheet`, `StudentAssessmentMark`, `StudentComponentScore`, `MarksAuditLog`, `GradingScale`, `ResultBatch`, `StudentSemesterResult`, `StudentSubjectResult`, `ResultAuditLog`.
  - Promotions & Certificates: `PromotionHistory`, `PromotionAuditLog`, `CertificateNumberConfig`, `CertificateApplication`, `CertificateAuditLog`.
  - Finance & Notices: `fee_heads`, `fee_signature_assets`, `fee_receipt_configs`, `fee_receipt_sequences`, `cashier_daily_settlements`, `cashier_settlement_adjustments`, `notification_delivery_logs`.
  - Hostel v2: `hostel_blocks`, `hostel_rooms`, `hostel_beds`, `hostel_leave_requests`, `hostel_maintenance_tickets`, `hostel_attendance`.
  - Student Import Fees: `student_import_fee_details`, `student_fee_assignments`, `student_fee_opening_balances`.
- **29 missing columns added to existing tables — Applied on Live DB:**
  - `PromotionStudentRecord`: `cgpa`, `sgpa`, `creditsEarned`, `creditsRequired`, `backlogsCount`, `isEligible`, `isExecuted`, `executedAt`
  - `fee_invoices`: `academicYearId`
  - `fee_payments`: `paymentDate`, `referenceDate`, `referenceBank`, `paymentSource`, `collectedByUserId`, `collectedByName`, `remarks`, `signatureAssetId`, `particularsJson`, `voidedAt`, `voidedByUserId`, `voidReason`
  - `fee_receipts`: `copyMode`, `generatedByName`, `amountInWords`, `signatureAssetId`
  - `hostel_allocations`: `bedId`, `roomId`, `vacatedDate`, `status` (plus non-destructive backfill of existing hostel allocations into `hostel_blocks`/`hostel_rooms`/`hostel_beds`).

---

## 6. New Files and Scripts

- **Migrations & Rollbacks:**
  - `prisma/migrations/20261214130000_teacher_profile_data/migration.sql`
  - `prisma/migrations/20261215_phase1_school_roles_policies_holidays/migration.sql` (+ `rollback.sql`)
  - `prisma/migrations/20261215_phase2_enquiries_documents_withdrawal/migration.sql` (+ `rollback.sql`)
  - `prisma/migrations/20261215_phase3_operations_substitutions_ptm/migration.sql` (+ `rollback.sql`)
  - `prisma/migrations/20261215_phase5_school_finance_enhancements/migration.sql` (+ `rollback.sql`)
  - `prisma/migrations/20261216_phase6_library_relational_schema/migration.sql` (+ `rollback.sql`)
  - `prisma/migrations/20261216_phase7_inventory_and_transport_normalization/migration.sql` (+ `rollback.sql`)
  - `prisma/migrations/20261216_phase8_student_welfare_health_discipline/migration.sql` (+ `rollback.sql`)
  - `prisma/sql/reconcile_missing_tables_and_columns.sql` (applied transactionally on live DB)
- **Backfill Script:**
  - `scripts/backfill-library-transport.mjs` (migrates legacy library `ApprovalRequest` blobs and legacy `transport_allocations` into the normalized Phase 6/7 tables; live DB already has 9 books, 17 issues, 1 vehicle, 1 route, and 0 unlinked transport allocations)
- **Tests Added/Updated:**
  - `tests/phase1-school-rbac-policies.test.ts` through `tests/phase8-welfare-analytics-verification.test.ts` (8 new test suites, 45 subtests total)
  - Updated `tests/phase3-stage-a-regression.test.ts` and `tests/transport-route-entitlement.test.ts`
- **Documentation & Support Files:**
  - `docs/SCHOOL_ERP_FINAL_REPORT.md`, `components/teacher/TeacherActivityLog.tsx`, `lib/teacher/timetable-format.ts`, and `components/admin/*`, `components/library/*`, `components/welfare/*`, `lib/services/*`.

---

## 7. Removed or Renamed Items

- **Deleted Teacher Portal Page:** `/campus/[slug]/teacher/attendance/history` (`app/campus/[slug]/teacher/attendance/history/page.tsx` and `attendance-history-client.tsx`) was removed.
- **Renamed/Updated Teacher Menu Items (`teacher-portal-shell.tsx`):**
  - `"Results Tracker"` renamed to `"Results"`.
  - `"Campus Duties"` renamed to `"Campus"`.
  - `"Attendance History"` link removed from the sidebar.
  - `"Faculty Profile"`, `"HoD Profile"`, and `"My Profile"` sidebar entries removed in favour of the header Settings/Profile link (`/campus/[slug]/teacher/settings`).
- **Hidden Student Menu Items (School Mode Only):**
  - `"Internal Assessment"` (`/student/assessments`) and `"Mentoring & Log Book"` (`/student/mentoring`) are marked `collegeOnly: true` and hidden when logged into a `SCHOOL` institution.

---

## 8. Fixes Made After Testing

| Error / Issue | Fix Applied |
| :--- | :--- |
| **`/admin/timetable` Faculty (`503`) & Substitutions (`500`)** — `schema.prisma` treated live `TEXT` columns (`users.status`, `timetable_slots.status`, and 120+ IDs) as enums/`UUID`s, causing PostgreSQL `text = "UserStatus"` and `text = uuid` crashes. | Aligned `prisma/schema.prisma` (`String` for live `TEXT` columns/enums, simplified 24 cross-type composite relations) and cast types safely in `app/subscriptions/actions.ts`. |
| **`/campus/[slug]/teacher/welfare` (`500`) & `division-context.ts`** — Nested Prisma filters joined `UUID` (`Section`, `Staff`) directly to `TEXT` (`TimetableSlot`, `Staff.institutionId`). | Rewrote `app/api/teacher/welfare/route.ts` and `lib/security/division-context.ts` to run separate typed queries instead of cross-type SQL joins. |
| **Executive analytics SQL error** — `lib/services/executive-analytics.service.ts` queried nonexistent columns (`marksObtained`, `isActive`). | Updated the raw SQL to use the real columns (`"totalMarks" / "maxMarks"`, `status = 'ACTIVE'`). |
| **`/admin/communication` logs (`500`) & other `500` APIs** — 44 tables and 29 columns from `schema.prisma` were missing in the live database. | Generated and executed `prisma/sql/reconcile_missing_tables_and_columns.sql` inside a transaction with grants, RLS policies, and `hostel_allocations` backfill. |
| **Unauthenticated Parent API `500`s** — `/api/parent/requests` and `/api/parent/hostel` returned `500` instead of `401` when logged out. | Mapped `UnauthorizedError` to HTTP `401` in both routes. |
| **Hidden errors in promotions** — `getPromotionBatches` and `getPromotionPolicies` in `lib/services/institution-admin.service.ts` caught database errors and returned `[]`. | Removed the silent `try/catch` fallbacks so real errors surface properly. |
| **Next.js 16 Teacher Portal build/runtime fixes** — `cacheComponents` uncached data error in layouts, missing permission catalog rows, and `academicYearId` modal check. | Wrapped Teacher Portal layout resolvers in `Suspense` (`0b7b52f`), seeded missing expense/security permission rows (`ca5ab6d`), and validated academic year before loading period drafts (`045d105`). |

---

## 9. Things Still Pending or Not Working

- **`pra-gathi` School Subscription Expired (`/admin/transport` -> `403`):** `pra-gathi`'s subscription expired on `2026-12-15`, so Transport is intentionally blocked (`NO_ACTIVE_SUBSCRIPTION`) until renewed or tested on another school with an active/trial plan.
- **Missing Test User Accounts in `pra-gathi`:** There are no `Librarian`, `Inventory Staff`, or `Principal` accounts yet in `pra-gathi` (must be created in `/admin/staff` before running UI tests 26–39).
- **Parent Login Test Data:** All 4 parent accounts in `pra-gathi` are currently inactive (`isActive = false`), and operational parent accounts in `aarohan-institute-test` have no password hash set yet, so authenticated Parent API `200` checks still need an active parent account with a password.
- **External / Future Integrations Noted in Final Report:** Live WhatsApp Business dispatch (preference toggles only), live GPS vehicle tracking feed, uploaded-file malware scanning, automated backup/restore execution UI, non-Super-Admin MFA, and older unrelated failures in `tests/phase3-stage-b-regression.test.ts` (2 tests) remain pending.
- **Full Browser Walkthrough of All 41 UI Tests:** All build, typecheck, Phase 1–8 tests (45/45), and server page/API status-code checks passed after the SQL migration, but an interactive browser click-through of every write workflow in the 41-test checklist is still to be executed.
