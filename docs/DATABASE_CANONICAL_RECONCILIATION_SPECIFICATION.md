# SST ERP Canonical Database Reconciliation Specification

**Status:** documentation/design only. No Prisma schema, migration, export, or database was modified.
**Export:** private Desktop schema-only export; PostgreSQL 17.11; pg_dump 17.12; 542,276 bytes; completion marker verified.
**Inputs:** export, prisma/schema.prisma, 42 active migration folders, database stabilization tracker and P1 migration proposal.
**Limit:** offline structural comparison; no Supabase connection, production data query, role-membership query, or grants verification.

## 1. Summary

Export: 187 tables including _prisma_migrations, 6 views, 61 enums, 372 FKs, 187 PKs, 82 unique constraints, 474 indexes, 149 RLS-enabled tables, 295 policies.
Prisma: 186 models; 62 enums. Models absent from export: 5. Exported tables without Prisma models: 5.
Prisma models mapped to exported physical tables but without CREATE TABLE in active tracked migrations: 84. This measures migration coverage, not missing export tables.

## 2. All exported tables and classifications

| Table | Class | Prisma model(s) | Columns |
|---|---|---|---:|
| `AttendanceCorrectionAudit` | Security/audit/access | `AttendanceCorrectionAudit` | 8 |
| `AttendanceThresholdConfig` | Academic/institution operations | `AttendanceThresholdConfig` | 13 |
| `AuditLog` | Platform administration | `PlatformAuditLog` | 11 |
| `BillingHandoff` | Finance/billing/resources | `BillingHandoff` | 8 |
| `CertificateApplication` | Academic/institution operations | `CertificateApplication` | 19 |
| `CertificateAuditLog` | Security/audit/access | `CertificateAuditLog` | 13 |
| `CertificateNumberConfig` | Academic/institution operations | `CertificateNumberConfig` | 16 |
| `CertificateTemplate` | Academic/institution operations | `CertificateTemplate` | 14 |
| `Class` | Academic/institution operations | `Class` | 14 |
| `Department` | Academic/institution operations | `Department` | 13 |
| `ExamEligibilityOverride` | Academic/institution operations | `ExamEligibilityOverride` | 15 |
| `ExamHall` | Academic/institution operations | `ExamHall` | 11 |
| `ExamSubjectSlot` | Academic/institution operations | `ExamSubjectSlot` | 19 |
| `Examination` | Academic/institution operations | `Examination` | 14 |
| `FacultyAttendance` | Academic/institution operations | `FacultyAttendance` | 13 |
| `FacultySubjectAssignment` | Academic/institution operations | `FacultySubjectAssignment` | 10 |
| `GradingScale` | Application operations; owner classification required | `GradingScale` | 14 |
| `Guardian` | Academic/institution operations | `Guardian` | 18 |
| `IAAssessment` | Academic/institution operations | `IAAssessment` | 19 |
| `IAComponent` | Application operations; owner classification required | `IAComponent` | 12 |
| `Institution` | Platform administration | `PlatformInstitution` | 21 |
| `InstitutionAdminInvitation` | Platform administration | `InstitutionAdminInvitation` | 15 |
| `InstitutionBranding` | Platform administration | `InstitutionBranding` | 6 |
| `InstitutionDeletionRequest` | Platform administration | `InstitutionDeletionRequest` | 11 |
| `InstitutionDomain` | Platform administration | `InstitutionDomain` | 10 |
| `InstitutionFeatureOverride` | Platform administration | `InstitutionFeatureOverride` | 6 |
| `InstitutionMembership` | Platform administration | `InstitutionMembership` | 7 |
| `InstitutionStorageUsage` | Application operations; owner classification required | `InstitutionStorageUsage` | 4 |
| `InstitutionSubscription` | Platform administration | `InstitutionSubscription` | 11 |
| `InstitutionUsageMetric` | Platform administration | `InstitutionUsageMetric` | 7 |
| `Invoice` | Platform administration | `Invoice` | 15 |
| `IssuedCertificate` | Academic/institution operations | `IssuedCertificate` | 25 |
| `LoginRateLimit` | Platform administration | `LoginRateLimit` | 6 |
| `MarksAuditLog` | Security/audit/access | `MarksAuditLog` | 11 |
| `MarksSheet` | Academic/institution operations | `MarksSheet` | 23 |
| `MembershipRole` | Platform administration | `MembershipRole` | 4 |
| `OtpRateLimit` | Security/audit/access | `OtpRateLimit` | 4 |
| `OtpToken` | Security/audit/access | `OtpToken` | 7 |
| `Payment` | Platform administration | `Payment` | 13 |
| `PendingRegistration` | Application operations; owner classification required | `PendingRegistration` | 4 |
| `PeriodConfig` | Application operations; owner classification required | `PeriodConfig` | 14 |
| `Permission` | Platform administration | `Permission` | 5 |
| `PlanFeature` | Application operations; owner classification required | `PlanFeature` | 5 |
| `PlatformAdminMfa` | Platform administration | `PlatformAdminMfa` | 11 |
| `PlatformFeature` | Application operations; owner classification required | `PlatformFeature` | 8 |
| `PlatformNotification` | Platform administration | `PlatformNotification` | 11 |
| `PlatformNotificationTarget` | Platform administration | `PlatformNotificationTarget` | 2 |
| `PlatformSetting` | Platform administration | `PlatformSetting` | 5 |
| `PromotionAuditLog` | Security/audit/access | `PromotionAuditLog` | 10 |
| `PromotionBatch` | Academic/institution operations | `PromotionBatch` | 27 |
| `PromotionHistory` | Academic/institution operations | `PromotionHistory` | 19 |
| `PromotionPolicy` | Academic/institution operations | `PromotionPolicy` | 15 |
| `PromotionStudentRecord` | Academic/institution operations | `PromotionStudentRecord` | 31 |
| `ResultAuditLog` | Security/audit/access | `ResultAuditLog` | 12 |
| `ResultBatch` | Academic/institution operations | `ResultBatch` | 22 |
| `Role` | Platform administration | `Role` | 8 |
| `RolePermission` | Platform administration | `RolePermission` | 3 |
| `Section` | Academic/institution operations | `Section` | 11 |
| `Staff` | Application operations; owner classification required | `Staff` | 33 |
| `StorageUploadReservation` | Application operations; owner classification required | `StorageUploadReservation` | 9 |
| `StudentAssessmentMark` | Academic/institution operations | `StudentAssessmentMark` | 16 |
| `StudentAttendance` | Academic/institution operations | `StudentAttendance` | 18 |
| `StudentComponentScore` | Academic/institution operations | `StudentComponentScore` | 11 |
| `StudentEnrollmentHistory` | Academic/institution operations | `StudentEnrollmentHistory` | 17 |
| `StudentGuardian` | Academic/institution operations | `StudentGuardian` | 7 |
| `StudentSemesterResult` | Academic/institution operations | `StudentSemesterResult` | 21 |
| `StudentSubjectResult` | Academic/institution operations | `StudentSubjectResult` | 19 |
| `SubscriptionCheckoutRequest` | Finance/billing/resources | `SubscriptionCheckoutRequest` | 10 |
| `SubscriptionEvent` | Platform administration | `SubscriptionEvent` | 6 |
| `SubscriptionPlan` | Platform administration | `SubscriptionPlan` | 17 |
| `SupportAccessSession` | Platform administration | `SupportAccessSession` | 13 |
| `SupportTicket` | Platform administration | `SupportTicket` | 12 |
| `SupportTicketNote` | Platform administration | `SupportTicketNote` | 6 |
| `User` | Platform administration | `PlatformUser` | 9 |
| `_prisma_migrations` | Prisma metadata | — | 8 |
| `academic_holidays` | Academic/institution operations | `AcademicHoliday` | 12 |
| `academic_terms` | Application core | `AcademicTerm` | 11 |
| `academic_years` | Application core | `AcademicYear` | 10 |
| `admission_applications` | Application core | `AdmissionApplication` | 36 |
| `admission_enquiries` | Application core | `AdmissionEnquiry` | 20 |
| `approval_requests` | Application operations; owner classification required | `ApprovalRequest` | 11 |
| `assessment_records` | Academic/institution operations | `AssessmentRecord` | 12 |
| `asset_maintenance_logs` | Application operations; owner classification required | `AssetMaintenanceLog` | 13 |
| `assignment_submissions` | Academic/institution operations | `AssignmentSubmission` | 10 |
| `assignments` | Academic/institution operations | `Assignment` | 10 |
| `attendance_records` | Academic/institution operations | `AttendanceRecord` | 9 |
| `audit_logs` | Application core | `AuditLog` | 13 |
| `biometric_devices` | Security/audit/access | `BiometricDevice` | 12 |
| `biometric_event_receipts` | Security/audit/access | `BiometricEventReceipt` | 9 |
| `biometric_unknown_scans` | Security/audit/access | `BiometricUnknownScan` | 12 |
| `campus_in_out_logs` | Application operations; owner classification required | `CampusInOutLog` | 7 |
| `cashier_daily_settlements` | Finance/billing/resources | `CashierDailySettlement` | 30 |
| `cashier_settlement_adjustments` | Finance/billing/resources | `CashierSettlementAdjustment` | 11 |
| `courses` | Application core | `Course` | 15 |
| `division_memberships` | Application operations; owner classification required | `DivisionMembership` | 8 |
| `elective_courses` | Academic/institution operations | `ElectiveCourse` | 9 |
| `elective_selections` | Application operations; owner classification required | `ElectiveSelection` | 6 |
| `email_outbox_jobs` | Notifications | `EmailOutboxJob` | 21 |
| `enrollments` | Application core | `Enrollment` | 15 |
| `events` | Application core | `Event` | 10 |
| `exam_admit_cards` | Academic/institution operations | `ExamAdmitCard` | 8 |
| `exam_results` | Academic/institution operations | `ExamResult` | 16 |
| `exam_schedules` | Academic/institution operations | `ExamSchedule` | 10 |
| `exam_slots` | Academic/institution operations | `ExamSlot` | 8 |
| `expense_categories` | Finance/billing/resources | `ExpenseCategory` | 8 |
| `expense_vendors` | Finance/billing/resources | `ExpenseVendor` | 9 |
| `expenses` | Finance/billing/resources | `Expense` | 23 |
| `fee_heads` | Finance/billing/resources | `FeeHead` | 11 |
| `fee_invoice_items` | Finance/billing/resources | `FeeInvoiceItem` | 4 |
| `fee_invoices` | Finance/billing/resources | `FeeInvoice` | 19 |
| `fee_payments` | Finance/billing/resources | `FeePayment` | 25 |
| `fee_receipt_configs` | Finance/billing/resources | `FeeReceiptConfig` | 23 |
| `fee_receipt_sequences` | Finance/billing/resources | `FeeReceiptSequence` | 8 |
| `fee_receipts` | Finance/billing/resources | `FeeReceipt` | 19 |
| `fee_signature_assets` | Finance/billing/resources | `FeeSignatureAsset` | 12 |
| `feedback` | Finance/billing/resources | `Feedback` | 10 |
| `fixed_assets` | Finance/billing/resources | `FixedAsset` | 20 |
| `goods_receipt_notes` | Finance/billing/resources | `GoodsReceiptNote` | 11 |
| `guardian_accounts` | Academic/institution operations | `GuardianAccount` | 9 |
| `guardian_links` | Academic/institution operations | `GuardianLink` | 9 |
| `hostel_allocations` | Academic/institution operations | `HostelAllocation` | 13 |
| `hostel_attendance` | Academic/institution operations | `HostelAttendance` | 9 |
| `hostel_beds` | Academic/institution operations | `HostelBed` | 7 |
| `hostel_blocks` | Academic/institution operations | `HostelBlock` | 9 |
| `hostel_leave_requests` | Academic/institution operations | `HostelLeaveRequest` | 17 |
| `hostel_maintenance_tickets` | Academic/institution operations | `HostelMaintenanceTicket` | 17 |
| `hostel_rooms` | Academic/institution operations | `HostelRoom` | 9 |
| `institution_divisions` | Application operations; owner classification required | `InstitutionDivision` | 13 |
| `institutions` | Application core | `Institution` | 18 |
| `inventory_categories` | Finance/billing/resources | `InventoryCategory` | 8 |
| `inventory_items` | Finance/billing/resources | `InventoryItem` | 17 |
| `inventory_stock_movements` | Finance/billing/resources | `InventoryStockMovement` | 16 |
| `inventory_suppliers` | Finance/billing/resources | `InventorySupplier` | 12 |
| `library_book_copies` | Academic/institution operations | `LibraryBookCopy` | 13 |
| `library_books` | Academic/institution operations | `LibraryBook` | 21 |
| `library_issues` | Academic/institution operations | `LibraryIssue` | 24 |
| `library_policies` | Academic/institution operations | `LibraryPolicy` | 17 |
| `library_reservations` | Academic/institution operations | `LibraryReservation` | 17 |
| `lms_course_materials` | Academic/institution operations | `LmsCourseMaterial` | 11 |
| `log_book_entries` | Application operations; owner classification required | `LogBookEntry` | 11 |
| `mentoring_records` | Academic/institution operations | `MentoringRecord` | 11 |
| `notification_delivery_logs` | Notifications | `NotificationDeliveryLog` | 14 |
| `notification_recipients` | Notifications | `NotificationRecipient` | 7 |
| `notifications` | Notifications | `Notification` | 9 |
| `otp_rate_limits` | Operational / no Prisma model | — | 6 |
| `parent_teacher_meetings` | Academic/institution operations | `ParentTeacherMeeting` | 18 |
| `purchase_order_items` | Finance/billing/resources | `PurchaseOrderItem` | 9 |
| `purchase_orders` | Finance/billing/resources | `PurchaseOrder` | 14 |
| `purchase_requests` | Finance/billing/resources | `PurchaseRequest` | 17 |
| `quiz_attempts` | Academic/institution operations | `QuizAttempt` | 7 |
| `quiz_questions` | Academic/institution operations | `QuizQuestion` | 9 |
| `quizzes` | Academic/institution operations | `Quiz` | 7 |
| `resource_bookings` | Application operations; owner classification required | `ResourceBooking` | 10 |
| `school_policies` | Application operations; owner classification required | `SchoolPolicy` | 27 |
| `staff_division_assignments` | Academic/institution operations | `StaffDivisionAssignment` | 9 |
| `student_biometric_credentials` | Security/audit/access | `StudentBiometricCredential` | 8 |
| `student_discipline_records` | Academic/institution operations | `StudentDisciplineRecord` | 25 |
| `student_documents` | Academic/institution operations | `StudentDocument` | 14 |
| `student_fee_assignments` | Finance/billing/resources | `StudentFeeAssignment` | 10 |
| `student_fee_opening_balances` | Finance/billing/resources | `StudentFeeOpeningBalance` | 8 |
| `student_health_incidents` | Academic/institution operations | `StudentHealthIncident` | 22 |
| `student_import_fee_details` | Finance/billing/resources | `StudentImportFeeDetail` | 13 |
| `student_import_jobs` | Academic/institution operations | `StudentImportJob` | 18 |
| `student_import_records` | Academic/institution operations | `StudentImportRecord` | 37 |
| `students` | Application core | `Student` | 42 |
| `subjects` | Academic/institution operations | `Subject` | 16 |
| `teacher_bank_information` | Academic/institution operations | `TeacherBankInformation` | 11 |
| `teacher_documents` | Academic/institution operations | `TeacherDocument` | 14 |
| `teacher_portal_seed_batches` | Operational / no Prisma model | — | 6 |
| `teacher_portal_seed_records` | Operational / no Prisma model | — | 7 |
| `teacher_portal_seed_state` | Operational / no Prisma model | — | 5 |
| `teacher_portal_sessions` | Security/audit/access | `TeacherPortalSession` | 9 |
| `teacher_profile_correction_requests` | Academic/institution operations | `TeacherProfileCorrectionRequest` | 14 |
| `teacher_qualifications` | Academic/institution operations | `TeacherQualification` | 14 |
| `teacher_sessions` | Operational / no Prisma model | — | 9 |
| `teachers` | Application core | `Teacher` | 7 |
| `timetable_revisions` | Academic/institution operations | `TimetableRevision` | 13 |
| `timetable_slots` | Academic/institution operations | `TimetableSlot` | 20 |
| `timetable_substitutions` | Academic/institution operations | `TimetableSubstitution` | 13 |
| `transport_allocations` | Academic/institution operations | `TransportAllocation` | 14 |
| `transport_maintenance_logs` | Academic/institution operations | `TransportMaintenanceLog` | 14 |
| `transport_route_stops` | Academic/institution operations | `TransportRouteStop` | 9 |
| `transport_routes` | Academic/institution operations | `TransportRoute` | 15 |
| `transport_vehicles` | Academic/institution operations | `TransportVehicle` | 22 |
| `user_role_assignments` | Academic/institution operations | `UserRoleAssignment` | 5 |
| `users` | Application core | `User` | 20 |
| `visitor_passes` | Security/audit/access | `VisitorPass` | 20 |


Tables without Prisma models:
- `otp_rate_limits` — Operational / no Prisma model.
- `teacher_portal_seed_batches` — Operational / no Prisma model.
- `teacher_portal_seed_records` — Operational / no Prisma model.
- `teacher_portal_seed_state` — Operational / no Prisma model.
- `teacher_sessions` — Operational / no Prisma model.


Prisma models with no object in export:
- `TransportVehicleDocument` → `transport_vehicle_documents`.
- `TransportDriver` → `transport_drivers`.
- `TransportAttendant` → `transport_attendants`.
- `TransportStop` → `transport_stops`.
- `TransportSchedule` → `transport_schedules`.


## 3. Complete Prisma model mapping

| Model | Mapped object | Export kind | Scalar fields |
|---|---|---|---:|
| `AcademicHoliday` | `academic_holidays` | table | 12 |
| `AcademicTerm` | `academic_terms` | table | 11 |
| `AcademicYear` | `academic_years` | table | 10 |
| `AdmissionApplication` | `admission_applications` | table | 31 |
| `AdmissionEnquiry` | `admission_enquiries` | table | 20 |
| `ApprovalRequest` | `approval_requests` | table | 11 |
| `AssessmentRecord` | `assessment_records` | table | 12 |
| `AssetMaintenanceLog` | `asset_maintenance_logs` | table | 13 |
| `Assignment` | `assignments` | table | 10 |
| `AssignmentSubmission` | `assignment_submissions` | table | 10 |
| `AttendanceCorrectionAudit` | `AttendanceCorrectionAudit` | table | 8 |
| `AttendanceRecord` | `attendance_records` | table | 9 |
| `AttendanceThresholdConfig` | `AttendanceThresholdConfig` | table | 13 |
| `AuditLog` | `audit_logs` | table | 13 |
| `BillingHandoff` | `BillingHandoff` | table | 8 |
| `BiometricDevice` | `biometric_devices` | table | 12 |
| `BiometricEventReceipt` | `biometric_event_receipts` | table | 9 |
| `BiometricUnknownScan` | `biometric_unknown_scans` | table | 12 |
| `CampusInOutLog` | `campus_in_out_logs` | table | 7 |
| `CashierDailySettlement` | `cashier_daily_settlements` | table | 30 |
| `CashierSettlementAdjustment` | `cashier_settlement_adjustments` | table | 11 |
| `CertificateApplication` | `CertificateApplication` | table | 19 |
| `CertificateAuditLog` | `CertificateAuditLog` | table | 13 |
| `CertificateNumberConfig` | `CertificateNumberConfig` | table | 16 |
| `CertificateTemplate` | `CertificateTemplate` | table | 14 |
| `Class` | `Class` | table | 14 |
| `Course` | `courses` | table | 15 |
| `Department` | `Department` | table | 13 |
| `DivisionMembership` | `division_memberships` | table | 8 |
| `ElectiveCourse` | `elective_courses` | table | 9 |
| `ElectiveSelection` | `elective_selections` | table | 6 |
| `EmailOutboxJob` | `email_outbox_jobs` | table | 21 |
| `Enrollment` | `enrollments` | table | 15 |
| `Event` | `events` | table | 10 |
| `ExamAdmitCard` | `exam_admit_cards` | table | 8 |
| `ExamEligibilityOverride` | `ExamEligibilityOverride` | table | 15 |
| `ExamHall` | `ExamHall` | table | 11 |
| `ExamResult` | `exam_results` | table | 16 |
| `ExamSchedule` | `exam_schedules` | table | 10 |
| `ExamSlot` | `exam_slots` | table | 8 |
| `ExamSubjectSlot` | `ExamSubjectSlot` | table | 19 |
| `Examination` | `Examination` | table | 14 |
| `Expense` | `expenses` | table | 23 |
| `ExpenseCategory` | `expense_categories` | table | 8 |
| `ExpenseVendor` | `expense_vendors` | table | 9 |
| `FacultyAttendance` | `FacultyAttendance` | table | 13 |
| `FacultySubjectAssignment` | `FacultySubjectAssignment` | table | 10 |
| `FeeHead` | `fee_heads` | table | 11 |
| `FeeInvoice` | `fee_invoices` | table | 19 |
| `FeeInvoiceItem` | `fee_invoice_items` | table | 4 |
| `FeePayment` | `fee_payments` | table | 25 |
| `FeeReceipt` | `fee_receipts` | table | 19 |
| `FeeReceiptConfig` | `fee_receipt_configs` | table | 23 |
| `FeeReceiptSequence` | `fee_receipt_sequences` | table | 8 |
| `FeeSignatureAsset` | `fee_signature_assets` | table | 12 |
| `Feedback` | `feedback` | table | 10 |
| `FixedAsset` | `fixed_assets` | table | 20 |
| `GoodsReceiptNote` | `goods_receipt_notes` | table | 11 |
| `GradingScale` | `GradingScale` | table | 14 |
| `Guardian` | `Guardian` | table | 18 |
| `GuardianAccount` | `guardian_accounts` | table | 9 |
| `GuardianLink` | `guardian_links` | table | 9 |
| `HostelAllocation` | `hostel_allocations` | table | 8 |
| `HostelAttendance` | `hostel_attendance` | table | 9 |
| `HostelBed` | `hostel_beds` | table | 7 |
| `HostelBlock` | `hostel_blocks` | table | 9 |
| `HostelLeaveRequest` | `hostel_leave_requests` | table | 17 |
| `HostelMaintenanceTicket` | `hostel_maintenance_tickets` | table | 17 |
| `HostelRoom` | `hostel_rooms` | table | 9 |
| `IAAssessment` | `IAAssessment` | table | 19 |
| `IAComponent` | `IAComponent` | table | 12 |
| `Institution` | `institutions` | table | 18 |
| `InstitutionAdminInvitation` | `InstitutionAdminInvitation` | table | 15 |
| `InstitutionBranding` | `InstitutionBranding` | table | 6 |
| `InstitutionDeletionRequest` | `InstitutionDeletionRequest` | table | 11 |
| `InstitutionDivision` | `institution_divisions` | table | 13 |
| `InstitutionDomain` | `InstitutionDomain` | table | 10 |
| `InstitutionFeatureOverride` | `InstitutionFeatureOverride` | table | 6 |
| `InstitutionMembership` | `InstitutionMembership` | table | 7 |
| `InstitutionStorageUsage` | `InstitutionStorageUsage` | table | 4 |
| `InstitutionSubscription` | `InstitutionSubscription` | table | 12 |
| `InstitutionUsageMetric` | `InstitutionUsageMetric` | table | 7 |
| `InventoryCategory` | `inventory_categories` | table | 8 |
| `InventoryItem` | `inventory_items` | table | 17 |
| `InventoryStockMovement` | `inventory_stock_movements` | table | 16 |
| `InventorySupplier` | `inventory_suppliers` | table | 12 |
| `Invoice` | `Invoice` | table | 16 |
| `IssuedCertificate` | `IssuedCertificate` | table | 25 |
| `LibraryBook` | `library_books` | table | 21 |
| `LibraryBookCopy` | `library_book_copies` | table | 13 |
| `LibraryIssue` | `library_issues` | table | 24 |
| `LibraryPolicy` | `library_policies` | table | 17 |
| `LibraryReservation` | `library_reservations` | table | 17 |
| `LmsCourseMaterial` | `lms_course_materials` | table | 11 |
| `LogBookEntry` | `log_book_entries` | table | 11 |
| `LoginRateLimit` | `LoginRateLimit` | table | 6 |
| `MarksAuditLog` | `MarksAuditLog` | table | 11 |
| `MarksSheet` | `MarksSheet` | table | 23 |
| `MembershipRole` | `MembershipRole` | table | 4 |
| `MentoringRecord` | `mentoring_records` | table | 11 |
| `Notification` | `notifications` | table | 9 |
| `NotificationDeliveryLog` | `notification_delivery_logs` | table | 14 |
| `NotificationRecipient` | `notification_recipients` | table | 7 |
| `OtpRateLimit` | `OtpRateLimit` | table | 4 |
| `OtpToken` | `OtpToken` | table | 7 |
| `ParentTeacherMeeting` | `parent_teacher_meetings` | table | 18 |
| `Payment` | `Payment` | table | 13 |
| `PendingRegistration` | `PendingRegistration` | table | 4 |
| `PeriodConfig` | `PeriodConfig` | table | 14 |
| `Permission` | `Permission` | table | 5 |
| `PlanFeature` | `PlanFeature` | table | 5 |
| `PlatformAdminMfa` | `PlatformAdminMfa` | table | 11 |
| `PlatformAuditLog` | `AuditLog` | table | 11 |
| `PlatformFeature` | `PlatformFeature` | table | 8 |
| `PlatformInstitution` | `Institution` | table | 21 |
| `PlatformNotification` | `PlatformNotification` | table | 11 |
| `PlatformNotificationTarget` | `PlatformNotificationTarget` | table | 2 |
| `PlatformSetting` | `PlatformSetting` | table | 5 |
| `PlatformUser` | `User` | table | 9 |
| `PromotionAuditLog` | `PromotionAuditLog` | table | 10 |
| `PromotionBatch` | `PromotionBatch` | table | 27 |
| `PromotionHistory` | `PromotionHistory` | table | 19 |
| `PromotionPolicy` | `PromotionPolicy` | table | 15 |
| `PromotionStudentRecord` | `PromotionStudentRecord` | table | 24 |
| `PurchaseOrder` | `purchase_orders` | table | 14 |
| `PurchaseOrderItem` | `purchase_order_items` | table | 9 |
| `PurchaseRequest` | `purchase_requests` | table | 17 |
| `Quiz` | `quizzes` | table | 7 |
| `QuizAttempt` | `quiz_attempts` | table | 7 |
| `QuizQuestion` | `quiz_questions` | table | 9 |
| `ResourceBooking` | `resource_bookings` | table | 10 |
| `ResultAuditLog` | `ResultAuditLog` | table | 12 |
| `ResultBatch` | `ResultBatch` | table | 22 |
| `Role` | `Role` | table | 8 |
| `RolePermission` | `RolePermission` | table | 3 |
| `SchoolPolicy` | `school_policies` | table | 27 |
| `Section` | `Section` | table | 11 |
| `Staff` | `Staff` | table | 33 |
| `StaffDivisionAssignment` | `staff_division_assignments` | table | 9 |
| `StorageUploadReservation` | `StorageUploadReservation` | table | 9 |
| `Student` | `students` | table | 42 |
| `StudentAssessmentMark` | `StudentAssessmentMark` | table | 16 |
| `StudentAttendance` | `StudentAttendance` | table | 18 |
| `StudentBiometricCredential` | `student_biometric_credentials` | table | 8 |
| `StudentComponentScore` | `StudentComponentScore` | table | 11 |
| `StudentDisciplineRecord` | `student_discipline_records` | table | 25 |
| `StudentDocument` | `student_documents` | table | 14 |
| `StudentEnrollmentHistory` | `StudentEnrollmentHistory` | table | 17 |
| `StudentFeeAssignment` | `student_fee_assignments` | table | 10 |
| `StudentFeeOpeningBalance` | `student_fee_opening_balances` | table | 8 |
| `StudentGuardian` | `StudentGuardian` | table | 7 |
| `StudentHealthIncident` | `student_health_incidents` | table | 22 |
| `StudentImportFeeDetail` | `student_import_fee_details` | table | 13 |
| `StudentImportJob` | `student_import_jobs` | table | 18 |
| `StudentImportRecord` | `student_import_records` | table | 37 |
| `StudentSemesterResult` | `StudentSemesterResult` | table | 21 |
| `StudentSubjectResult` | `StudentSubjectResult` | table | 19 |
| `Subject` | `subjects` | table | 16 |
| `SubscriptionCheckoutRequest` | `SubscriptionCheckoutRequest` | table | 10 |
| `SubscriptionEvent` | `SubscriptionEvent` | table | 6 |
| `SubscriptionPlan` | `SubscriptionPlan` | table | 17 |
| `SupportAccessSession` | `SupportAccessSession` | table | 13 |
| `SupportTicket` | `SupportTicket` | table | 12 |
| `SupportTicketNote` | `SupportTicketNote` | table | 6 |
| `Teacher` | `teachers` | table | 7 |
| `TeacherBankInformation` | `teacher_bank_information` | table | 11 |
| `TeacherDocument` | `teacher_documents` | table | 14 |
| `TeacherPortalSession` | `teacher_portal_sessions` | table | 9 |
| `TeacherProfileCorrectionRequest` | `teacher_profile_correction_requests` | table | 14 |
| `TeacherQualification` | `teacher_qualifications` | table | 14 |
| `TimetableRevision` | `timetable_revisions` | table | 13 |
| `TimetableSlot` | `timetable_slots` | table | 20 |
| `TimetableSubstitution` | `timetable_substitutions` | table | 13 |
| `TransportAllocation` | `transport_allocations` | table | 21 |
| `TransportAttendant` | `transport_attendants` | missing | 11 |
| `TransportDriver` | `transport_drivers` | missing | 13 |
| `TransportMaintenanceLog` | `transport_maintenance_logs` | table | 14 |
| `TransportRoute` | `transport_routes` | table | 15 |
| `TransportRouteStop` | `transport_route_stops` | table | 9 |
| `TransportSchedule` | `transport_schedules` | missing | 11 |
| `TransportStop` | `transport_stops` | missing | 7 |
| `TransportVehicle` | `transport_vehicles` | table | 27 |
| `TransportVehicleDocument` | `transport_vehicle_documents` | missing | 10 |
| `User` | `users` | table | 16 |
| `UserRoleAssignment` | `user_role_assignments` | table | 5 |
| `VisitorPass` | `visitor_passes` | table | 20 |


Models mapped to exported physical tables with no CREATE TABLE in tracked migrations:
- `AcademicTerm` → `academic_terms` (table).
- `AcademicYear` → `academic_years` (table).
- `AdmissionApplication` → `admission_applications` (table).
- `ApprovalRequest` → `approval_requests` (table).
- `AssessmentRecord` → `assessment_records` (table).
- `Assignment` → `assignments` (table).
- `AssignmentSubmission` → `assignment_submissions` (table).
- `AttendanceCorrectionAudit` → `AttendanceCorrectionAudit` (table).
- `AttendanceRecord` → `attendance_records` (table).
- `AttendanceThresholdConfig` → `AttendanceThresholdConfig` (table).
- `AuditLog` → `audit_logs` (table).
- `CampusInOutLog` → `campus_in_out_logs` (table).
- `CertificateApplication` → `CertificateApplication` (table).
- `CertificateAuditLog` → `CertificateAuditLog` (table).
- `CertificateNumberConfig` → `CertificateNumberConfig` (table).
- `CertificateTemplate` → `CertificateTemplate` (table).
- `Class` → `Class` (table).
- `Course` → `courses` (table).
- `Department` → `Department` (table).
- `ElectiveCourse` → `elective_courses` (table).
- `ElectiveSelection` → `elective_selections` (table).
- `Enrollment` → `enrollments` (table).
- `Event` → `events` (table).
- `ExamAdmitCard` → `exam_admit_cards` (table).
- `ExamEligibilityOverride` → `ExamEligibilityOverride` (table).
- `ExamHall` → `ExamHall` (table).
- `ExamResult` → `exam_results` (table).
- `ExamSchedule` → `exam_schedules` (table).
- `ExamSlot` → `exam_slots` (table).
- `ExamSubjectSlot` → `ExamSubjectSlot` (table).
- `Examination` → `Examination` (table).
- `FacultyAttendance` → `FacultyAttendance` (table).
- `FacultySubjectAssignment` → `FacultySubjectAssignment` (table).
- `FeeInvoice` → `fee_invoices` (table).
- `FeeInvoiceItem` → `fee_invoice_items` (table).
- `FeePayment` → `fee_payments` (table).
- `FeeReceipt` → `fee_receipts` (table).
- `Feedback` → `feedback` (table).
- `GradingScale` → `GradingScale` (table).
- `Guardian` → `Guardian` (table).
- `GuardianAccount` → `guardian_accounts` (table).
- `GuardianLink` → `guardian_links` (table).
- `IAAssessment` → `IAAssessment` (table).
- `IAComponent` → `IAComponent` (table).
- `Institution` → `institutions` (table).
- `IssuedCertificate` → `IssuedCertificate` (table).
- `LmsCourseMaterial` → `lms_course_materials` (table).
- `LogBookEntry` → `log_book_entries` (table).
- `MarksAuditLog` → `MarksAuditLog` (table).
- `MarksSheet` → `MarksSheet` (table).
- `MentoringRecord` → `mentoring_records` (table).
- `Notification` → `notifications` (table).
- `NotificationRecipient` → `notification_recipients` (table).
- `PromotionAuditLog` → `PromotionAuditLog` (table).
- `PromotionBatch` → `PromotionBatch` (table).
- `PromotionHistory` → `PromotionHistory` (table).
- `PromotionPolicy` → `PromotionPolicy` (table).
- `PromotionStudentRecord` → `PromotionStudentRecord` (table).
- `Quiz` → `quizzes` (table).
- `QuizAttempt` → `quiz_attempts` (table).
- `QuizQuestion` → `quiz_questions` (table).
- `ResourceBooking` → `resource_bookings` (table).
- `ResultAuditLog` → `ResultAuditLog` (table).
- `ResultBatch` → `ResultBatch` (table).
- `Section` → `Section` (table).
- `Student` → `students` (table).
- `StudentAssessmentMark` → `StudentAssessmentMark` (table).
- `StudentAttendance` → `StudentAttendance` (table).
- `StudentComponentScore` → `StudentComponentScore` (table).
- `StudentDocument` → `student_documents` (table).
- `StudentEnrollmentHistory` → `StudentEnrollmentHistory` (table).
- `StudentFeeAssignment` → `student_fee_assignments` (table).
- `StudentFeeOpeningBalance` → `student_fee_opening_balances` (table).
- `StudentGuardian` → `StudentGuardian` (table).
- `StudentImportFeeDetail` → `student_import_fee_details` (table).
- `StudentSemesterResult` → `StudentSemesterResult` (table).
- `StudentSubjectResult` → `StudentSubjectResult` (table).
- `Subject` → `subjects` (table).
- `Teacher` → `teachers` (table).
- `TeacherPortalSession` → `teacher_portal_sessions` (table).
- `TimetableSlot` → `timetable_slots` (table).
- `TransportAllocation` → `transport_allocations` (table).
- `User` → `users` (table).
- `UserRoleAssignment` → `user_role_assignments` (table).


## 4. Full scalar mismatch inventory

- Prisma fields missing from exported table: 14.
- Export columns not represented by mapped model: 21.
- Type differences: 336.
- Nullability differences: 40.
Defaults for every exported column are listed in Appendix A; Prisma default expressions stay in schema.prisma and require expression-level comparison before any DDL.

### Prisma fields missing in export
- TransportAllocation.startDate -> transport_allocations.startDate
- TransportAllocation.endDate -> transport_allocations.endDate
- TransportAllocation.status -> transport_allocations.status
- TransportAllocation.changeRequestReason -> transport_allocations.changeRequestReason
- TransportAllocation.changeRequestedAt -> transport_allocations.changeRequestedAt
- TransportAllocation.changeApprovedBy -> transport_allocations.changeApprovedBy
- TransportAllocation.changeApprovedAt -> transport_allocations.changeApprovedAt
- TransportVehicle.routeNumber -> transport_vehicles.routeNumber
- TransportVehicle.routeName -> transport_vehicles.routeName
- TransportVehicle.driverId -> transport_vehicles.driverId
- TransportVehicle.attendantId -> transport_vehicles.attendantId
- TransportVehicle.registrationExpiry -> transport_vehicles.registrationExpiry
- InstitutionSubscription.institutionSnapshot -> InstitutionSubscription.institutionSnapshot
- Invoice.institutionSnapshot -> Invoice.institutionSnapshot


### Export-only columns
- User.passwordResetTokenHash: export-only text
- User.passwordResetExpiresAt: export-only timestamp(3) without time zone
- User.otpMobile: export-only text
- User.otpMobileVerifiedAt: export-only timestamp(3) without time zone
- AdmissionApplication.guardianOccupation: export-only text
- AdmissionApplication.documentsJson: export-only text
- AdmissionApplication.remarks: export-only text
- AdmissionApplication.reviewedByUserId: export-only text
- AdmissionApplication.reviewedAt: export-only timestamp(3) without time zone
- PromotionStudentRecord.enrollmentId: export-only uuid
- PromotionStudentRecord.currentSemester: export-only integer
- PromotionStudentRecord.currentCgpa: export-only numeric(4,2)
- PromotionStudentRecord.currentSgpa: export-only numeric(4,2)
- PromotionStudentRecord.backlogCount: export-only integer
- PromotionStudentRecord.earnedCredits: export-only integer
- PromotionStudentRecord.totalCredits: export-only integer
- HostelAllocation.hostelName: export-only text
- HostelAllocation.roomNumber: export-only text
- HostelAllocation.bedNumber: export-only text
- HostelAllocation.wardenName: export-only text
- HostelAllocation.wardenContact: export-only text


### PostgreSQL type differences
- Institution.type: Prisma InstitutionType; export text
- Institution.status: Prisma InstitutionStatus; export text
- User.emailVerifiedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- AcademicYear.id: Prisma uuid; export text
- AcademicYear.institutionId: Prisma uuid; export text
- AcademicYear.updatedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- AcademicTerm.institutionId: Prisma uuid; export text
- AcademicTerm.academicYearId: Prisma uuid; export text
- AcademicTerm.name: Prisma text; export character varying(255)
- AcademicTerm.code: Prisma text; export character varying(50)
- AcademicTerm.status: Prisma text; export character varying(50)
- AcademicHoliday.academicYearId: Prisma uuid; export text
- SchoolPolicy.minPassPercentage: Prisma Decimal(5, 2); export numeric(5,2)
- SchoolPolicy.lateFeePerDay: Prisma Decimal(10, 2); export numeric(10,2)
- SchoolPolicy.promotionMinAttendance: Prisma Decimal(5, 2); export numeric(5,2)
- SchoolPolicy.promotionMinPassPct: Prisma Decimal(5, 2); export numeric(5,2)
- Course.id: Prisma uuid; export text
- Course.institutionId: Prisma uuid; export text
- Course.degreeType: Prisma DegreeType; export text
- Course.status: Prisma CourseStatus; export text
- Course.updatedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- Subject.id: Prisma uuid; export text
- Subject.institutionId: Prisma uuid; export text
- Subject.courseId: Prisma uuid; export text
- Subject.type: Prisma SubjectType; export text
- Subject.status: Prisma SubjectStatus; export text
- Subject.updatedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- AdmissionApplication.id: Prisma uuid; export text
- AdmissionApplication.institutionId: Prisma uuid; export text
- AdmissionApplication.academicYearId: Prisma uuid; export text
- AdmissionApplication.courseId: Prisma uuid; export text
- AdmissionApplication.convertedStudentId: Prisma uuid; export text
- AdmissionApplication.assessmentScore: Prisma Decimal(5, 2); export numeric(5,2)
- AdmissionEnquiry.academicYearId: Prisma uuid; export text
- Staff.institutionId: Prisma uuid; export text
- Staff.userId: Prisma uuid; export text
- Staff.departmentId: Prisma uuid; export text
- TeacherQualification.institutionId: Prisma uuid; export text
- TeacherDocument.institutionId: Prisma uuid; export text
- TeacherDocument.reviewedByUserId: Prisma uuid; export text
- TeacherBankInformation.institutionId: Prisma uuid; export text
- TeacherProfileCorrectionRequest.institutionId: Prisma uuid; export text
- TeacherProfileCorrectionRequest.requestedByUserId: Prisma uuid; export text
- TeacherProfileCorrectionRequest.reviewedByUserId: Prisma uuid; export text
- Student.dob: Prisma timestamp(3) without time zone; export timestamp with time zone
- Student.gender: Prisma Gender; export text
- Student.status: Prisma text; export public."StudentStatus"
- StudentEnrollmentHistory.status: Prisma EnrollmentStatus; export text
- StudentEnrollmentHistory.sgpa: Prisma Decimal(4, 2); export numeric(4,2)
- StudentEnrollmentHistory.cgpa: Prisma Decimal(4, 2); export numeric(4,2)
- Guardian.institutionId: Prisma uuid; export text
- Guardian.userId: Prisma uuid; export text
- StudentGuardian.studentId: Prisma uuid; export text
- StudentGuardian.institutionId: Prisma uuid; export text
- FacultySubjectAssignment.institutionId: Prisma uuid; export text
- FacultySubjectAssignment.academicYearId: Prisma uuid; export text
- FacultySubjectAssignment.subjectId: Prisma uuid; export text
- PeriodConfig.institutionId: Prisma uuid; export text
- PeriodConfig.academicYearId: Prisma uuid; export text
- TimetableSlot.id: Prisma uuid; export text
- TimetableSlot.institutionId: Prisma uuid; export text
- TimetableSlot.courseId: Prisma uuid; export text
- TimetableSlot.subjectId: Prisma uuid; export text
- TimetableSlot.teacherId: Prisma uuid; export text
- TimetableSlot.status: Prisma TimetableSlotStatus; export text
- TimetableSlot.updatedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- TimetableSubstitution.timetableSlotId: Prisma uuid; export text
- TimetableSubstitution.originalTeacherId: Prisma uuid; export text
- TimetableSubstitution.substituteTeacherId: Prisma uuid; export text
- TimetableRevision.academicYearId: Prisma uuid; export text
- AttendanceThresholdConfig.institutionId: Prisma uuid; export text
- AttendanceThresholdConfig.academicYearId: Prisma uuid; export text
- AttendanceThresholdConfig.courseId: Prisma uuid; export text
- AttendanceThresholdConfig.minAttendancePercentage: Prisma Decimal(5, 2); export numeric(5,2)
- AttendanceThresholdConfig.warningAttendancePercentage: Prisma Decimal(5, 2); export numeric(5,2)
- AttendanceThresholdConfig.medicalConcessionPercentage: Prisma Decimal(5, 2); export numeric(5,2)
- StudentAttendance.institutionId: Prisma uuid; export text
- StudentAttendance.studentId: Prisma uuid; export text
- StudentAttendance.academicYearId: Prisma uuid; export text
- StudentAttendance.subjectId: Prisma uuid; export text
- StudentAttendance.timetableSlotId: Prisma uuid; export text
- AttendanceCorrectionAudit.institutionId: Prisma uuid; export text
- AttendanceCorrectionAudit.correctedByUserId: Prisma uuid; export text
- FacultyAttendance.institutionId: Prisma uuid; export text
- FacultyAttendance.verifiedByUserId: Prisma uuid; export text
- ExamHall.institutionId: Prisma uuid; export text
- Examination.institutionId: Prisma uuid; export text
- Examination.academicYearId: Prisma uuid; export text
- ExamSubjectSlot.institutionId: Prisma uuid; export text
- ExamSubjectSlot.subjectId: Prisma uuid; export text
- ExamSubjectSlot.maxMarks: Prisma Decimal(5, 2); export numeric(5,2)
- ExamSubjectSlot.passingMarks: Prisma Decimal(5, 2); export numeric(5,2)
- ExamEligibilityOverride.institutionId: Prisma uuid; export text
- ExamEligibilityOverride.studentId: Prisma uuid; export text
- ExamEligibilityOverride.requestedByUserId: Prisma uuid; export text
- ExamEligibilityOverride.approvedByUserId: Prisma uuid; export text
- IAAssessment.institutionId: Prisma uuid; export text
- IAAssessment.academicYearId: Prisma uuid; export text
- IAAssessment.courseId: Prisma uuid; export text
- IAAssessment.subjectId: Prisma uuid; export text
- IAAssessment.maxMarks: Prisma Decimal(5, 2); export numeric(5,2)
- IAAssessment.passingMarks: Prisma Decimal(5, 2); export numeric(5,2)
- IAAssessment.weightagePercentage: Prisma Decimal(5, 2); export numeric(5,2)
- IAComponent.institutionId: Prisma uuid; export text
- IAComponent.maxMarks: Prisma Decimal(5, 2); export numeric(5,2)
- IAComponent.weightagePercentage: Prisma Decimal(5, 2); export numeric(5,2)
- IAComponent.passingMarks: Prisma Decimal(5, 2); export numeric(5,2)
- MarksSheet.institutionId: Prisma uuid; export text
- MarksSheet.academicYearId: Prisma uuid; export text
- MarksSheet.courseId: Prisma uuid; export text
- MarksSheet.subjectId: Prisma uuid; export text
- MarksSheet.submittedByUserId: Prisma uuid; export text
- MarksSheet.reviewedByUserId: Prisma uuid; export text
- StudentAssessmentMark.institutionId: Prisma uuid; export text
- StudentAssessmentMark.studentId: Prisma uuid; export text
- StudentAssessmentMark.marksObtained: Prisma Decimal(5, 2); export numeric(5,2)
- StudentAssessmentMark.maxMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentAssessmentMark.percentage: Prisma Decimal(5, 2); export numeric(5,2)
- StudentAssessmentMark.graceMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentAssessmentMark.moderatedMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentComponentScore.institutionId: Prisma uuid; export text
- StudentComponentScore.studentId: Prisma uuid; export text
- StudentComponentScore.marksObtained: Prisma Decimal(5, 2); export numeric(5,2)
- StudentComponentScore.maxMarks: Prisma Decimal(5, 2); export numeric(5,2)
- MarksAuditLog.institutionId: Prisma uuid; export text
- MarksAuditLog.previousMarks: Prisma Decimal(5, 2); export numeric(5,2)
- MarksAuditLog.newMarks: Prisma Decimal(5, 2); export numeric(5,2)
- MarksAuditLog.changedByUserId: Prisma uuid; export text
- GradingScale.institutionId: Prisma uuid; export text
- GradingScale.courseId: Prisma uuid; export text
- GradingScale.minPercentage: Prisma Decimal(5, 2); export numeric(5,2)
- GradingScale.maxPercentage: Prisma Decimal(5, 2); export numeric(5,2)
- GradingScale.gradePoint: Prisma Decimal(4, 2); export numeric(4,2)
- ResultBatch.institutionId: Prisma uuid; export text
- ResultBatch.academicYearId: Prisma uuid; export text
- ResultBatch.courseId: Prisma uuid; export text
- ResultBatch.passPercentage: Prisma Decimal(5, 2); export numeric(5,2)
- ResultBatch.approvedByUserId: Prisma uuid; export text
- StudentSemesterResult.institutionId: Prisma uuid; export text
- StudentSemesterResult.studentId: Prisma uuid; export text
- StudentSemesterResult.academicYearId: Prisma uuid; export text
- StudentSemesterResult.courseId: Prisma uuid; export text
- StudentSemesterResult.totalCreditsOffered: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSemesterResult.totalCreditsEarned: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSemesterResult.totalQualityPoints: Prisma Decimal(7, 2); export numeric(7,2)
- StudentSemesterResult.sgpa: Prisma Decimal(4, 2); export numeric(4,2)
- StudentSemesterResult.cgpa: Prisma Decimal(4, 2); export numeric(4,2)
- StudentSubjectResult.institutionId: Prisma uuid; export text
- StudentSubjectResult.studentId: Prisma uuid; export text
- StudentSubjectResult.subjectId: Prisma uuid; export text
- StudentSubjectResult.internalMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSubjectResult.externalMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSubjectResult.totalMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSubjectResult.maxMarks: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSubjectResult.percentage: Prisma Decimal(5, 2); export numeric(5,2)
- StudentSubjectResult.gradePoint: Prisma Decimal(4, 2); export numeric(4,2)
- StudentSubjectResult.qualityPoints: Prisma Decimal(6, 2); export numeric(6,2)
- ResultAuditLog.institutionId: Prisma uuid; export text
- ResultAuditLog.previousSgpa: Prisma Decimal(4, 2); export numeric(4,2)
- ResultAuditLog.newSgpa: Prisma Decimal(4, 2); export numeric(4,2)
- ResultAuditLog.changedByUserId: Prisma uuid; export text
- PromotionPolicy.minCgpa: Prisma Decimal(4, 2); export numeric(4,2)
- PromotionPolicy.minSgpa: Prisma Decimal(4, 2); export numeric(4,2)
- PromotionPolicy.minCreditsPercentage: Prisma Decimal(5, 2); export numeric(5,2)
- PromotionPolicy.minAttendancePercentage: Prisma Decimal(5, 2); export numeric(5,2)
- PromotionStudentRecord.cgpa: Prisma Decimal(4, 2); export numeric(4,2)
- PromotionStudentRecord.sgpa: Prisma Decimal(4, 2); export numeric(4,2)
- PromotionStudentRecord.creditsEarned: Prisma Decimal(5, 2); export numeric(5,2)
- PromotionStudentRecord.creditsRequired: Prisma Decimal(5, 2); export numeric(5,2)
- PromotionStudentRecord.attendancePercentage: Prisma Decimal(5, 2); export numeric(5,2)
- PromotionHistory.institutionId: Prisma uuid; export text
- PromotionHistory.studentId: Prisma uuid; export text
- PromotionHistory.fromAcademicYearId: Prisma uuid; export text
- PromotionHistory.fromCourseId: Prisma uuid; export text
- PromotionHistory.toAcademicYearId: Prisma uuid; export text
- PromotionHistory.toCourseId: Prisma uuid; export text
- PromotionHistory.decision: Prisma PromotionDecision; export text
- PromotionHistory.cgpaSnapshot: Prisma Decimal(4, 2); export numeric(4,2)
- PromotionHistory.executedByUserId: Prisma uuid; export text
- PromotionAuditLog.institutionId: Prisma uuid; export text
- PromotionAuditLog.studentId: Prisma uuid; export text
- PromotionAuditLog.performedByUserId: Prisma uuid; export text
- CertificateNumberConfig.institutionId: Prisma uuid; export text
- CertificateNumberConfig.certificateType: Prisma CertificateType; export text
- CertificateApplication.institutionId: Prisma uuid; export text
- CertificateApplication.studentId: Prisma uuid; export text
- CertificateApplication.status: Prisma CertificateApplicationStatus; export text
- CertificateApplication.reviewedByUserId: Prisma uuid; export text
- CertificateApplication.approvedByUserId: Prisma uuid; export text
- CertificateAuditLog.institutionId: Prisma uuid; export text
- CertificateAuditLog.studentId: Prisma uuid; export text
- CertificateAuditLog.performedByUserId: Prisma uuid; export text
- StudentDocument.id: Prisma uuid; export text
- GuardianAccount.id: Prisma uuid; export text
- GuardianAccount.institutionId: Prisma uuid; export text
- GuardianAccount.userId: Prisma uuid; export text
- GuardianLink.id: Prisma uuid; export text
- GuardianLink.guardianAccountId: Prisma uuid; export text
- Teacher.id: Prisma uuid; export text
- Teacher.institutionId: Prisma uuid; export text
- Teacher.userId: Prisma uuid; export text
- Enrollment.id: Prisma uuid; export text
- Enrollment.academicYearId: Prisma uuid; export text
- Enrollment.courseId: Prisma uuid; export text
- AttendanceRecord.id: Prisma uuid; export text
- AttendanceRecord.enrollmentId: Prisma uuid; export text
- AttendanceRecord.subjectId: Prisma uuid; export text
- CampusInOutLog.id: Prisma uuid; export text
- AssessmentRecord.id: Prisma uuid; export text
- AssessmentRecord.enrollmentId: Prisma uuid; export text
- AssessmentRecord.subjectId: Prisma uuid; export text
- ExamSchedule.id: Prisma uuid; export text
- ExamSchedule.institutionId: Prisma uuid; export text
- ExamSchedule.academicYearId: Prisma uuid; export text
- ExamSlot.id: Prisma uuid; export text
- ExamSlot.examScheduleId: Prisma uuid; export text
- ExamAdmitCard.id: Prisma uuid; export text
- ExamAdmitCard.examScheduleId: Prisma uuid; export text
- ExamResult.id: Prisma uuid; export text
- ExamResult.examScheduleId: Prisma uuid; export text
- ExamResult.subjectId: Prisma uuid; export text
- FeeInvoice.id: Prisma uuid; export text
- FeeInvoice.enrollmentId: Prisma uuid; export text
- FeeInvoice.academicYearId: Prisma uuid; export text
- FeeInvoiceItem.id: Prisma uuid; export text
- FeeInvoiceItem.invoiceId: Prisma uuid; export text
- FeePayment.id: Prisma uuid; export text
- FeePayment.invoiceId: Prisma uuid; export text
- FeeReceipt.id: Prisma uuid; export text
- FeeReceipt.institutionId: Prisma uuid; export text
- FeeReceipt.feePaymentId: Prisma uuid; export text
- CashierSettlementAdjustment.relatedPaymentId: Prisma uuid; export text
- NotificationDeliveryLog.feePaymentId: Prisma uuid; export text
- NotificationDeliveryLog.feeReceiptId: Prisma uuid; export text
- LmsCourseMaterial.id: Prisma uuid; export text
- LmsCourseMaterial.institutionId: Prisma uuid; export text
- LmsCourseMaterial.subjectId: Prisma uuid; export text
- Assignment.id: Prisma uuid; export text
- Assignment.institutionId: Prisma uuid; export text
- Assignment.subjectId: Prisma uuid; export text
- AssignmentSubmission.id: Prisma uuid; export text
- AssignmentSubmission.assignmentId: Prisma uuid; export text
- Quiz.id: Prisma uuid; export text
- Quiz.institutionId: Prisma uuid; export text
- Quiz.subjectId: Prisma uuid; export text
- QuizQuestion.id: Prisma uuid; export text
- QuizQuestion.quizId: Prisma uuid; export text
- QuizAttempt.id: Prisma uuid; export text
- QuizAttempt.quizId: Prisma uuid; export text
- ElectiveCourse.id: Prisma uuid; export text
- ElectiveCourse.institutionId: Prisma uuid; export text
- ElectiveCourse.courseId: Prisma uuid; export text
- ElectiveCourse.subjectId: Prisma uuid; export text
- ElectiveSelection.id: Prisma uuid; export text
- ElectiveSelection.electiveCourseId: Prisma uuid; export text
- HostelBlock.id: Prisma uuid; export text
- HostelRoom.id: Prisma uuid; export text
- HostelBed.id: Prisma uuid; export text
- HostelAllocation.id: Prisma uuid; export text
- HostelLeaveRequest.id: Prisma uuid; export text
- HostelMaintenanceTicket.id: Prisma uuid; export text
- HostelAttendance.id: Prisma uuid; export text
- TransportAllocation.id: Prisma uuid; export text
- TransportRoute.monthlyFee: Prisma Decimal(10, 2); export numeric(10,2)
- TransportMaintenanceLog.cost: Prisma Decimal(10, 2); export numeric(10,2)
- Event.id: Prisma uuid; export text
- Event.institutionId: Prisma uuid; export text
- Event.hostTeacherId: Prisma uuid; export text
- ResourceBooking.id: Prisma uuid; export text
- MentoringRecord.id: Prisma uuid; export text
- MentoringRecord.mentorTeacherId: Prisma uuid; export text
- LogBookEntry.id: Prisma uuid; export text
- Feedback.id: Prisma uuid; export text
- ParentTeacherMeeting.teacherId: Prisma uuid; export text
- ParentTeacherMeeting.guardianId: Prisma uuid; export text
- ApprovalRequest.id: Prisma uuid; export text
- ApprovalRequest.institutionId: Prisma uuid; export text
- ApprovalRequest.userId: Prisma uuid; export text
- ApprovalRequest.reviewedByUserId: Prisma uuid; export text
- StudentImportFeeDetail.academicYearId: Prisma uuid; export text
- StudentImportFeeDetail.totalAmount: Prisma Decimal(12, 2); export numeric(12,2)
- StudentImportFeeDetail.suppliedHistoricalPaid: Prisma Decimal(12, 2); export numeric(12,2)
- StudentImportFeeDetail.suppliedBalance: Prisma Decimal(12, 2); export numeric(12,2)
- StudentFeeAssignment.academicYearId: Prisma uuid; export text
- StudentFeeAssignment.invoiceId: Prisma uuid; export text
- StudentFeeOpeningBalance.amount: Prisma Decimal(12, 2); export numeric(12,2)
- SubscriptionPlan.price: Prisma Decimal(12, 2); export numeric(12,2)
- Invoice.subtotal: Prisma Decimal(12, 2); export numeric(12,2)
- Invoice.tax: Prisma Decimal(12, 2); export numeric(12,2)
- Invoice.total: Prisma Decimal(12, 2); export numeric(12,2)
- Payment.amount: Prisma Decimal(12, 2); export numeric(12,2)
- InstitutionUsageMetric.value: Prisma Decimal(20, 4); export numeric(20,4)
- StudentBiometricCredential.credentialType: Prisma text; export character varying(32)
- StudentBiometricCredential.credentialValue: Prisma text; export character varying(128)
- StudentBiometricCredential.status: Prisma text; export character varying(32)
- BiometricDevice.deviceId: Prisma text; export character varying(64)
- BiometricDevice.apiKeyHash: Prisma text; export character varying(64)
- BiometricDevice.deviceName: Prisma text; export character varying(128)
- BiometricDevice.gateName: Prisma text; export character varying(128)
- BiometricDevice.directionMode: Prisma text; export character varying(16)
- BiometricDevice.firmwareVersion: Prisma text; export character varying(64)
- BiometricEventReceipt.eventId: Prisma text; export character varying(64)
- BiometricEventReceipt.deviceId: Prisma text; export character varying(64)
- BiometricEventReceipt.authMethod: Prisma text; export character varying(32)
- BiometricEventReceipt.identifier: Prisma text; export character varying(128)
- BiometricEventReceipt.status: Prisma text; export character varying(32)
- BiometricUnknownScan.deviceId: Prisma text; export character varying(64)
- BiometricUnknownScan.eventId: Prisma text; export character varying(64)
- BiometricUnknownScan.authMethod: Prisma text; export character varying(32)
- BiometricUnknownScan.identifier: Prisma text; export character varying(128)
- BiometricUnknownScan.gateName: Prisma text; export character varying(128)
- TeacherPortalSession.expiresAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- TeacherPortalSession.revokedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- TeacherPortalSession.createdAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- TeacherPortalSession.updatedAt: Prisma timestamp(3) without time zone; export timestamp with time zone
- Expense.amount: Prisma Decimal(12, 2); export numeric(12,2)
- LibraryPolicy.dailyOverdueFine: Prisma Decimal(10, 2); export numeric(10,2)
- LibraryPolicy.lostBookFineMultiplier: Prisma Decimal(5, 2); export numeric(5,2)
- LibraryPolicy.lostBookProcessingFee: Prisma Decimal(10, 2); export numeric(10,2)
- LibraryBook.price: Prisma Decimal(10, 2); export numeric(10,2)
- LibraryIssue.fineAmount: Prisma Decimal(10, 2); export numeric(10,2)
- InventoryItem.currentStock: Prisma Decimal(12, 2); export numeric(12,2)
- InventoryItem.minStockLevel: Prisma Decimal(12, 2); export numeric(12,2)
- InventoryItem.reorderQuantity: Prisma Decimal(12, 2); export numeric(12,2)
- InventoryItem.unitCost: Prisma Decimal(12, 2); export numeric(12,2)
- InventoryStockMovement.quantity: Prisma Decimal(12, 2); export numeric(12,2)
- InventoryStockMovement.balanceAfter: Prisma Decimal(12, 2); export numeric(12,2)
- InventoryStockMovement.unitCost: Prisma Decimal(12, 2); export numeric(12,2)
- PurchaseRequest.estimatedTotal: Prisma Decimal(12, 2); export numeric(12,2)
- PurchaseOrder.totalAmount: Prisma Decimal(12, 2); export numeric(12,2)
- PurchaseOrderItem.quantityOrdered: Prisma Decimal(12, 2); export numeric(12,2)
- PurchaseOrderItem.quantityReceived: Prisma Decimal(12, 2); export numeric(12,2)
- PurchaseOrderItem.unitCost: Prisma Decimal(12, 2); export numeric(12,2)
- PurchaseOrderItem.lineTotal: Prisma Decimal(12, 2); export numeric(12,2)
- FixedAsset.purchaseCost: Prisma Decimal(12, 2); export numeric(12,2)
- AssetMaintenanceLog.cost: Prisma Decimal(12, 2); export numeric(12,2)


### Nullability differences
- Institution.type: Prisma nullable=False; export nullable=True
- Institution.status: Prisma nullable=False; export nullable=True
- Institution.country: Prisma nullable=False; export nullable=True
- Institution.code: Prisma nullable=True; export nullable=False
- User.fullName: Prisma nullable=True; export nullable=False
- User.role: Prisma nullable=True; export nullable=False
- AcademicYear.status: Prisma nullable=False; export nullable=True
- AcademicYear.updatedAt: Prisma nullable=False; export nullable=True
- Course.degreeType: Prisma nullable=False; export nullable=True
- Course.durationYears: Prisma nullable=False; export nullable=True
- Course.totalCredits: Prisma nullable=False; export nullable=True
- Course.status: Prisma nullable=False; export nullable=True
- Course.updatedAt: Prisma nullable=False; export nullable=True
- Subject.courseId: Prisma nullable=True; export nullable=False
- Subject.code: Prisma nullable=True; export nullable=False
- Subject.type: Prisma nullable=False; export nullable=True
- Subject.hoursPerWeek: Prisma nullable=False; export nullable=True
- Subject.semester: Prisma nullable=True; export nullable=False
- Subject.status: Prisma nullable=False; export nullable=True
- Subject.updatedAt: Prisma nullable=False; export nullable=True
- Staff.departmentId: Prisma nullable=False; export nullable=True
- Student.admissionDate: Prisma nullable=True; export nullable=False
- TimetableSlot.courseId: Prisma nullable=True; export nullable=False
- TimetableSlot.semester: Prisma nullable=True; export nullable=False
- TimetableSlot.section: Prisma nullable=True; export nullable=False
- TimetableSlot.startTime: Prisma nullable=True; export nullable=False
- TimetableSlot.endTime: Prisma nullable=True; export nullable=False
- TimetableSlot.roomNumber: Prisma nullable=True; export nullable=False
- TimetableSlot.status: Prisma nullable=False; export nullable=True
- TimetableSlot.updatedAt: Prisma nullable=False; export nullable=True
- PromotionBatch.sourceClassId: Prisma nullable=False; export nullable=True
- PromotionBatch.targetClassId: Prisma nullable=False; export nullable=True
- IssuedCertificate.issuedByUserId: Prisma nullable=False; export nullable=True
- FeePayment.paymentDate: Prisma nullable=True; export nullable=False
- FeePayment.paymentSource: Prisma nullable=True; export nullable=False
- HostelAllocation.bedId: Prisma nullable=False; export nullable=True
- HostelAllocation.roomId: Prisma nullable=False; export nullable=True
- TransportVehicle.driverName: Prisma nullable=True; export nullable=False
- InstitutionSubscription.institutionId: Prisma nullable=True; export nullable=False
- Invoice.institutionId: Prisma nullable=True; export nullable=False


### Enum differences
- InstitutionType: Prisma=[SCHOOL, COLLEGE, ACADEMY, OTHER], export=[SCHOOL, COLLEGE, OTHER, ACADEMY]
- DepartmentStatus: Prisma=[ACTIVE, INACTIVE], export=[ACTIVE, INACTIVE, ARCHIVED]
- SectionStatus: Prisma=[ACTIVE, INACTIVE], export=[ACTIVE, INACTIVE, ARCHIVED]
- EnrollmentStatus: Prisma=[ACTIVE, COMPLETED, PROMOTED, DETAINED, DISCONTINUED], export=[]
- TimetableSlotStatus: Prisma=[ACTIVE, CANCELLED, RESCHEDULED], export=[]
- PromotionBatchStatus: Prisma=[DRAFT, ELIGIBILITY_CHECKED, UNDER_REVIEW, APPROVED, EXECUTING, COMPLETED, EXECUTED, REJECTED, CANCELLED], export=[DRAFT, IN_REVIEW, APPROVED, REJECTED, EXECUTED, CANCELLED, COMPLETED]
- PromotionDecision: Prisma=[PROMOTED, PROMOTED_WITH_BACKLOG, DETAINED, HELD, DISCONTINUED, REPEAT_SEMESTER], export=[ELIGIBLE, CONDITIONALLY_ELIGIBLE, DETAINED, ON_HOLD, EXEMPTED]
- PromotionRecordStatus: Prisma=[PENDING, APPROVED, OVERRIDDEN, REJECTED, EXECUTED], export=[PENDING, APPROVED, REJECTED, OVERRIDDEN]
- CertificateType: Prisma=[BONAFIDE, TRANSFER_CERTIFICATE, COURSE_COMPLETION, PROVISIONAL_DEGREE, DEGREE_CERTIFICATE, MIGRATION_CERTIFICATE, CHARACTER_CERTIFICATE, RANK_CERTIFICATE, TRANSCRIPT_SUMMARY, OTHER], export=[BONAFIDE, TRANSFER_CERTIFICATE, CHARACTER, COURSE_COMPLETION, DEGREE, PROVISIONAL_DEGREE, TRANSCRIPT, CUSTOM]
- CertificateApplicationStatus: Prisma=[SUBMITTED, UNDER_VERIFICATION, DOCUMENTS_REQUIRED, APPROVED, REJECTED, ISSUED, CANCELLED], export=[SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED, GENERATED, DISPATCHED]
- IssuedCertificateStatus: Prisma=[ACTIVE, REISSUED, REVOKED, EXPIRED], export=[ACTIVE, REVOKED, EXPIRED, SUPERSEDED]
- StudentStatus: export-only enum [ACTIVE, INACTIVE, SUSPENDED, ALUMNI, WITHDRAWN]


## 5. Keys, constraints, indexes

### Primary keys (187)
- "AttendanceCorrectionAudit"."AttendanceCorrectionAudit_pkey" (id)
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_pkey" (id)
- "AuditLog"."AuditLog_pkey" (id)
- "BillingHandoff"."BillingHandoff_pkey" (id)
- "CertificateApplication"."CertificateApplication_pkey" (id)
- "CertificateAuditLog"."CertificateAuditLog_pkey" (id)
- "CertificateNumberConfig"."CertificateNumberConfig_pkey" (id)
- "CertificateTemplate"."CertificateTemplate_pkey" (id)
- "Class"."Class_pkey" (id)
- "Department"."Department_pkey" (id)
- "ExamEligibilityOverride"."ExamEligibilityOverride_pkey" (id)
- "ExamHall"."ExamHall_pkey" (id)
- "ExamSubjectSlot"."ExamSubjectSlot_pkey" (id)
- "Examination"."Examination_pkey" (id)
- "FacultyAttendance"."FacultyAttendance_pkey" (id)
- "FacultySubjectAssignment"."FacultySubjectAssignment_pkey" (id)
- "GradingScale"."GradingScale_pkey" (id)
- "Guardian"."Guardian_pkey" (id)
- "IAAssessment"."IAAssessment_pkey" (id)
- "IAComponent"."IAComponent_pkey" (id)
- "InstitutionAdminInvitation"."InstitutionAdminInvitation_pkey" (id)
- "InstitutionBranding"."InstitutionBranding_pkey" ("institutionId")
- "InstitutionDeletionRequest"."InstitutionDeletionRequest_pkey" (id)
- "InstitutionDomain"."InstitutionDomain_pkey" (id)
- "InstitutionFeatureOverride"."InstitutionFeatureOverride_pkey" ("institutionId", "featureId")
- "InstitutionMembership"."InstitutionMembership_pkey" (id)
- "InstitutionStorageUsage"."InstitutionStorageUsage_pkey" ("institutionId")
- "InstitutionSubscription"."InstitutionSubscription_pkey" (id)
- "InstitutionUsageMetric"."InstitutionUsageMetric_pkey" (id)
- "Institution"."Institution_pkey" (id)
- "Invoice"."Invoice_pkey" (id)
- "IssuedCertificate"."IssuedCertificate_pkey" (id)
- "LoginRateLimit"."LoginRateLimit_pkey" (id)
- "MarksAuditLog"."MarksAuditLog_pkey" (id)
- "MarksSheet"."MarksSheet_pkey" (id)
- "MembershipRole"."MembershipRole_pkey" ("membershipId", "roleId")
- "OtpRateLimit"."OtpRateLimit_pkey" (mobile)
- "OtpToken"."OtpToken_pkey" (id)
- "Payment"."Payment_pkey" (id)
- "PendingRegistration"."PendingRegistration_pkey" (id)
- "PeriodConfig"."PeriodConfig_pkey" (id)
- "Permission"."Permission_pkey" (id)
- "PlanFeature"."PlanFeature_pkey" ("planId", "featureId")
- "PlatformAdminMfa"."PlatformAdminMfa_pkey" (id)
- "PlatformFeature"."PlatformFeature_pkey" (id)
- "PlatformNotificationTarget"."PlatformNotificationTarget_pkey" ("notificationId", "institutionId")
- "PlatformNotification"."PlatformNotification_pkey" (id)
- "PlatformSetting"."PlatformSetting_pkey" (key)
- "PromotionAuditLog"."PromotionAuditLog_pkey" (id)
- "PromotionBatch"."PromotionBatch_pkey" (id)
- "PromotionHistory"."PromotionHistory_pkey" (id)
- "PromotionPolicy"."PromotionPolicy_pkey" (id)
- "PromotionStudentRecord"."PromotionStudentRecord_pkey" (id)
- "ResultAuditLog"."ResultAuditLog_pkey" (id)
- "ResultBatch"."ResultBatch_pkey" (id)
- "RolePermission"."RolePermission_pkey" ("roleId", "permissionId")
- "Role"."Role_pkey" (id)
- "Section"."Section_pkey" (id)
- "Staff"."Staff_pkey" (id)
- "StorageUploadReservation"."StorageUploadReservation_pkey" (id)
- "StudentAssessmentMark"."StudentAssessmentMark_pkey" (id)
- "StudentAttendance"."StudentAttendance_pkey" (id)
- "StudentComponentScore"."StudentComponentScore_pkey" (id)
- "StudentEnrollmentHistory"."StudentEnrollmentHistory_pkey" (id)
- "StudentGuardian"."StudentGuardian_pkey" ("studentId", "guardianId")
- "StudentSemesterResult"."StudentSemesterResult_pkey" (id)
- "StudentSubjectResult"."StudentSubjectResult_pkey" (id)
- "SubscriptionCheckoutRequest"."SubscriptionCheckoutRequest_pkey" (id)
- "SubscriptionEvent"."SubscriptionEvent_pkey" (id)
- "SubscriptionPlan"."SubscriptionPlan_pkey" (id)
- "SupportAccessSession"."SupportAccessSession_pkey" (id)
- "SupportTicketNote"."SupportTicketNote_pkey" (id)
- "SupportTicket"."SupportTicket_pkey" (id)
- "User"."User_pkey" (id)
- _prisma_migrations._prisma_migrations_pkey (id)
- academic_holidays.academic_holidays_pkey (id)
- academic_terms.academic_terms_pkey (id)
- academic_years.academic_years_pkey (id)
- admission_applications.admission_applications_pkey (id)
- admission_enquiries.admission_enquiries_pkey (id)
- approval_requests.approval_requests_pkey (id)
- assessment_records.assessment_records_pkey (id)
- asset_maintenance_logs.asset_maintenance_logs_pkey (id)
- assignment_submissions.assignment_submissions_pkey (id)
- assignments.assignments_pkey (id)
- attendance_records.attendance_records_pkey (id)
- audit_logs.audit_logs_pkey (id)
- biometric_devices.biometric_devices_pkey (id)
- biometric_event_receipts.biometric_event_receipts_pkey (id)
- biometric_unknown_scans.biometric_unknown_scans_pkey (id)
- campus_in_out_logs.campus_in_out_logs_pkey (id)
- cashier_daily_settlements.cashier_daily_settlements_pkey (id)
- cashier_settlement_adjustments.cashier_settlement_adjustments_pkey (id)
- courses.courses_pkey (id)
- division_memberships.division_memberships_pkey (id)
- elective_courses.elective_courses_pkey (id)
- elective_selections.elective_selections_pkey (id)
- email_outbox_jobs.email_outbox_jobs_pkey (id)
- enrollments.enrollments_pkey (id)
- events.events_pkey (id)
- exam_admit_cards.exam_admit_cards_pkey (id)
- exam_results.exam_results_pkey (id)
- exam_schedules.exam_schedules_pkey (id)
- exam_slots.exam_slots_pkey (id)
- expense_categories.expense_categories_pkey (id)
- expense_vendors.expense_vendors_pkey (id)
- expenses.expenses_pkey (id)
- fee_heads.fee_heads_pkey (id)
- fee_invoice_items.fee_invoice_items_pkey (id)
- fee_invoices.fee_invoices_pkey (id)
- fee_payments.fee_payments_pkey (id)
- fee_receipt_configs.fee_receipt_configs_pkey (id)
- fee_receipt_sequences.fee_receipt_sequences_pkey (id)
- fee_receipts.fee_receipts_pkey (id)
- fee_signature_assets.fee_signature_assets_pkey (id)
- feedback.feedback_pkey (id)
- fixed_assets.fixed_assets_pkey (id)
- goods_receipt_notes.goods_receipt_notes_pkey (id)
- guardian_accounts.guardian_accounts_pkey (id)
- guardian_links.guardian_links_pkey (id)
- hostel_allocations.hostel_allocations_pkey (id)
- hostel_attendance.hostel_attendance_pkey (id)
- hostel_beds.hostel_beds_pkey (id)
- hostel_blocks.hostel_blocks_pkey (id)
- hostel_leave_requests.hostel_leave_requests_pkey (id)
- hostel_maintenance_tickets.hostel_maintenance_tickets_pkey (id)
- hostel_rooms.hostel_rooms_pkey (id)
- institution_divisions.institution_divisions_pkey (id)
- institutions.institutions_pkey (id)
- inventory_categories.inventory_categories_pkey (id)
- inventory_items.inventory_items_pkey (id)
- inventory_stock_movements.inventory_stock_movements_pkey (id)
- inventory_suppliers.inventory_suppliers_pkey (id)
- library_book_copies.library_book_copies_pkey (id)
- library_books.library_books_pkey (id)
- library_issues.library_issues_pkey (id)
- library_policies.library_policies_pkey (id)
- library_reservations.library_reservations_pkey (id)
- lms_course_materials.lms_course_materials_pkey (id)
- log_book_entries.log_book_entries_pkey (id)
- mentoring_records.mentoring_records_pkey (id)
- notification_delivery_logs.notification_delivery_logs_pkey (id)
- notification_recipients.notification_recipients_pkey (id)
- notifications.notifications_pkey (id)
- otp_rate_limits.otp_rate_limits_pkey (key)
- parent_teacher_meetings.parent_teacher_meetings_pkey (id)
- purchase_order_items.purchase_order_items_pkey (id)
- purchase_orders.purchase_orders_pkey (id)
- purchase_requests.purchase_requests_pkey (id)
- quiz_attempts.quiz_attempts_pkey (id)
- quiz_questions.quiz_questions_pkey (id)
- quizzes.quizzes_pkey (id)
- resource_bookings.resource_bookings_pkey (id)
- school_policies.school_policies_pkey (id)
- staff_division_assignments.staff_division_assignments_pkey (id)
- student_biometric_credentials.student_biometric_credentials_pkey (id)
- student_discipline_records.student_discipline_records_pkey (id)
- student_documents.student_documents_pkey (id)
- student_fee_assignments.student_fee_assignments_pkey (id)
- student_fee_opening_balances.student_fee_opening_balances_pkey (id)
- student_health_incidents.student_health_incidents_pkey (id)
- student_import_fee_details.student_import_fee_details_pkey (id)
- student_import_jobs.student_import_jobs_pkey (id)
- student_import_records.student_import_records_pkey (id)
- students.students_pkey (id)
- subjects.subjects_pkey (id)
- teacher_bank_information.teacher_bank_information_pkey (id)
- teacher_documents.teacher_documents_pkey (id)
- teacher_portal_seed_batches.teacher_portal_seed_batches_pkey (seed_batch_id)
- teacher_portal_seed_records.teacher_portal_seed_records_pkey (seed_batch_id, table_name, record_id)
- teacher_portal_seed_state.teacher_portal_seed_state_pkey (seed_key, record_type, record_id)
- teacher_portal_sessions.teacher_portal_sessions_pkey (id)
- teacher_profile_correction_requests.teacher_profile_correction_requests_pkey (id)
- teacher_qualifications.teacher_qualifications_pkey (id)
- teacher_sessions.teacher_sessions_pkey (id)
- teachers.teachers_pkey (id)
- timetable_revisions.timetable_revisions_pkey (id)
- timetable_slots.timetable_slots_pkey (id)
- timetable_substitutions.timetable_substitutions_pkey (id)
- transport_allocations.transport_allocations_pkey (id)
- transport_maintenance_logs.transport_maintenance_logs_pkey (id)
- transport_route_stops.transport_route_stops_pkey (id)
- transport_routes.transport_routes_pkey (id)
- transport_vehicles.transport_vehicles_pkey (id)
- user_role_assignments.user_role_assignments_pkey (id)
- users.users_pkey (id)
- visitor_passes.visitor_passes_pkey (id)

### Unique constraints (82)
- "AttendanceCorrectionAudit"."AttendanceCorrectionAudit_id_institutionId_key" (id, "institutionId")
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_id_institutionId_key" (id, "institutionId")
- "CertificateApplication"."CertificateApplication_id_institutionId_key" (id, "institutionId")
- "CertificateApplication"."CertificateApplication_institutionId_applicationNumber_key" ("institutionId", "applicationNumber")
- "CertificateAuditLog"."CertificateAuditLog_id_institutionId_key" (id, "institutionId")
- "CertificateNumberConfig"."CertificateNumberConfig_id_institutionId_key" (id, "institutionId")
- "CertificateNumberConfig"."CertificateNumberConfig_institutionId_certificateType_templ_key" ("institutionId", "certificateType", "templateId")
- "Class"."Class_id_divisionId_institutionId_key" (id, "divisionId", "institutionId")
- "ExamEligibilityOverride"."ExamEligibilityOverride_id_institutionId_key" (id, "institutionId")
- "ExamHall"."ExamHall_id_institutionId_key" (id, "institutionId")
- "ExamHall"."ExamHall_institutionId_code_key" ("institutionId", code)
- "ExamSubjectSlot"."ExamSubjectSlot_id_examinationId_institutionId_key" (id, "examinationId", "institutionId")
- "ExamSubjectSlot"."ExamSubjectSlot_id_institutionId_key" (id, "institutionId")
- "Examination"."Examination_id_institutionId_key" (id, "institutionId")
- "Examination"."Examination_institutionId_code_key" ("institutionId", code)
- "FacultyAttendance"."FacultyAttendance_id_institutionId_key" (id, "institutionId")
- "FacultyAttendance"."FacultyAttendance_staffId_date_key" ("staffId", date)
- "FacultySubjectAssignment"."FacultySubjectAssignment_academicYearId_staffId_subjectId_s_key" ("academicYearId", "staffId", "subjectId", "sectionId")
- "FacultySubjectAssignment"."FacultySubjectAssignment_id_institutionId_key" (id, "institutionId")
- "GradingScale"."GradingScale_id_institutionId_key" (id, "institutionId")
- "GradingScale"."GradingScale_institutionId_courseId_grade_key" ("institutionId", "courseId", grade)
- "Guardian"."Guardian_id_institutionId_key" (id, "institutionId")
- "Guardian"."Guardian_institutionId_guardianUniqueId_key" ("institutionId", "guardianUniqueId")
- "Guardian"."Guardian_userId_key" ("userId")
- "IAAssessment"."IAAssessment_id_institutionId_key" (id, "institutionId")
- "IAAssessment"."IAAssessment_sectionId_subjectId_code_key" ("sectionId", "subjectId", code)
- "IAComponent"."IAComponent_assessmentId_name_key" ("assessmentId", name)
- "IAComponent"."IAComponent_id_institutionId_key" (id, "institutionId")
- "IssuedCertificate"."IssuedCertificate_verificationCode_key" ("verificationCode")
- "MarksAuditLog"."MarksAuditLog_id_institutionId_key" (id, "institutionId")
- "MarksSheet"."MarksSheet_id_institutionId_key" (id, "institutionId")
- "PeriodConfig"."PeriodConfig_academicYearId_periodNumber_key" ("academicYearId", "periodNumber")
- "PeriodConfig"."PeriodConfig_id_institutionId_key" (id, "institutionId")
- "PromotionAuditLog"."PromotionAuditLog_id_institutionId_key" (id, "institutionId")
- "PromotionHistory"."PromotionHistory_id_institutionId_key" (id, "institutionId")
- "PromotionHistory"."PromotionHistory_promotionRecordId_institutionId_key" ("promotionRecordId", "institutionId")
- "PromotionHistory"."PromotionHistory_promotionRecordId_key" ("promotionRecordId")
- "ResultAuditLog"."ResultAuditLog_id_institutionId_key" (id, "institutionId")
- "ResultBatch"."ResultBatch_id_institutionId_key" (id, "institutionId")
- "ResultBatch"."ResultBatch_institutionId_batchNumber_key" ("institutionId", "batchNumber")
- "StudentAssessmentMark"."StudentAssessmentMark_id_institutionId_key" (id, "institutionId")
- "StudentAssessmentMark"."StudentAssessmentMark_marksSheetId_studentId_key" ("marksSheetId", "studentId")
- "StudentAttendance"."StudentAttendance_id_institutionId_key" (id, "institutionId")
- "StudentComponentScore"."StudentComponentScore_assessmentMarkId_componentId_key" ("assessmentMarkId", "componentId")
- "StudentComponentScore"."StudentComponentScore_id_institutionId_key" (id, "institutionId")
- "StudentSemesterResult"."StudentSemesterResult_id_institutionId_key" (id, "institutionId")
- "StudentSemesterResult"."StudentSemesterResult_resultBatchId_studentId_key" ("resultBatchId", "studentId")
- "StudentSubjectResult"."StudentSubjectResult_id_institutionId_key" (id, "institutionId")
- "StudentSubjectResult"."StudentSubjectResult_semesterResultId_subjectId_key" ("semesterResultId", "subjectId")
- academic_years."academic_years_id_institutionId_uq" (id, "institutionId")
- biometric_devices.biometric_devices_device_id_key ("deviceId")
- biometric_event_receipts.biometric_event_receipts_event_id_unique ("institutionId", "eventId")
- biometric_unknown_scans.biometric_unknown_scans_event_id_unique ("institutionId", "eventId")
- cashier_daily_settlements."cashier_daily_settlements_id_institutionId_key" (id, "institutionId")
- cashier_daily_settlements."cashier_daily_settlements_institutionId_businessDate_scopeK_key" ("institutionId", "businessDate", "scopeKey")
- division_memberships."division_memberships_userId_divisionId_roleId_key" ("userId", "divisionId", "roleId")
- enrollments."enrollments_id_divisionId_institutionId_key" (id, "divisionId", "institutionId")
- fee_heads."fee_heads_institutionId_code_key" ("institutionId", code)
- fee_receipt_configs."fee_receipt_configs_institutionId_key" ("institutionId")
- fee_receipt_sequences."fee_receipt_sequences_institutionId_periodKey_key" ("institutionId", "periodKey")
- fee_signature_assets."fee_signature_assets_id_institutionId_key" (id, "institutionId")
- fee_signature_assets."fee_signature_assets_institutionId_sha256_key" ("institutionId", sha256)
- hostel_attendance."hostel_attendance_institutionId_studentId_date_key" ("institutionId", "studentId", date)
- hostel_beds."hostel_beds_roomId_bedNumber_key" ("roomId", "bedNumber")
- hostel_blocks."hostel_blocks_institutionId_name_key" ("institutionId", name)
- hostel_leave_requests."hostel_leave_requests_approvalRequestId_key" ("approvalRequestId")
- hostel_rooms."hostel_rooms_blockId_roomNumber_key" ("blockId", "roomNumber")
- institution_divisions."institution_divisions_id_institutionId_key" (id, "institutionId")
- institution_divisions."institution_divisions_institutionId_code_key" ("institutionId", code)
- institution_divisions."institution_divisions_institutionId_slug_key" ("institutionId", slug)
- staff_division_assignments."staff_division_assignments_staffId_divisionId_key" ("staffId", "divisionId")
- student_fee_assignments."student_fee_assignments_id_institutionId_key" (id, "institutionId")
- student_fee_assignments."student_fee_assignments_institutionId_studentId_academicYea_key" ("institutionId", "studentId", "academicYearId", "feeKey")
- student_fee_assignments."student_fee_assignments_invoiceId_institutionId_studentId_key" ("invoiceId", "institutionId", "studentId")
- student_fee_assignments."student_fee_assignments_invoiceId_key" ("invoiceId")
- student_fee_assignments."student_fee_assignments_sourceFeeDetailId_institutionUuid_key" ("sourceFeeDetailId", "institutionUuid")
- student_fee_assignments."student_fee_assignments_sourceFeeDetailId_key" ("sourceFeeDetailId")
- student_fee_opening_balances."student_fee_opening_balances_assignmentId_institutionId_key" ("assignmentId", "institutionId")
- student_fee_opening_balances."student_fee_opening_balances_assignmentId_key" ("assignmentId")
- student_import_fee_details."student_import_fee_details_id_institutionId_key" (id, "institutionId")
- student_import_fee_details."student_import_fee_details_studentImportRecordId_institutio_key" ("studentImportRecordId", "institutionId")
- teacher_portal_sessions.teacher_portal_sessions_token_hash_key (token_hash)

### Indexes (474)
- "AttendanceCorrectionAudit_attendanceId_institutionId_idx_0" ON "AttendanceCorrectionAudit" USING btree ("attendanceId", "institutionId"))
- "AttendanceCorrectionAudit_correctedByUserId_idx_2" ON "AttendanceCorrectionAudit" USING btree ("correctedByUserId"))
- "AttendanceCorrectionAudit_institutionId_correctedAt_idx_1" ON "AttendanceCorrectionAudit" USING btree ("institutionId", "correctedAt"))
- "AttendanceThresholdConfig_institutionId_courseId_classId_idx_1" ON "AttendanceThresholdConfig" USING btree ("institutionId", "courseId", "classId"))
- "AttendanceThresholdConfig_institutionId_isActive_idx_0" ON "AttendanceThresholdConfig" USING btree ("institutionId", "isActive"))
- "AuditLog_createdAt_idx" ON "AuditLog" USING btree ("createdAt"))
- "AuditLog_entity_entityId_idx" ON "AuditLog" USING btree (entity, "entityId"))
- "AuditLog_institutionId_createdAt_idx" ON "AuditLog" USING btree ("institutionId", "createdAt"))
- "AuditLog_requestId_idx" ON "AuditLog" USING btree ("requestId"))
- "AuditLog_userId_createdAt_idx" ON "AuditLog" USING btree ("userId", "createdAt"))
- "BillingHandoff_expiresAt_idx" ON "BillingHandoff" USING btree ("expiresAt"))
- UNIQUE "BillingHandoff_tokenHash_key" ON "BillingHandoff" USING btree ("tokenHash"))
- "BillingHandoff_user_inst_created_idx" ON "BillingHandoff" USING btree ("userId", "institutionId", "createdAt"))
- "CertificateApplication_approvedByUserId_idx_4" ON "CertificateApplication" USING btree ("approvedByUserId"))
- "CertificateApplication_institutionId_status_idx_0" ON "CertificateApplication" USING btree ("institutionId", status))
- "CertificateApplication_reviewedByUserId_idx_3" ON "CertificateApplication" USING btree ("reviewedByUserId"))
- "CertificateApplication_studentId_institutionId_idx_1" ON "CertificateApplication" USING btree ("studentId", "institutionId"))
- "CertificateApplication_templateId_institutionId_idx_2" ON "CertificateApplication" USING btree ("templateId", "institutionId"))
- "CertificateAuditLog_applicationId_institutionId_idx_0" ON "CertificateAuditLog" USING btree ("applicationId", "institutionId"))
- "CertificateAuditLog_institutionId_createdAt_idx_4" ON "CertificateAuditLog" USING btree ("institutionId", "createdAt"))
- "CertificateAuditLog_issuedCertificateId_institutionId_idx_1" ON "CertificateAuditLog" USING btree ("issuedCertificateId", "institutionId"))
- "CertificateAuditLog_performedByUserId_idx_3" ON "CertificateAuditLog" USING btree ("performedByUserId"))
- "CertificateAuditLog_studentId_institutionId_idx_2" ON "CertificateAuditLog" USING btree ("studentId", "institutionId"))
- "CertificateNumberConfig_institutionId_isActive_idx_1" ON "CertificateNumberConfig" USING btree ("institutionId", "isActive"))
- "CertificateNumberConfig_templateId_institutionId_idx_0" ON "CertificateNumberConfig" USING btree ("templateId", "institutionId"))
- "Class_institutionId_divisionId_idx" ON "Class" USING btree ("institutionId", "divisionId"))
- "Department_institutionId_divisionId_idx" ON "Department" USING btree ("institutionId", "divisionId"))
- "Department_institutionId_hodStaffId_idx" ON "Department" USING btree ("institutionId", "hodStaffId"))
- "ExamEligibilityOverride_approvedByUserId_idx_5" ON "ExamEligibilityOverride" USING btree ("approvedByUserId"))
- "ExamEligibilityOverride_examSubjectSlotId_institutionId_idx_3" ON "ExamEligibilityOverride" USING btree ("examSubjectSlotId", "institutionId"))
- "ExamEligibilityOverride_examinationId_studentId_idx_1" ON "ExamEligibilityOverride" USING btree ("examinationId", "studentId"))
- "ExamEligibilityOverride_institutionId_status_idx_0" ON "ExamEligibilityOverride" USING btree ("institutionId", status))
- "ExamEligibilityOverride_requestedByUserId_idx_4" ON "ExamEligibilityOverride" USING btree ("requestedByUserId"))
- "ExamEligibilityOverride_studentId_institutionId_idx_2" ON "ExamEligibilityOverride" USING btree ("studentId", "institutionId"))
- "ExamHall_institutionId_status_idx_0" ON "ExamHall" USING btree ("institutionId", status))
- "ExamSubjectSlot_classId_institutionId_idx_2" ON "ExamSubjectSlot" USING btree ("classId", "institutionId"))
- "ExamSubjectSlot_classId_sectionId_examDate_startTime_idx_8" ON "ExamSubjectSlot" USING btree ("classId", "sectionId", "examDate", "startTime"))
- "ExamSubjectSlot_examHallId_examDate_startTime_idx_7" ON "ExamSubjectSlot" USING btree ("examHallId", "examDate", "startTime"))
- "ExamSubjectSlot_examHallId_institutionId_idx_4" ON "ExamSubjectSlot" USING btree ("examHallId", "institutionId"))
- "ExamSubjectSlot_examinationId_institutionId_idx_0" ON "ExamSubjectSlot" USING btree ("examinationId", "institutionId"))
- "ExamSubjectSlot_institutionId_examDate_idx_6" ON "ExamSubjectSlot" USING btree ("institutionId", "examDate"))
- "ExamSubjectSlot_invigilatorStaffId_institutionId_idx_5" ON "ExamSubjectSlot" USING btree ("invigilatorStaffId", "institutionId"))
- "ExamSubjectSlot_sectionId_institutionId_idx_3" ON "ExamSubjectSlot" USING btree ("sectionId", "institutionId"))
- "ExamSubjectSlot_subjectId_institutionId_idx_1" ON "ExamSubjectSlot" USING btree ("subjectId", "institutionId"))
- "Examination_academicTermId_institutionId_idx_2" ON "Examination" USING btree ("academicTermId", "institutionId"))
- "Examination_academicYearId_institutionId_idx_1" ON "Examination" USING btree ("academicYearId", "institutionId"))
- "Examination_institutionId_status_idx_0" ON "Examination" USING btree ("institutionId", status))
- "FacultyAttendance_institutionId_date_idx_0" ON "FacultyAttendance" USING btree ("institutionId", date))
- "FacultyAttendance_staffId_institutionId_idx_1" ON "FacultyAttendance" USING btree ("staffId", "institutionId"))
- "FacultySubjectAssignment_institutionId_academicYearId_idx_1" ON "FacultySubjectAssignment" USING btree ("institutionId", "academicYearId"))
- "FacultySubjectAssignment_sectionId_institutionId_idx_3" ON "FacultySubjectAssignment" USING btree ("sectionId", "institutionId"))
- "FacultySubjectAssignment_staffId_academicYearId_idx_0" ON "FacultySubjectAssignment" USING btree ("staffId", "academicYearId"))
- "FacultySubjectAssignment_subjectId_institutionId_idx_2" ON "FacultySubjectAssignment" USING btree ("subjectId", "institutionId"))
- "GradingScale_courseId_institutionId_idx_1" ON "GradingScale" USING btree ("courseId", "institutionId"))
- "GradingScale_institutionId_isActive_idx_0" ON "GradingScale" USING btree ("institutionId", "isActive"))
- "Guardian_institutionId_phone_idx_1" ON "Guardian" USING btree ("institutionId", phone))
- "Guardian_institutionId_status_idx_0" ON "Guardian" USING btree ("institutionId", status))
- "IAAssessment_academicYearId_institutionId_idx_1" ON "IAAssessment" USING btree ("academicYearId", "institutionId"))
- "IAAssessment_courseId_classId_sectionId_idx_2" ON "IAAssessment" USING btree ("courseId", "classId", "sectionId"))
- "IAAssessment_createdById_institutionId_idx_4" ON "IAAssessment" USING btree ("createdById", "institutionId"))
- "IAAssessment_institutionId_status_idx_0" ON "IAAssessment" USING btree ("institutionId", status))
- "IAAssessment_subjectId_institutionId_idx_3" ON "IAAssessment" USING btree ("subjectId", "institutionId"))
- "IAComponent_assessmentId_institutionId_idx_0" ON "IAComponent" USING btree ("assessmentId", "institutionId"))
- "IAComponent_institutionId_isActive_idx_1" ON "IAComponent" USING btree ("institutionId", "isActive"))
- "InstitutionAdminInvitation_expiresAt_idx" ON "InstitutionAdminInvitation" USING btree ("expiresAt"))
- "InstitutionAdminInvitation_institutionId_status_idx" ON "InstitutionAdminInvitation" USING btree ("institutionId", status))
- "InstitutionAdminInvitation_platformUserId_status_idx" ON "InstitutionAdminInvitation" USING btree ("platformUserId", status))
- UNIQUE "InstitutionAdminInvitation_tokenHash_key" ON "InstitutionAdminInvitation" USING btree ("tokenHash"))
- "InstitutionDeletionRequest_institutionId_status_idx" ON "InstitutionDeletionRequest" USING btree ("institutionId", status))
- "InstitutionDeletionRequest_status_scheduledFor_idx" ON "InstitutionDeletionRequest" USING btree (status, "scheduledFor"))
- UNIQUE "InstitutionDomain_domain_key" ON "InstitutionDomain" USING btree (domain))
- "InstitutionDomain_institutionId_status_idx" ON "InstitutionDomain" USING btree ("institutionId", status))
- UNIQUE "InstitutionDomain_verificationToken_key" ON "InstitutionDomain" USING btree ("verificationToken"))
- "InstitutionFeatureOverride_featureId_enabled_idx" ON "InstitutionFeatureOverride" USING btree ("featureId", enabled))
- UNIQUE "InstitutionMembership_id_institutionId_key" ON "InstitutionMembership" USING btree (id, "institutionId"))
- "InstitutionMembership_institutionId_status_idx" ON "InstitutionMembership" USING btree ("institutionId", status))
- UNIQUE "InstitutionMembership_userId_institutionId_key" ON "InstitutionMembership" USING btree ("userId", "institutionId"))
- "InstitutionSubscription_endsAt_idx" ON "InstitutionSubscription" USING btree ("endsAt"))
- "InstitutionSubscription_institutionId_status_idx" ON "InstitutionSubscription" USING btree ("institutionId", status))
- "InstitutionSubscription_status_startsAt_endsAt_createdAt_idx" ON "InstitutionSubscription" USING btree (status, "startsAt", "endsAt", "createdAt"))
- "InstitutionUsageMetric_institutionId_metric_measuredAt_idx" ON "InstitutionUsageMetric" USING btree ("institutionId", metric, "measuredAt"))
- UNIQUE "Institution_code_key" ON "Institution" USING btree (code))
- "Institution_createdAt_idx" ON "Institution" USING btree ("createdAt"))
- UNIQUE "Institution_slug_key" ON "Institution" USING btree (slug))
- "Institution_status_archivedAt_createdAt_idx" ON "Institution" USING btree (status, "archivedAt", "createdAt"))
- "Institution_status_idx" ON "Institution" USING btree (status))
- "Institution_type_idx" ON "Institution" USING btree (type))
- UNIQUE "Invoice_id_institutionId_key" ON "Invoice" USING btree (id, "institutionId"))
- "Invoice_institutionId_status_idx" ON "Invoice" USING btree ("institutionId", status))
- UNIQUE "Invoice_invoiceNumber_key" ON "Invoice" USING btree ("invoiceNumber"))
- "Invoice_issuedAt_idx" ON "Invoice" USING btree ("issuedAt"))
- UNIQUE "LoginRateLimit_key_key" ON "LoginRateLimit" USING btree (key))
- "LoginRateLimit_key_lockedUntil_idx" ON "LoginRateLimit" USING btree (key, "lockedUntil"))
- "MarksAuditLog_assessmentMarkId_institutionId_idx_0" ON "MarksAuditLog" USING btree ("assessmentMarkId", "institutionId"))
- "MarksAuditLog_changedByUserId_idx_1" ON "MarksAuditLog" USING btree ("changedByUserId"))
- "MarksAuditLog_institutionId_createdAt_idx_2" ON "MarksAuditLog" USING btree ("institutionId", "createdAt"))
- "MarksSheet_academicYearId_institutionId_idx_1" ON "MarksSheet" USING btree ("academicYearId", "institutionId"))
- "MarksSheet_courseId_classId_sectionId_idx_2" ON "MarksSheet" USING btree ("courseId", "classId", "sectionId"))
- "MarksSheet_evaluatedByStaffId_institutionId_idx_4" ON "MarksSheet" USING btree ("evaluatedByStaffId", "institutionId"))
- "MarksSheet_examSubjectSlotId_institutionId_idx_6" ON "MarksSheet" USING btree ("examSubjectSlotId", "institutionId"))
- "MarksSheet_examinationId_institutionId_idx_5" ON "MarksSheet" USING btree ("examinationId", "institutionId"))
- "MarksSheet_iaAssessmentId_institutionId_idx_7" ON "MarksSheet" USING btree ("iaAssessmentId", "institutionId"))
- "MarksSheet_institutionId_status_idx_0" ON "MarksSheet" USING btree ("institutionId", status))
- "MarksSheet_reviewedByUserId_idx_9" ON "MarksSheet" USING btree ("reviewedByUserId"))
- "MarksSheet_subjectId_institutionId_idx_3" ON "MarksSheet" USING btree ("subjectId", "institutionId"))
- "MarksSheet_submittedByUserId_idx_8" ON "MarksSheet" USING btree ("submittedByUserId"))
- "MembershipRole_roleId_institutionId_idx" ON "MembershipRole" USING btree ("roleId", "institutionId"))
- UNIQUE "OtpToken_mobile_key" ON "OtpToken" USING btree (mobile))
- UNIQUE "Payment_providerOrderId_key" ON "Payment" USING btree ("providerOrderId"))
- UNIQUE "Payment_providerReference_key" ON "Payment" USING btree ("providerReference"))
- "Payment_status_createdAt_idx" ON "Payment" USING btree (status, "createdAt"))
- "Payment_status_paidAt_createdAt_idx" ON "Payment" USING btree (status, "paidAt", "createdAt"))
- UNIQUE "PendingRegistration_mobile_key" ON "PendingRegistration" USING btree (mobile))
- "PeriodConfig_academicTermId_institutionId_idx_2" ON "PeriodConfig" USING btree ("academicTermId", "institutionId"))
- "PeriodConfig_academicYearId_institutionId_idx_1" ON "PeriodConfig" USING btree ("academicYearId", "institutionId"))
- "PeriodConfig_institutionId_isActive_idx_0" ON "PeriodConfig" USING btree ("institutionId", "isActive"))
- UNIQUE "Permission_code_key" ON "Permission" USING btree (code))
- "PlanFeature_featureId_idx" ON "PlanFeature" USING btree ("featureId"))
- "PlatformAdminMfa_userId_isEnrolled_idx" ON "PlatformAdminMfa" USING btree ("userId", "isEnrolled"))
- UNIQUE "PlatformAdminMfa_userId_key" ON "PlatformAdminMfa" USING btree ("userId"))
- UNIQUE "PlatformFeature_code_key" ON "PlatformFeature" USING btree (code))
- "PlatformNotificationTarget_institutionId_idx" ON "PlatformNotificationTarget" USING btree ("institutionId"))
- "PlatformNotification_status_scheduledAt_idx" ON "PlatformNotification" USING btree (status, "scheduledAt"))
- "PromotionAuditLog_institutionId_createdAt_idx_3" ON "PromotionAuditLog" USING btree ("institutionId", "createdAt"))
- "PromotionAuditLog_performedByUserId_idx_2" ON "PromotionAuditLog" USING btree ("performedByUserId"))
- "PromotionAuditLog_promotionBatchId_institutionId_idx_0" ON "PromotionAuditLog" USING btree ("promotionBatchId", "institutionId"))
- "PromotionAuditLog_studentId_institutionId_idx_1" ON "PromotionAuditLog" USING btree ("studentId", "institutionId"))
- "PromotionHistory_institutionId_promotedAt_idx_3" ON "PromotionHistory" USING btree ("institutionId", "promotedAt"))
- "PromotionHistory_promotionBatchId_institutionId_idx_2" ON "PromotionHistory" USING btree ("promotionBatchId", "institutionId"))
- "PromotionHistory_studentId_fromAcademicYearId_idx_0" ON "PromotionHistory" USING btree ("studentId", "fromAcademicYearId"))
- "PromotionHistory_studentId_toAcademicYearId_idx_1" ON "PromotionHistory" USING btree ("studentId", "toAcademicYearId"))
- "ResultAuditLog_changedByUserId_idx_2" ON "ResultAuditLog" USING btree ("changedByUserId"))
- "ResultAuditLog_institutionId_createdAt_idx_3" ON "ResultAuditLog" USING btree ("institutionId", "createdAt"))
- "ResultAuditLog_resultBatchId_institutionId_idx_0" ON "ResultAuditLog" USING btree ("resultBatchId", "institutionId"))
- "ResultAuditLog_semesterResultId_institutionId_idx_1" ON "ResultAuditLog" USING btree ("semesterResultId", "institutionId"))
- "ResultBatch_academicYearId_institutionId_idx_1" ON "ResultBatch" USING btree ("academicYearId", "institutionId"))
- "ResultBatch_approvedByUserId_idx_4" ON "ResultBatch" USING btree ("approvedByUserId"))
- "ResultBatch_courseId_classId_idx_2" ON "ResultBatch" USING btree ("courseId", "classId"))
- "ResultBatch_examinationId_institutionId_idx_3" ON "ResultBatch" USING btree ("examinationId", "institutionId"))
- "ResultBatch_institutionId_status_idx_0" ON "ResultBatch" USING btree ("institutionId", status))
- "RolePermission_permissionId_idx" ON "RolePermission" USING btree ("permissionId"))
- UNIQUE "Role_id_institutionId_key" ON "Role" USING btree (id, "institutionId"))
- UNIQUE "Role_institutionId_code_key" ON "Role" USING btree ("institutionId", code))
- "Role_institutionId_idx" ON "Role" USING btree ("institutionId"))
- "Section_institutionId_classTeacherStaffId_idx" ON "Section" USING btree ("institutionId", "classTeacherStaffId"))
- "Staff_departmentId_institutionId_idx" ON "Staff" USING btree ("departmentId", "institutionId"))
- UNIQUE "Staff_id_institutionId_key" ON "Staff" USING btree (id, "institutionId"))
- UNIQUE "Staff_institutionId_email_key" ON "Staff" USING btree ("institutionId", email))
- UNIQUE "Staff_institutionId_staffEmployeeId_key" ON "Staff" USING btree ("institutionId", "staffEmployeeId"))
- "Staff_institutionId_status_idx" ON "Staff" USING btree ("institutionId", status))
- UNIQUE "Staff_userId_key" ON "Staff" USING btree ("userId"))
- "StorageUploadReservation_expiresAt_idx" ON "StorageUploadReservation" USING btree ("expiresAt"))
- UNIQUE "StorageUploadReservation_institutionId_objectPath_key" ON "StorageUploadReservation" USING btree ("institutionId", "objectPath"))
- "StorageUploadReservation_institutionId_status_idx" ON "StorageUploadReservation" USING btree ("institutionId", status))
- "StudentAssessmentMark_institutionId_attendance_idx_2" ON "StudentAssessmentMark" USING btree ("institutionId", attendance))
- "StudentAssessmentMark_marksSheetId_institutionId_idx_1" ON "StudentAssessmentMark" USING btree ("marksSheetId", "institutionId"))
- "StudentAssessmentMark_studentId_institutionId_idx_0" ON "StudentAssessmentMark" USING btree ("studentId", "institutionId"))
- "StudentAttendance_institutionId_classId_sectionId_date_idx_0" ON "StudentAttendance" USING btree ("institutionId", "classId", "sectionId", date))
- "StudentAttendance_markedByStaffId_date_idx_2" ON "StudentAttendance" USING btree ("markedByStaffId", date))
- "StudentAttendance_studentId_date_idx_1" ON "StudentAttendance" USING btree ("studentId", date))
- "StudentAttendance_subjectId_institutionId_idx_3" ON "StudentAttendance" USING btree ("subjectId", "institutionId"))
- "StudentAttendance_timetableSlotId_institutionId_idx_4" ON "StudentAttendance" USING btree ("timetableSlotId", "institutionId"))
- "StudentComponentScore_assessmentMarkId_institutionId_idx_2" ON "StudentComponentScore" USING btree ("assessmentMarkId", "institutionId"))
- "StudentComponentScore_componentId_institutionId_idx_0" ON "StudentComponentScore" USING btree ("componentId", "institutionId"))
- "StudentComponentScore_studentId_institutionId_idx_1" ON "StudentComponentScore" USING btree ("studentId", "institutionId"))
- "StudentEnrollmentHistory_institutionId_divisionId_idx" ON "StudentEnrollmentHistory" USING btree ("institutionId", "divisionId"))
- "StudentGuardian_guardianId_institutionId_idx_0" ON "StudentGuardian" USING btree ("guardianId", "institutionId"))
- "StudentGuardian_studentId_institutionId_idx_1" ON "StudentGuardian" USING btree ("studentId", "institutionId"))
- "StudentSemesterResult_courseId_classId_sectionId_idx_2" ON "StudentSemesterResult" USING btree ("courseId", "classId", "sectionId"))
- "StudentSemesterResult_institutionId_status_idx_1" ON "StudentSemesterResult" USING btree ("institutionId", status))
- "StudentSemesterResult_resultBatchId_institutionId_idx_3" ON "StudentSemesterResult" USING btree ("resultBatchId", "institutionId"))
- "StudentSemesterResult_studentId_academicYearId_semester_idx_0" ON "StudentSemesterResult" USING btree ("studentId", "academicYearId", semester))
- "StudentSubjectResult_semesterResultId_institutionId_idx_2" ON "StudentSubjectResult" USING btree ("semesterResultId", "institutionId"))
- "StudentSubjectResult_studentId_subjectId_idx_0" ON "StudentSubjectResult" USING btree ("studentId", "subjectId"))
- "StudentSubjectResult_subjectId_institutionId_idx_1" ON "StudentSubjectResult" USING btree ("subjectId", "institutionId"))
- UNIQUE "SubscriptionCheckoutRequest_active_intent_key" ON "SubscriptionCheckoutRequest" USING btree ("institutionId", "intentHash") WHERE ((status)::text = ANY ((ARRAY['READY'::character varying, 'ORDER_CREATING'::character varying, 'ORDER_CREATED'::character varying, 'OUTCOME_UNKNOWN'::character varying])::text[])))
- "SubscriptionEvent_subscriptionId_createdAt_idx" ON "SubscriptionEvent" USING btree ("subscriptionId", "createdAt"))
- UNIQUE "SubscriptionPlan_code_key" ON "SubscriptionPlan" USING btree (code))
- "SubscriptionPlan_isActive_archivedAt_idx" ON "SubscriptionPlan" USING btree ("isActive", "archivedAt"))
- "SupportAccessSession_institutionId_status_expiresAt_idx" ON "SupportAccessSession" USING btree ("institutionId", status, "expiresAt"))
- "SupportTicketNote_ticketId_createdAt_idx" ON "SupportTicketNote" USING btree ("ticketId", "createdAt"))
- "SupportTicket_assignedToId_status_idx" ON "SupportTicket" USING btree ("assignedToId", status))
- "SupportTicket_createdAt_idx" ON "SupportTicket" USING btree ("createdAt"))
- "SupportTicket_institutionId_status_priority_idx" ON "SupportTicket" USING btree ("institutionId", status, priority))
- "SupportTicket_status_createdAt_idx" ON "SupportTicket" USING btree (status, "createdAt"))
- UNIQUE "SupportTicket_ticketNumber_key" ON "SupportTicket" USING btree ("ticketNumber"))
- "User_createdAt_idx" ON "User" USING btree ("createdAt"))
- UNIQUE "User_email_key" ON "User" USING btree (email))
- UNIQUE "User_email_lower_idx" ON "User" USING btree (lower(btrim(email))))
- "User_otpMobile_idx" ON users USING btree ("otpMobile"))
- UNIQUE "User_otpMobile_key" ON users USING btree ("otpMobile"))
- "User_platformRole_idx" ON "User" USING btree ("platformRole"))
- "User_status_idx" ON "User" USING btree (status))
- UNIQUE "academic_holidays_id_institutionId_key" ON academic_holidays USING btree (id, "institutionId"))
- "academic_holidays_institutionId_academicYearId_date_idx" ON academic_holidays USING btree ("institutionId", "academicYearId", date))
- "academic_holidays_institutionId_divisionId_idx" ON academic_holidays USING btree ("institutionId", "divisionId"))
- "academic_terms_academicYearId_idx" ON academic_terms USING btree ("academicYearId"))
- UNIQUE academic_terms_academic_year_name_lower_idx ON academic_terms USING btree ("academicYearId", lower(TRIM(BOTH FROM name))))
- "academic_terms_institutionId_idx" ON academic_terms USING btree ("institutionId"))
- academic_terms_institution_current_idx ON academic_terms USING btree ("institutionId", "isCurrent"))
- UNIQUE academic_terms_one_current_per_year_idx ON academic_terms USING btree ("academicYearId") WHERE ("isCurrent" = true))
- "academic_years_institutionId_idx" ON academic_years USING btree ("institutionId"))
- UNIQUE academic_years_institution_id_name_lower_idx ON academic_years USING btree ("institutionId", lower(TRIM(BOTH FROM name))))
- "admission_applications_academicYearId_institutionId_idx" ON admission_applications USING btree ("academicYearId", "institutionId"))
- UNIQUE "admission_applications_convertedStudentId_key" ON admission_applications USING btree ("convertedStudentId") WHERE ("convertedStudentId" IS NOT NULL))
- "admission_applications_courseId_institutionId_idx" ON admission_applications USING btree ("courseId", "institutionId"))
- UNIQUE "admission_applications_id_institutionId_key" ON admission_applications USING btree (id, "institutionId"))
- UNIQUE "admission_applications_institutionId_applicationNumber_key" ON admission_applications USING btree ("institutionId", "applicationNumber"))
- "admission_applications_institutionId_status_idx" ON admission_applications USING btree ("institutionId", status))
- UNIQUE "admission_enquiries_id_institutionId_key" ON admission_enquiries USING btree (id, "institutionId"))
- UNIQUE "admission_enquiries_institutionId_enquiryNumber_key" ON admission_enquiries USING btree ("institutionId", "enquiryNumber"))
- "admission_enquiries_institutionId_followUpDate_idx" ON admission_enquiries USING btree ("institutionId", "followUpDate"))
- "admission_enquiries_institutionId_status_idx" ON admission_enquiries USING btree ("institutionId", status))
- "approval_requests_institutionId_requestType_createdAt_desc_idx" ON approval_requests USING btree ("institutionId", "requestType", "createdAt" DESC))
- "approval_requests_institutionId_requestType_status_idx" ON approval_requests USING btree ("institutionId", "requestType", status))
- "approval_requests_institutionId_userId_requestType_createdAt_de" ON approval_requests USING btree ("institutionId", "userId", "requestType", "createdAt" DESC))
- "approval_requests_userId_idx" ON approval_requests USING btree ("userId"))
- "assessment_records_institutionId_conductedDate_desc_idx" ON assessment_records USING btree ("institutionId", "conductedDate" DESC))
- "assessment_records_institutionId_studentId_subjectId_idx" ON assessment_records USING btree ("institutionId", "studentId", "subjectId"))
- "assessment_records_institutionId_subjectId_idx" ON assessment_records USING btree ("institutionId", "subjectId"))
- UNIQUE "asset_maintenance_logs_id_institutionId_key" ON asset_maintenance_logs USING btree (id, "institutionId"))
- "asset_maintenance_logs_institutionId_assetId_status_idx" ON asset_maintenance_logs USING btree ("institutionId", "assetId", status))
- UNIQUE "assignment_submissions_assignmentId_studentId_key" ON assignment_submissions USING btree ("assignmentId", "studentId"))
- "assignment_submissions_institutionId_assignmentId_idx" ON assignment_submissions USING btree ("institutionId", "assignmentId"))
- "assignment_submissions_institutionId_studentId_idx" ON assignment_submissions USING btree ("institutionId", "studentId"))
- "assignments_institutionId_createdAt_desc_idx" ON assignments USING btree ("institutionId", "createdAt" DESC))
- "assignments_institutionId_subjectId_idx" ON assignments USING btree ("institutionId", "subjectId"))
- "attendance_records_institutionId_date_desc_idx" ON attendance_records USING btree ("institutionId", date DESC))
- "attendance_records_institutionId_date_subjectId_idx" ON attendance_records USING btree ("institutionId", date, "subjectId"))
- "attendance_records_institutionId_studentId_date_idx" ON attendance_records USING btree ("institutionId", "studentId", date))
- "attendance_records_institutionId_subjectId_date_idx" ON attendance_records USING btree ("institutionId", "subjectId", date))
- "attendance_records_studentId_subjectId_idx" ON attendance_records USING btree ("studentId", "subjectId"))
- "audit_logs_createdAt_idx" ON audit_logs USING btree ("createdAt"))
- "audit_logs_institutionId_entityType_entityId_idx" ON audit_logs USING btree ("institutionId", "entityType", "entityId"))
- biometric_devices_institution_idx ON biometric_devices USING btree ("institutionId", "isActive"))
- biometric_event_receipts_event_idx ON biometric_event_receipts USING btree ("institutionId", "eventId"))
- biometric_event_receipts_time_idx ON biometric_event_receipts USING btree ("institutionId", "receivedAt"))
- biometric_unknown_scans_review_idx ON biometric_unknown_scans USING btree ("institutionId", reviewed))
- biometric_unknown_scans_time_idx ON biometric_unknown_scans USING btree ("institutionId", "scannedAt"))
- "campus_in_out_logs_institutionId_studentId_timestamp_idx" ON campus_in_out_logs USING btree ("institutionId", "studentId", "timestamp"))
- "cashier_daily_settlements_institutionId_settlementScope_busi_0" ON cashier_daily_settlements USING btree ("institutionId", "settlementScope", "businessDate"))
- "cashier_daily_settlements_institutionId_submittedAt_idx_1" ON cashier_daily_settlements USING btree ("institutionId", "submittedAt"))
- "cashier_settlement_adjustments_institutionId_businessDate_cr_0" ON cashier_settlement_adjustments USING btree ("institutionId", "businessDate", "createdAt"))
- "cashier_settlement_adjustments_settlementId_institutionId_id_1" ON cashier_settlement_adjustments USING btree ("settlementId", "institutionId"))
- UNIQUE "courses_institutionId_code_key" ON courses USING btree ("institutionId", code))
- "courses_institutionId_divisionId_idx" ON courses USING btree ("institutionId", "divisionId"))
- "division_memberships_divisionId_roleId_idx" ON division_memberships USING btree ("divisionId", "roleId"))
- "division_memberships_institutionId_userId_idx" ON division_memberships USING btree ("institutionId", "userId"))
- "elective_courses_institutionId_semester_idx" ON elective_courses USING btree ("institutionId", semester))
- "elective_selections_institutionId_studentId_idx" ON elective_selections USING btree ("institutionId", "studentId"))
- UNIQUE "elective_selections_studentId_electiveCourseId_key" ON elective_selections USING btree ("studentId", "electiveCourseId"))
- "email_outbox_jobs_institutionId_status_createdAt_idx" ON email_outbox_jobs USING btree ("institutionId", status, "createdAt"))
- "email_outbox_jobs_institutionId_studentImportRecordId_idx" ON email_outbox_jobs USING btree ("institutionId", "studentImportRecordId"))
- "email_outbox_jobs_status_nextRetryAt_idx" ON email_outbox_jobs USING btree (status, "nextRetryAt"))
- "enrollments_academicYearId_idx" ON enrollments USING btree ("academicYearId"))
- "enrollments_classId_divisionId_idx" ON enrollments USING btree ("classId", "divisionId"))
- "enrollments_institutionId_divisionId_idx" ON enrollments USING btree ("institutionId", "divisionId"))
- "enrollments_institutionId_studentId_idx" ON enrollments USING btree ("institutionId", "studentId"))
- "events_hostTeacherId_idx" ON events USING btree ("hostTeacherId"))
- "events_institutionId_eventDate_idx" ON events USING btree ("institutionId", "eventDate"))
- UNIQUE "exam_admit_cards_examScheduleId_studentId_key" ON exam_admit_cards USING btree ("examScheduleId", "studentId"))
- "exam_admit_cards_institutionId_studentId_idx" ON exam_admit_cards USING btree ("institutionId", "studentId"))
- "exam_results_institutionId_examScheduleId_subjectId_idx" ON exam_results USING btree ("institutionId", "examScheduleId", "subjectId"))
- "exam_results_institutionId_studentId_idx" ON exam_results USING btree ("institutionId", "studentId"))
- "exam_schedules_institutionId_semester_idx" ON exam_schedules USING btree ("institutionId", semester))
- "exam_slots_examScheduleId_idx" ON exam_slots USING btree ("examScheduleId"))
- UNIQUE "expense_categories_institutionId_code_key" ON expense_categories USING btree ("institutionId", code))
- "expense_categories_institutionId_isActive_idx" ON expense_categories USING btree ("institutionId", "isActive"))
- "expense_vendors_institutionId_isActive_idx" ON expense_vendors USING btree ("institutionId", "isActive"))
- UNIQUE "expense_vendors_institutionId_name_key" ON expense_vendors USING btree ("institutionId", name))
- "expenses_institutionId_expenseDate_idx" ON expenses USING btree ("institutionId", "expenseDate"))
- "expenses_institutionId_isArchived_idx" ON expenses USING btree ("institutionId", "isArchived"))
- "expenses_institutionId_paymentStatus_idx" ON expenses USING btree ("institutionId", "paymentStatus"))
- "expenses_institutionId_status_idx" ON expenses USING btree ("institutionId", status))
- "fee_heads_institutionId_isActive_sortOrder_idx_0" ON fee_heads USING btree ("institutionId", "isActive", "sortOrder"))
- "fee_invoice_items_invoiceId_idx" ON fee_invoice_items USING btree ("invoiceId"))
- "fee_invoices_institutionId_academicYearId_idx" ON fee_invoices USING btree ("institutionId", "academicYearId"))
- "fee_invoices_institutionId_divisionId_idx" ON fee_invoices USING btree ("institutionId", "divisionId"))
- UNIQUE "fee_invoices_institutionId_invoiceNumber_key" ON fee_invoices USING btree ("institutionId", "invoiceNumber"))
- "fee_invoices_institutionId_studentId_idx" ON fee_invoices USING btree ("institutionId", "studentId"))
- "fee_payments_institutionId_paymentDate_idx" ON fee_payments USING btree ("institutionId", "paymentDate"))
- "fee_payments_institutionId_studentId_idx" ON fee_payments USING btree ("institutionId", "studentId"))
- UNIQUE "fee_payments_transactionRef_key" ON fee_payments USING btree ("transactionRef"))
- UNIQUE "fee_receipts_feePaymentId_key" ON fee_receipts USING btree ("feePaymentId"))
- UNIQUE "fee_receipts_institutionId_receiptNumber_key" ON fee_receipts USING btree ("institutionId", "receiptNumber"))
- "fee_signature_assets_institutionId_isActive_idx_0" ON fee_signature_assets USING btree ("institutionId", "isActive"))
- "feedback_institutionId_studentId_idx" ON feedback USING btree ("institutionId", "studentId"))
- UNIQUE "fixed_assets_id_institutionId_key" ON fixed_assets USING btree (id, "institutionId"))
- UNIQUE "fixed_assets_institutionId_assetTag_key" ON fixed_assets USING btree ("institutionId", "assetTag"))
- "fixed_assets_institutionId_divisionId_idx" ON fixed_assets USING btree ("institutionId", "divisionId"))
- "fixed_assets_institutionId_status_idx" ON fixed_assets USING btree ("institutionId", status))
- UNIQUE "goods_receipt_notes_id_institutionId_key" ON goods_receipt_notes USING btree (id, "institutionId"))
- UNIQUE "goods_receipt_notes_institutionId_grnNumber_key" ON goods_receipt_notes USING btree ("institutionId", "grnNumber"))
- "goods_receipt_notes_institutionId_purchaseOrderId_idx" ON goods_receipt_notes USING btree ("institutionId", "purchaseOrderId"))
- "guardian_accounts_institutionId_idx" ON guardian_accounts USING btree ("institutionId"))
- UNIQUE "guardian_accounts_userId_key" ON guardian_accounts USING btree ("userId"))
- UNIQUE "guardian_links_guardianAccountId_studentId_key" ON guardian_links USING btree ("guardianAccountId", "studentId"))
- "guardian_links_studentId_idx" ON guardian_links USING btree ("studentId"))
- UNIQUE "hostel_allocations_bedId_key" ON hostel_allocations USING btree ("bedId"))
- "hostel_allocations_institutionId_idx" ON hostel_allocations USING btree ("institutionId"))
- "hostel_allocations_institutionId_status_idx" ON hostel_allocations USING btree ("institutionId", status))
- UNIQUE "hostel_allocations_studentId_key" ON hostel_allocations USING btree ("studentId"))
- "hostel_attendance_institutionId_date_idx_0" ON hostel_attendance USING btree ("institutionId", date))
- "hostel_attendance_institutionId_studentId_idx_1" ON hostel_attendance USING btree ("institutionId", "studentId"))
- "hostel_beds_institutionId_idx_0" ON hostel_beds USING btree ("institutionId"))
- "hostel_beds_roomId_idx_1" ON hostel_beds USING btree ("roomId"))
- "hostel_blocks_institutionId_idx_0" ON hostel_blocks USING btree ("institutionId"))
- "hostel_leave_requests_approvalRequestId_idx_2" ON hostel_leave_requests USING btree ("approvalRequestId"))
- "hostel_leave_requests_institutionId_departureDate_idx_1" ON hostel_leave_requests USING btree ("institutionId", "departureDate"))
- "hostel_leave_requests_institutionId_studentId_status_idx_0" ON hostel_leave_requests USING btree ("institutionId", "studentId", status))
- "hostel_maintenance_tickets_assignedToId_idx_3" ON hostel_maintenance_tickets USING btree ("assignedToId"))
- "hostel_maintenance_tickets_institutionId_blockId_idx_1" ON hostel_maintenance_tickets USING btree ("institutionId", "blockId"))
- "hostel_maintenance_tickets_institutionId_status_idx_0" ON hostel_maintenance_tickets USING btree ("institutionId", status))
- "hostel_maintenance_tickets_reportedById_idx_2" ON hostel_maintenance_tickets USING btree ("reportedById"))
- "hostel_rooms_blockId_idx_1" ON hostel_rooms USING btree ("blockId"))
- "hostel_rooms_institutionId_idx_0" ON hostel_rooms USING btree ("institutionId"))
- idx_teacher_sessions_token_hash ON teacher_sessions USING btree (session_token_hash))
- idx_teacher_sessions_user_id ON teacher_sessions USING btree (user_id))
- "institution_divisions_institutionId_status_idx" ON institution_divisions USING btree ("institutionId", status))
- UNIQUE institutions_code_key ON institutions USING btree (code))
- UNIQUE "inventory_categories_id_institutionId_key" ON inventory_categories USING btree (id, "institutionId"))
- UNIQUE "inventory_categories_institutionId_code_key" ON inventory_categories USING btree ("institutionId", code))
- "inventory_categories_institutionId_isActive_idx" ON inventory_categories USING btree ("institutionId", "isActive"))
- UNIQUE "inventory_items_id_institutionId_key" ON inventory_items USING btree (id, "institutionId"))
- "inventory_items_institutionId_categoryId_idx" ON inventory_items USING btree ("institutionId", "categoryId"))
- "inventory_items_institutionId_divisionId_idx" ON inventory_items USING btree ("institutionId", "divisionId"))
- "inventory_items_institutionId_isActive_idx" ON inventory_items USING btree ("institutionId", "isActive"))
- UNIQUE "inventory_items_institutionId_sku_key" ON inventory_items USING btree ("institutionId", sku))
- UNIQUE "inventory_stock_movements_id_institutionId_key" ON inventory_stock_movements USING btree (id, "institutionId"))
- "inventory_stock_movements_institutionId_itemId_createdAt_idx" ON inventory_stock_movements USING btree ("institutionId", "itemId", "createdAt" DESC))
- "inventory_stock_movements_institutionId_movementType_idx" ON inventory_stock_movements USING btree ("institutionId", "movementType"))
- UNIQUE "inventory_suppliers_id_institutionId_key" ON inventory_suppliers USING btree (id, "institutionId"))
- "inventory_suppliers_institutionId_isActive_idx" ON inventory_suppliers USING btree ("institutionId", "isActive"))
- UNIQUE "inventory_suppliers_institutionId_name_key" ON inventory_suppliers USING btree ("institutionId", name))
- UNIQUE "library_book_copies_id_institutionId_key" ON library_book_copies USING btree (id, "institutionId"))
- UNIQUE "library_book_copies_institutionId_accessionNumber_key" ON library_book_copies USING btree ("institutionId", "accessionNumber"))
- "library_book_copies_institutionId_barcode_idx" ON library_book_copies USING btree ("institutionId", barcode))
- "library_book_copies_institutionId_bookId_status_idx" ON library_book_copies USING btree ("institutionId", "bookId", status))
- "library_book_copies_institutionId_qrCode_idx" ON library_book_copies USING btree ("institutionId", "qrCode"))
- UNIQUE "library_books_id_institutionId_key" ON library_books USING btree (id, "institutionId"))
- "library_books_institutionId_category_idx" ON library_books USING btree ("institutionId", category))
- "library_books_institutionId_divisionId_idx" ON library_books USING btree ("institutionId", "divisionId"))
- UNIQUE "library_books_institutionId_isbn_key" ON library_books USING btree ("institutionId", isbn))
- "library_books_institutionId_status_idx" ON library_books USING btree ("institutionId", status))
- UNIQUE "library_issues_id_institutionId_key" ON library_issues USING btree (id, "institutionId"))
- "library_issues_institutionId_bookId_status_idx" ON library_issues USING btree ("institutionId", "bookId", status))
- "library_issues_institutionId_borrowerUserId_status_idx" ON library_issues USING btree ("institutionId", "borrowerUserId", status))
- "library_issues_institutionId_copyId_status_idx" ON library_issues USING btree ("institutionId", "copyId", status))
- "library_issues_institutionId_status_dueDate_idx" ON library_issues USING btree ("institutionId", status, "dueDate"))
- UNIQUE "library_policies_id_institutionId_key" ON library_policies USING btree (id, "institutionId"))
- UNIQUE "library_policies_institutionId_default_key" ON library_policies USING btree ("institutionId") WHERE ("divisionId" IS NULL))
- UNIQUE "library_policies_institutionId_divisionId_key" ON library_policies USING btree ("institutionId", "divisionId"))
- "library_policies_institutionId_idx" ON library_policies USING btree ("institutionId"))
- UNIQUE "library_reservations_id_institutionId_key" ON library_reservations USING btree (id, "institutionId"))
- "library_reservations_institutionId_bookId_status_idx" ON library_reservations USING btree ("institutionId", "bookId", status))
- "library_reservations_institutionId_requesterUserId_status_idx" ON library_reservations USING btree ("institutionId", "requesterUserId", status))
- "lms_course_materials_institutionId_subjectId_idx" ON lms_course_materials USING btree ("institutionId", "subjectId"))
- "log_book_entries_institutionId_studentId_idx" ON log_book_entries USING btree ("institutionId", "studentId"))
- "mentoring_records_institutionId_mentorTeacherId_sessionDate_des" ON mentoring_records USING btree ("institutionId", "mentorTeacherId", "sessionDate" DESC))
- "mentoring_records_institutionId_studentId_idx" ON mentoring_records USING btree ("institutionId", "studentId"))
- "notification_delivery_logs_feePaymentId_institutionId_idx_2" ON notification_delivery_logs USING btree ("feePaymentId", "institutionId"))
- "notification_delivery_logs_feeReceiptId_institutionId_idx_3" ON notification_delivery_logs USING btree ("feeReceiptId", "institutionId"))
- "notification_delivery_logs_institutionId_createdAt_idx_0" ON notification_delivery_logs USING btree ("institutionId", "createdAt"))
- "notification_delivery_logs_institutionId_status_channel_idx_1" ON notification_delivery_logs USING btree ("institutionId", status, channel))
- UNIQUE "notification_recipients_notificationId_userId_key" ON notification_recipients USING btree ("notificationId", "userId"))
- "notification_recipients_userId_id_desc_idx" ON notification_recipients USING btree ("userId", id DESC))
- "notification_recipients_userId_isRead_idx" ON notification_recipients USING btree ("userId", "isRead"))
- "notifications_institutionId_category_idx" ON notifications USING btree ("institutionId", category))
- "otp_rate_limits_expiresAt_idx" ON otp_rate_limits USING btree ("expiresAt"))
- "parent_teacher_meetings_institutionId_meetingDate_idx" ON parent_teacher_meetings USING btree ("institutionId", "meetingDate"))
- "parent_teacher_meetings_institutionId_studentId_idx" ON parent_teacher_meetings USING btree ("institutionId", "studentId"))
- "parent_teacher_meetings_institutionId_teacherId_meetingDate_idx" ON parent_teacher_meetings USING btree ("institutionId", "teacherId", "meetingDate"))
- UNIQUE "purchase_order_items_id_institutionId_key" ON purchase_order_items USING btree (id, "institutionId"))
- "purchase_order_items_institutionId_purchaseOrderId_idx" ON purchase_order_items USING btree ("institutionId", "purchaseOrderId"))
- UNIQUE "purchase_orders_id_institutionId_key" ON purchase_orders USING btree (id, "institutionId"))
- UNIQUE "purchase_orders_institutionId_poNumber_key" ON purchase_orders USING btree ("institutionId", "poNumber"))
- "purchase_orders_institutionId_status_idx" ON purchase_orders USING btree ("institutionId", status))
- "purchase_orders_institutionId_supplierId_idx" ON purchase_orders USING btree ("institutionId", "supplierId"))
- UNIQUE "purchase_requests_id_institutionId_key" ON purchase_requests USING btree (id, "institutionId"))
- UNIQUE "purchase_requests_institutionId_requestNumber_key" ON purchase_requests USING btree ("institutionId", "requestNumber"))
- "purchase_requests_institutionId_status_idx" ON purchase_requests USING btree ("institutionId", status))
- "quiz_attempts_institutionId_quizId_idx" ON quiz_attempts USING btree ("institutionId", "quizId"))
- "quiz_attempts_institutionId_studentId_idx" ON quiz_attempts USING btree ("institutionId", "studentId"))
- "quiz_questions_quizId_idx" ON quiz_questions USING btree ("quizId"))
- "quizzes_institutionId_createdAt_desc_idx" ON quizzes USING btree ("institutionId", "createdAt" DESC))
- "quizzes_institutionId_subjectId_idx" ON quizzes USING btree ("institutionId", "subjectId"))
- "resource_bookings_institutionId_studentId_idx" ON resource_bookings USING btree ("institutionId", "studentId"))
- UNIQUE sc_checkout_inst_key ON "SubscriptionCheckoutRequest" USING btree ("institutionId", "idempotencyKeyHash"))
- sc_checkout_inst_status_created_idx ON "SubscriptionCheckoutRequest" USING btree ("institutionId", status, "createdAt"))
- UNIQUE sc_checkout_invoice_inst_key ON "SubscriptionCheckoutRequest" USING btree ("invoiceId", "institutionId"))
- sc_checkout_status_updated_idx ON "SubscriptionCheckoutRequest" USING btree (status, "updatedAt"))
- UNIQUE "school_policies_id_institutionId_key" ON school_policies USING btree (id, "institutionId"))
- UNIQUE "school_policies_institutionId_divisionId_key" ON school_policies USING btree ("institutionId", "divisionId"))
- "school_policies_institutionId_idx" ON school_policies USING btree ("institutionId"))
- "staff_division_assignments_institutionId_divisionId_idx" ON staff_division_assignments USING btree ("institutionId", "divisionId"))
- student_biometric_credentials_student_idx ON student_biometric_credentials USING btree ("institutionId", "studentId"))
- UNIQUE student_biometric_credentials_unique_idx ON student_biometric_credentials USING btree ("institutionId", "credentialType", "credentialValue"))
- student_biometric_credentials_value_idx ON student_biometric_credentials USING btree ("institutionId", "credentialValue"))
- UNIQUE "student_discipline_records_id_institutionId_key" ON student_discipline_records USING btree (id, "institutionId"))
- "student_discipline_records_institutionId_incidentDate_idx" ON student_discipline_records USING btree ("institutionId", "incidentDate"))
- "student_discipline_records_institutionId_recordType_idx" ON student_discipline_records USING btree ("institutionId", "recordType"))
- "student_discipline_records_institutionId_severity_idx" ON student_discipline_records USING btree ("institutionId", severity))
- "student_discipline_records_institutionId_status_idx" ON student_discipline_records USING btree ("institutionId", status))
- "student_discipline_records_institutionId_studentId_idx" ON student_discipline_records USING btree ("institutionId", "studentId"))
- "student_documents_institutionId_verificationStatus_idx" ON student_documents USING btree ("institutionId", "verificationStatus"))
- "student_documents_studentId_idx" ON student_documents USING btree ("studentId"))
- "student_fee_assignments_institutionId_academicYearId_classId_0" ON student_fee_assignments USING btree ("institutionId", "academicYearId", "classId"))
- "student_fee_opening_balances_institutionId_idx_0" ON student_fee_opening_balances USING btree ("institutionId"))
- UNIQUE "student_health_incidents_id_institutionId_key" ON student_health_incidents USING btree (id, "institutionId"))
- "student_health_incidents_institutionId_incidentDate_idx" ON student_health_incidents USING btree ("institutionId", "incidentDate"))
- "student_health_incidents_institutionId_severity_idx" ON student_health_incidents USING btree ("institutionId", severity))
- "student_health_incidents_institutionId_status_idx" ON student_health_incidents USING btree ("institutionId", status))
- "student_health_incidents_institutionId_studentId_idx" ON student_health_incidents USING btree ("institutionId", "studentId"))
- "student_import_fee_details_institutionId_academicYearId_idx_0" ON student_import_fee_details USING btree ("institutionId", "academicYearId"))
- "student_import_jobs_institutionId_approvalSummaryStatus_idx" ON student_import_jobs USING btree ("institutionId", "approvalSummaryStatus"))
- "student_import_jobs_institutionId_createdAt_idx" ON student_import_jobs USING btree ("institutionId", "createdAt"))
- "student_import_jobs_institutionId_status_idx" ON student_import_jobs USING btree ("institutionId", status))
- "student_import_records_institutionId_approvalStatus_createdAt_i" ON student_import_records USING btree ("institutionId", "approvalStatus", "createdAt"))
- "student_import_records_institutionId_importJobId_approvalStatus" ON student_import_records USING btree ("institutionId", "importJobId", "approvalStatus"))
- UNIQUE "student_import_records_institutionId_importJobId_rowNumber_key" ON student_import_records USING btree ("institutionId", "importJobId", "rowNumber"))
- "student_import_records_institutionId_studentId_idx" ON student_import_records USING btree ("institutionId", "studentId"))
- "students_currentDivisionId_institutionId_idx" ON students USING btree ("currentDivisionId", "institutionId"))
- UNIQUE "students_institutionId_admissionNumber_key" ON students USING btree ("institutionId", "admissionNumber"))
- "students_institutionId_currentSemester_currentSection_status_id" ON students USING btree ("institutionId", "currentSemester", "currentSection", status))
- "students_institutionId_rollNumber_idx" ON students USING btree ("institutionId", "rollNumber"))
- UNIQUE "students_userId_key" ON students USING btree ("userId"))
- UNIQUE "subjects_institutionId_code_key" ON subjects USING btree ("institutionId", code))
- UNIQUE "teacher_bank_information_institutionId_staffId_key" ON teacher_bank_information USING btree ("institutionId", "staffId"))
- UNIQUE "teacher_bank_information_staffId_institutionId_key" ON teacher_bank_information USING btree ("staffId", "institutionId"))
- UNIQUE "teacher_bank_information_staffId_key" ON teacher_bank_information USING btree ("staffId"))
- "teacher_documents_institutionId_staffId_status_idx" ON teacher_documents USING btree ("institutionId", "staffId", status))
- teacher_portal_sessions_expires_at_idx ON teacher_portal_sessions USING btree (expires_at))
- teacher_portal_sessions_institution_id_user_id_idx ON teacher_portal_sessions USING btree (institution_id, user_id))
- teacher_portal_sessions_user_id_institution_id_idx ON teacher_portal_sessions USING btree (user_id, institution_id))
- "teacher_profile_correction_requests_institutionId_staffId_statu" ON teacher_profile_correction_requests USING btree ("institutionId", "staffId", status, "createdAt"))
- "teacher_qualifications_institutionId_staffId_idx" ON teacher_qualifications USING btree ("institutionId", "staffId"))
- "teachers_institutionId_department_idx" ON teachers USING btree ("institutionId", department))
- UNIQUE "teachers_institutionId_employeeId_key" ON teachers USING btree ("institutionId", "employeeId"))
- UNIQUE "teachers_userId_key" ON teachers USING btree ("userId"))
- "timetable_revisions_institutionId_createdAt_idx" ON timetable_revisions USING btree ("institutionId", "createdAt" DESC))
- "timetable_revisions_institutionId_sectionId_idx" ON timetable_revisions USING btree ("institutionId", "sectionId"))
- "timetable_revisions_institutionId_status_idx" ON timetable_revisions USING btree ("institutionId", status))
- "timetable_slots_institutionId_semester_section_dayOfWeek_idx" ON timetable_slots USING btree ("institutionId", semester, section, "dayOfWeek"))
- "timetable_slots_institutionId_teacherId_dayOfWeek_startTime_idx" ON timetable_slots USING btree ("institutionId", "teacherId", "dayOfWeek", "startTime"))
- "timetable_slots_institutionId_teacherId_idx" ON timetable_slots USING btree ("institutionId", "teacherId"))
- "timetable_substitutions_institutionId_date_idx" ON timetable_substitutions USING btree ("institutionId", date))
- UNIQUE "timetable_substitutions_institutionId_date_timetableSlotId_key" ON timetable_substitutions USING btree ("institutionId", date, "timetableSlotId"))
- "timetable_substitutions_institutionId_substituteTeacherId_date_" ON timetable_substitutions USING btree ("institutionId", "substituteTeacherId", date))
- "transport_allocations_institutionId_idx" ON transport_allocations USING btree ("institutionId"))
- "transport_allocations_institutionId_routeId_idx" ON transport_allocations USING btree ("institutionId", "routeId"))
- "transport_allocations_institutionId_vehicleId_idx" ON transport_allocations USING btree ("institutionId", "vehicleId"))
- UNIQUE "transport_allocations_studentId_key" ON transport_allocations USING btree ("studentId"))
- UNIQUE "transport_maintenance_logs_id_institutionId_key" ON transport_maintenance_logs USING btree (id, "institutionId"))
- "transport_maintenance_logs_institutionId_status_idx" ON transport_maintenance_logs USING btree ("institutionId", status))
- "transport_maintenance_logs_institutionId_vehicleNumber_idx" ON transport_maintenance_logs USING btree ("institutionId", "vehicleNumber"))
- UNIQUE "transport_route_stops_id_institutionId_key" ON transport_route_stops USING btree (id, "institutionId"))
- "transport_route_stops_institutionId_routeId_idx" ON transport_route_stops USING btree ("institutionId", "routeId"))
- UNIQUE "transport_route_stops_routeId_stopOrder_key" ON transport_route_stops USING btree ("routeId", "stopOrder"))
- UNIQUE "transport_routes_id_institutionId_key" ON transport_routes USING btree (id, "institutionId"))
- UNIQUE "transport_routes_institutionId_routeNumber_key" ON transport_routes USING btree ("institutionId", "routeNumber"))
- "transport_routes_institutionId_status_idx" ON transport_routes USING btree ("institutionId", status))
- UNIQUE "transport_vehicles_id_institutionId_key" ON transport_vehicles USING btree (id, "institutionId"))
- "transport_vehicles_institutionId_status_idx" ON transport_vehicles USING btree ("institutionId", status))
- UNIQUE "transport_vehicles_institutionId_vehicleNumber_key" ON transport_vehicles USING btree ("institutionId", "vehicleNumber"))
- "user_role_assignments_institutionId_userId_idx" ON user_role_assignments USING btree ("institutionId", "userId"))
- "user_role_assignments_roleId_institutionId_idx" ON user_role_assignments USING btree ("roleId", "institutionId"))
- UNIQUE "user_role_assignments_userId_roleId_key" ON user_role_assignments USING btree ("userId", "roleId"))
- UNIQUE users_email_key ON users USING btree (email))
- UNIQUE users_email_lower_idx ON users USING btree (lower(btrim(email))))
- UNIQUE "users_institutionId_email_key" ON users USING btree ("institutionId", email))
- "users_institutionId_role_idx" ON users USING btree ("institutionId", role))
- "visitor_passes_institutionId_checkInTime_idx" ON visitor_passes USING btree ("institutionId", "checkInTime"))
- UNIQUE "visitor_passes_institutionId_passNumber_key" ON visitor_passes USING btree ("institutionId", "passNumber"))
- "visitor_passes_institutionId_status_idx" ON visitor_passes USING btree ("institutionId", status))

### Foreign keys (372)
- "AttendanceCorrectionAudit"."AttendanceCorrectionAudit_attendanceId_institutionId_fkey" ("attendanceId", "institutionId") -> public."StudentAttendance"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "AttendanceCorrectionAudit"."AttendanceCorrectionAudit_correctedByUserId_fkey" ("correctedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "AttendanceCorrectionAudit"."AttendanceCorrectionAudit_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "AttendanceThresholdConfig"."AttendanceThresholdConfig_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "AuditLog"."AuditLog_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "AuditLog"."AuditLog_userId_fkey" ("userId") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "CertificateApplication"."CertificateApplication_approvedByUserId_fkey" ("approvedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateApplication"."CertificateApplication_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "CertificateApplication"."CertificateApplication_reviewedByUserId_fkey" ("reviewedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateApplication"."CertificateApplication_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateApplication"."CertificateApplication_templateId_fkey" ("templateId") -> public."CertificateTemplate"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateAuditLog"."CertificateAuditLog_applicationId_institutionId_fkey" ("applicationId", "institutionId") -> public."CertificateApplication"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateAuditLog"."CertificateAuditLog_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateAuditLog"."CertificateAuditLog_issuedCertificateId_fkey" ("issuedCertificateId") -> public."IssuedCertificate"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateAuditLog"."CertificateAuditLog_performedByUserId_fkey" ("performedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateAuditLog"."CertificateAuditLog_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "CertificateNumberConfig"."CertificateNumberConfig_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "CertificateNumberConfig"."CertificateNumberConfig_templateId_fkey" ("templateId") -> public."CertificateTemplate"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamEligibilityOverride"."ExamEligibilityOverride_approvedByUserId_fkey" ("approvedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- "ExamEligibilityOverride"."ExamEligibilityOverride_examSubjectSlotId_examinationId_in_fkey" ("examSubjectSlotId", "examinationId", "institutionId") -> public."ExamSubjectSlot"(id, "examinationId", "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamEligibilityOverride"."ExamEligibilityOverride_examinationId_institutionId_fkey" ("examinationId", "institutionId") -> public."Examination"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamEligibilityOverride"."ExamEligibilityOverride_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "ExamEligibilityOverride"."ExamEligibilityOverride_requestedByUserId_fkey" ("requestedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamEligibilityOverride"."ExamEligibilityOverride_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamHall"."ExamHall_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "ExamSubjectSlot"."ExamSubjectSlot_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamSubjectSlot"."ExamSubjectSlot_examHallId_institutionId_fkey" ("examHallId", "institutionId") -> public."ExamHall"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamSubjectSlot"."ExamSubjectSlot_examinationId_institutionId_fkey" ("examinationId", "institutionId") -> public."Examination"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamSubjectSlot"."ExamSubjectSlot_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "ExamSubjectSlot"."ExamSubjectSlot_invigilatorStaffId_fkey" ("invigilatorStaffId") -> public."Staff"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamSubjectSlot"."ExamSubjectSlot_sectionId_fkey" ("sectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ExamSubjectSlot"."ExamSubjectSlot_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "Examination"."Examination_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "Examination"."Examination_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "Examination"."Examination_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "FacultyAttendance"."FacultyAttendance_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "FacultyAttendance"."FacultyAttendance_staffId_fkey" ("staffId") -> public."Staff"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "FacultyAttendance"."FacultyAttendance_verifiedByUserId_fkey" ("verifiedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- "FacultySubjectAssignment"."FacultySubjectAssignment_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "FacultySubjectAssignment"."FacultySubjectAssignment_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "FacultySubjectAssignment"."FacultySubjectAssignment_sectionId_fkey" ("sectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "FacultySubjectAssignment"."FacultySubjectAssignment_staffId_fkey" ("staffId") -> public."Staff"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "FacultySubjectAssignment"."FacultySubjectAssignment_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "GradingScale"."GradingScale_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "GradingScale"."GradingScale_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "Guardian"."Guardian_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "Guardian"."Guardian_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- "IAAssessment"."IAAssessment_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "IAAssessment"."IAAssessment_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "IAAssessment"."IAAssessment_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "IAAssessment"."IAAssessment_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "IAAssessment"."IAAssessment_createdById_fkey" ("createdById") -> public."Staff"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "IAAssessment"."IAAssessment_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "IAAssessment"."IAAssessment_sectionId_fkey" ("sectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "IAAssessment"."IAAssessment_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "IAComponent"."IAComponent_assessmentId_institutionId_fkey" ("assessmentId", "institutionId") -> public."IAAssessment"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "IAComponent"."IAComponent_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionAdminInvitation"."InstitutionAdminInvitation_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionAdminInvitation"."InstitutionAdminInvitation_platformUserId_fkey" ("platformUserId") -> public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionBranding"."InstitutionBranding_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionDeletionRequest"."InstitutionDeletionRequest_approvedById_fkey" ("approvedById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "InstitutionDeletionRequest"."InstitutionDeletionRequest_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "InstitutionDeletionRequest"."InstitutionDeletionRequest_requestedById_fkey" ("requestedById") -> public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "InstitutionDomain"."InstitutionDomain_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionFeatureOverride"."InstitutionFeatureOverride_featureId_fkey" ("featureId") -> public."PlatformFeature"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionFeatureOverride"."InstitutionFeatureOverride_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionMembership"."InstitutionMembership_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionMembership"."InstitutionMembership_userId_fkey" ("userId") -> public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionStorageUsage"."InstitutionStorageUsage_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "InstitutionSubscription"."InstitutionSubscription_createdById_fkey" ("createdById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "InstitutionSubscription"."InstitutionSubscription_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "InstitutionSubscription"."InstitutionSubscription_planId_fkey" ("planId") -> public."SubscriptionPlan"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "InstitutionUsageMetric"."InstitutionUsageMetric_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "Institution"."Institution_primaryAdminUserId_fkey" ("primaryAdminUserId") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "Invoice"."Invoice_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "Invoice"."Invoice_subscriptionId_fkey" ("subscriptionId") -> public."InstitutionSubscription"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "MarksAuditLog"."MarksAuditLog_assessmentMarkId_institutionId_fkey" ("assessmentMarkId", "institutionId") -> public."StudentAssessmentMark"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksAuditLog"."MarksAuditLog_changedByUserId_fkey" ("changedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksAuditLog"."MarksAuditLog_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "MarksSheet"."MarksSheet_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_evaluatedByStaffId_fkey" ("evaluatedByStaffId") -> public."Staff"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_examSubjectSlotId_examinationId_institutionId_fkey" ("examSubjectSlotId", "examinationId", "institutionId") -> public."ExamSubjectSlot"(id, "examinationId", "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_examinationId_institutionId_fkey" ("examinationId", "institutionId") -> public."Examination"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_iaAssessmentId_institutionId_fkey" ("iaAssessmentId", "institutionId") -> public."IAAssessment"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "MarksSheet"."MarksSheet_reviewedByUserId_fkey" ("reviewedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- "MarksSheet"."MarksSheet_sectionId_fkey" ("sectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "MarksSheet"."MarksSheet_submittedByUserId_fkey" ("submittedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- "MembershipRole"."MembershipRole_membershipId_institutionId_fkey" ("membershipId", "institutionId") -> public."InstitutionMembership"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- "MembershipRole"."MembershipRole_roleId_institutionId_fkey" ("roleId", "institutionId") -> public."Role"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- "Payment"."Payment_invoiceId_fkey" ("invoiceId") -> public."Invoice"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PeriodConfig"."PeriodConfig_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PeriodConfig"."PeriodConfig_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "PeriodConfig"."PeriodConfig_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "PlanFeature"."PlanFeature_featureId_fkey" ("featureId") -> public."PlatformFeature"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "PlanFeature"."PlanFeature_planId_fkey" ("planId") -> public."SubscriptionPlan"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "PlatformAdminMfa"."PlatformAdminMfa_userId_fkey" ("userId") -> public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "PlatformNotificationTarget"."PlatformNotificationTarget_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "PlatformNotificationTarget"."PlatformNotificationTarget_notificationId_fkey" ("notificationId") -> public."PlatformNotification"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "PlatformNotification"."PlatformNotification_createdById_fkey" ("createdById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "PlatformSetting"."PlatformSetting_updatedById_fkey" ("updatedById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "PromotionAuditLog"."PromotionAuditLog_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionAuditLog"."PromotionAuditLog_performedByUserId_fkey" ("performedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionAuditLog"."PromotionAuditLog_promotionBatchId_fkey" ("promotionBatchId") -> public."PromotionBatch"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionAuditLog"."PromotionAuditLog_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_executedByUserId_fkey" ("executedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_fromAcademicYearId_institutionId_fkey" ("fromAcademicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_fromClassId_fkey" ("fromClassId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_fromCourseId_fkey" ("fromCourseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_fromSectionId_fkey" ("fromSectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_promotionBatchId_fkey" ("promotionBatchId") -> public."PromotionBatch"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_promotionRecordId_fkey" ("promotionRecordId") -> public."PromotionStudentRecord"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_toAcademicYearId_institutionId_fkey" ("toAcademicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_toClassId_fkey" ("toClassId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_toCourseId_fkey" ("toCourseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "PromotionHistory"."PromotionHistory_toSectionId_fkey" ("toSectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultAuditLog"."ResultAuditLog_changedByUserId_fkey" ("changedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultAuditLog"."ResultAuditLog_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "ResultAuditLog"."ResultAuditLog_resultBatchId_institutionId_fkey" ("resultBatchId", "institutionId") -> public."ResultBatch"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultAuditLog"."ResultAuditLog_semesterResultId_institutionId_fkey" ("semesterResultId", "institutionId") -> public."StudentSemesterResult"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultBatch"."ResultBatch_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultBatch"."ResultBatch_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultBatch"."ResultBatch_approvedByUserId_fkey" ("approvedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- "ResultBatch"."ResultBatch_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultBatch"."ResultBatch_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultBatch"."ResultBatch_examinationId_institutionId_fkey" ("examinationId", "institutionId") -> public."Examination"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "ResultBatch"."ResultBatch_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "RolePermission"."RolePermission_permissionId_fkey" ("permissionId") -> public."Permission"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "RolePermission"."RolePermission_roleId_fkey" ("roleId") -> public."Role"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "Role"."Role_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StorageUploadReservation"."StorageUploadReservation_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentAssessmentMark"."StudentAssessmentMark_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentAssessmentMark"."StudentAssessmentMark_marksSheetId_institutionId_fkey" ("marksSheetId", "institutionId") -> public."MarksSheet"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAssessmentMark"."StudentAssessmentMark_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentAttendance"."StudentAttendance_markedByStaffId_fkey" ("markedByStaffId") -> public."Staff"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_periodConfigId_institutionId_fkey" ("periodConfigId", "institutionId") -> public."PeriodConfig"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_sectionId_fkey" ("sectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentAttendance"."StudentAttendance_timetableSlotId_fkey" ("timetableSlotId") -> public.timetable_slots(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentComponentScore"."StudentComponentScore_assessmentMarkId_institutionId_fkey" ("assessmentMarkId", "institutionId") -> public."StudentAssessmentMark"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentComponentScore"."StudentComponentScore_componentId_institutionId_fkey" ("componentId", "institutionId") -> public."IAComponent"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentComponentScore"."StudentComponentScore_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentComponentScore"."StudentComponentScore_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentGuardian"."StudentGuardian_guardianId_institutionId_fkey" ("guardianId", "institutionId") -> public."Guardian"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- "StudentGuardian"."StudentGuardian_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentGuardian"."StudentGuardian_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentSemesterResult"."StudentSemesterResult_academicTermId_fkey" ("academicTermId") -> public.academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSemesterResult"."StudentSemesterResult_academicYearId_institutionId_fkey" ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSemesterResult"."StudentSemesterResult_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSemesterResult"."StudentSemesterResult_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSemesterResult"."StudentSemesterResult_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentSemesterResult"."StudentSemesterResult_resultBatchId_institutionId_fkey" ("resultBatchId", "institutionId") -> public."ResultBatch"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSemesterResult"."StudentSemesterResult_sectionId_fkey" ("sectionId") -> public."Section"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSemesterResult"."StudentSemesterResult_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSubjectResult"."StudentSubjectResult_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- "StudentSubjectResult"."StudentSubjectResult_semesterResultId_institutionId_fkey" ("semesterResultId", "institutionId") -> public."StudentSemesterResult"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSubjectResult"."StudentSubjectResult_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "StudentSubjectResult"."StudentSubjectResult_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "SubscriptionCheckoutRequest"."SubscriptionCheckoutRequest_invoiceId_institutionId_fkey" ("invoiceId", "institutionId") -> public."Invoice"(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- "SubscriptionEvent"."SubscriptionEvent_actorId_fkey" ("actorId") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "SubscriptionEvent"."SubscriptionEvent_subscriptionId_fkey" ("subscriptionId") -> public."InstitutionSubscription"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "SubscriptionPlan"."SubscriptionPlan_createdById_fkey" ("createdById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "SupportAccessSession"."SupportAccessSession_approvedById_fkey" ("approvedById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "SupportAccessSession"."SupportAccessSession_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "SupportAccessSession"."SupportAccessSession_requestedById_fkey" ("requestedById") -> public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "SupportAccessSession"."SupportAccessSession_ticketId_fkey" ("ticketId") -> public."SupportTicket"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "SupportTicketNote"."SupportTicketNote_authorId_fkey" ("authorId") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "SupportTicketNote"."SupportTicketNote_ticketId_fkey" ("ticketId") -> public."SupportTicket"(id) ON UPDATE CASCADE ON DELETE CASCADE
- "SupportTicket"."SupportTicket_assignedToId_fkey" ("assignedToId") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- "SupportTicket"."SupportTicket_institutionId_fkey" ("institutionId") -> public."Institution"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- "SupportTicket"."SupportTicket_openedById_fkey" ("openedById") -> public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL
- academic_terms.academic_terms_academic_year_tenant_fkey ("academicYearId", "institutionId") -> public.academic_years(id, "institutionId") ON DELETE CASCADE
- academic_terms."academic_terms_institutionId_fkey" ("institutionId") -> public.institutions(id) ON DELETE CASCADE
- academic_years."academic_years_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- admission_applications."admission_applications_academicYearId_fkey" ("academicYearId") -> public.academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT
- admission_applications."admission_applications_convertedStudentId_fkey" ("convertedStudentId") -> public.students(id) ON UPDATE CASCADE ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
- admission_applications."admission_applications_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE RESTRICT
- admission_applications."admission_applications_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- approval_requests."approval_requests_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- approval_requests."approval_requests_reviewedByUserId_fkey" ("reviewedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- approval_requests."approval_requests_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- assessment_records."assessment_records_enrollmentId_fkey" ("enrollmentId") -> public.enrollments(id) ON UPDATE CASCADE ON DELETE CASCADE
- assessment_records."assessment_records_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- assessment_records."assessment_records_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- assessment_records."assessment_records_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- asset_maintenance_logs."asset_maintenance_logs_assetId_institutionId_fkey" ("assetId", "institutionId") -> public.fixed_assets(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- assignment_submissions."assignment_submissions_assignmentId_fkey" ("assignmentId") -> public.assignments(id) ON UPDATE CASCADE ON DELETE CASCADE
- assignment_submissions."assignment_submissions_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- assignment_submissions."assignment_submissions_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- assignments."assignments_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- assignments."assignments_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- attendance_records."attendance_records_enrollmentId_fkey" ("enrollmentId") -> public.enrollments(id) ON UPDATE CASCADE ON DELETE CASCADE
- attendance_records."attendance_records_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- attendance_records."attendance_records_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- attendance_records."attendance_records_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- audit_logs."audit_logs_actorUserId_fkey" ("actorUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- audit_logs."audit_logs_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE SET NULL
- biometric_devices.biometric_devices_institution_fkey ("institutionId") -> public.institutions(id) ON DELETE CASCADE
- biometric_event_receipts.biometric_event_receipts_campus_log_fkey ("campusLogId") -> public.campus_in_out_logs(id) ON DELETE SET NULL
- biometric_event_receipts.biometric_event_receipts_institution_fkey ("institutionId") -> public.institutions(id) ON DELETE CASCADE
- biometric_unknown_scans.biometric_unknown_scans_institution_fkey ("institutionId") -> public.institutions(id) ON DELETE CASCADE
- biometric_unknown_scans.biometric_unknown_scans_student_fkey ("resolvedStudentId") -> public.students(id) ON DELETE SET NULL
- campus_in_out_logs."campus_in_out_logs_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- campus_in_out_logs."campus_in_out_logs_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- cashier_daily_settlements."cashier_daily_settlements_cashierUserId_fkey" ("cashierUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- cashier_daily_settlements."cashier_daily_settlements_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- cashier_daily_settlements."cashier_daily_settlements_submittedByUserId_fkey" ("submittedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- cashier_settlement_adjustments."cashier_settlement_adjustments_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- cashier_settlement_adjustments."cashier_settlement_adjustments_recordedByUserId_fkey" ("recordedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- cashier_settlement_adjustments."cashier_settlement_adjustments_relatedPaymentId_fkey" ("relatedPaymentId") -> public.fee_payments(id) ON UPDATE CASCADE ON DELETE RESTRICT
- cashier_settlement_adjustments."cashier_settlement_adjustments_settlementId_institutionId_fkey" ("settlementId", "institutionId") -> public.cashier_daily_settlements(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- courses."courses_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- elective_courses."elective_courses_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE CASCADE
- elective_courses."elective_courses_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- elective_courses."elective_courses_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- elective_selections."elective_selections_electiveCourseId_fkey" ("electiveCourseId") -> public.elective_courses(id) ON UPDATE CASCADE ON DELETE CASCADE
- elective_selections."elective_selections_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- elective_selections."elective_selections_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- email_outbox_jobs."email_outbox_jobs_studentImportRecordId_fkey" ("studentImportRecordId") -> public.student_import_records(id) ON UPDATE CASCADE ON DELETE SET NULL
- enrollments."enrollments_academicYearId_fkey" ("academicYearId") -> public.academic_years(id) ON UPDATE CASCADE ON DELETE CASCADE
- enrollments."enrollments_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE CASCADE
- enrollments."enrollments_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- enrollments."enrollments_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- events."events_hostTeacherId_fkey" ("hostTeacherId") -> public.teachers(id) ON DELETE SET NULL
- events."events_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_admit_cards."exam_admit_cards_examScheduleId_fkey" ("examScheduleId") -> public.exam_schedules(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_admit_cards."exam_admit_cards_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_admit_cards."exam_admit_cards_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_results."exam_results_examScheduleId_fkey" ("examScheduleId") -> public.exam_schedules(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_results."exam_results_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_results."exam_results_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_results."exam_results_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_schedules."exam_schedules_academicYearId_fkey" ("academicYearId") -> public.academic_years(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_schedules."exam_schedules_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- exam_slots."exam_slots_examScheduleId_fkey" ("examScheduleId") -> public.exam_schedules(id) ON UPDATE CASCADE ON DELETE CASCADE
- expense_categories."expense_categories_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- expense_vendors."expense_vendors_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- expenses."expenses_categoryId_fkey" ("categoryId") -> public.expense_categories(id) ON UPDATE CASCADE ON DELETE SET NULL
- expenses."expenses_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- expenses."expenses_vendorId_fkey" ("vendorId") -> public.expense_vendors(id) ON UPDATE CASCADE ON DELETE SET NULL
- fee_heads."fee_heads_createdByUserId_fkey" ("createdByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- fee_heads."fee_heads_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_invoice_items."fee_invoice_items_invoiceId_fkey" ("invoiceId") -> public.fee_invoices(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_invoices."fee_invoices_enrollmentId_fkey" ("enrollmentId") -> public.enrollments(id) ON UPDATE CASCADE ON DELETE SET NULL
- fee_invoices."fee_invoices_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_invoices."fee_invoices_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_payments."fee_payments_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_payments."fee_payments_invoiceId_fkey" ("invoiceId") -> public.fee_invoices(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_payments."fee_payments_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_receipt_configs."fee_receipt_configs_authorizedSignatureUpdatedById_fkey" ("authorizedSignatureUpdatedById") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- fee_receipt_configs."fee_receipt_configs_defaultSignatureAssetId_institutionId_fkey" ("defaultSignatureAssetId", "institutionId") -> public.fee_signature_assets(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- fee_receipt_configs."fee_receipt_configs_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_receipt_sequences."fee_receipt_sequences_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_receipts."fee_receipts_feePaymentId_fkey" ("feePaymentId") -> public.fee_payments(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_receipts."fee_receipts_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_signature_assets."fee_signature_assets_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- fee_signature_assets."fee_signature_assets_uploadedByUserId_fkey" ("uploadedByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- feedback."feedback_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- feedback."feedback_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- fixed_assets."fixed_assets_categoryId_institutionId_fkey" ("categoryId", "institutionId") -> public.inventory_categories(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- fixed_assets."fixed_assets_supplierId_institutionId_fkey" ("supplierId", "institutionId") -> public.inventory_suppliers(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- goods_receipt_notes."goods_receipt_notes_purchaseOrderId_institutionId_fkey" ("purchaseOrderId", "institutionId") -> public.purchase_orders(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- guardian_accounts."guardian_accounts_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- guardian_accounts."guardian_accounts_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- guardian_links."guardian_links_guardianAccountId_fkey" ("guardianAccountId") -> public.guardian_accounts(id) ON UPDATE CASCADE ON DELETE CASCADE
- guardian_links."guardian_links_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_allocations."hostel_allocations_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_allocations."hostel_allocations_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_attendance."hostel_attendance_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_attendance."hostel_attendance_markedById_fkey" ("markedById") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_attendance."hostel_attendance_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_beds."hostel_beds_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_beds."hostel_beds_roomId_fkey" ("roomId") -> public.hostel_rooms(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_blocks."hostel_blocks_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_blocks."hostel_blocks_wardenUserId_fkey" ("wardenUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- hostel_leave_requests."hostel_leave_requests_approvalRequestId_fkey" ("approvalRequestId") -> public.approval_requests(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_leave_requests."hostel_leave_requests_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_leave_requests."hostel_leave_requests_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_maintenance_tickets."hostel_maintenance_tickets_assignedToId_fkey" ("assignedToId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- hostel_maintenance_tickets."hostel_maintenance_tickets_bedId_fkey" ("bedId") -> public.hostel_beds(id) ON UPDATE CASCADE ON DELETE SET NULL
- hostel_maintenance_tickets."hostel_maintenance_tickets_blockId_fkey" ("blockId") -> public.hostel_blocks(id) ON UPDATE CASCADE ON DELETE SET NULL
- hostel_maintenance_tickets."hostel_maintenance_tickets_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_maintenance_tickets."hostel_maintenance_tickets_reportedById_fkey" ("reportedById") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_maintenance_tickets."hostel_maintenance_tickets_roomId_fkey" ("roomId") -> public.hostel_rooms(id) ON UPDATE CASCADE ON DELETE SET NULL
- hostel_rooms."hostel_rooms_blockId_fkey" ("blockId") -> public.hostel_blocks(id) ON UPDATE CASCADE ON DELETE CASCADE
- hostel_rooms."hostel_rooms_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- inventory_items."inventory_items_categoryId_institutionId_fkey" ("categoryId", "institutionId") -> public.inventory_categories(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- inventory_items."inventory_items_preferredSupplierId_institutionId_fkey" ("preferredSupplierId", "institutionId") -> public.inventory_suppliers(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- inventory_stock_movements."inventory_stock_movements_itemId_institutionId_fkey" ("itemId", "institutionId") -> public.inventory_items(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- inventory_stock_movements."inventory_stock_movements_purchaseOrderId_institutionId_fkey" ("purchaseOrderId", "institutionId") -> public.purchase_orders(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- library_book_copies."library_book_copies_bookId_institutionId_fkey" ("bookId", "institutionId") -> public.library_books(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- library_issues."library_issues_bookId_institutionId_fkey" ("bookId", "institutionId") -> public.library_books(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- library_issues."library_issues_copyId_institutionId_fkey" ("copyId", "institutionId") -> public.library_book_copies(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- library_reservations."library_reservations_bookId_institutionId_fkey" ("bookId", "institutionId") -> public.library_books(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- library_reservations."library_reservations_copyId_institutionId_fkey" ("copyId", "institutionId") -> public.library_book_copies(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- lms_course_materials."lms_course_materials_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- lms_course_materials."lms_course_materials_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- log_book_entries."log_book_entries_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- log_book_entries."log_book_entries_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- mentoring_records."mentoring_records_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- mentoring_records."mentoring_records_mentorTeacherId_fkey" ("mentorTeacherId") -> public.teachers(id) ON UPDATE CASCADE ON DELETE CASCADE
- mentoring_records."mentoring_records_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- notification_delivery_logs."notification_delivery_logs_feePaymentId_fkey" ("feePaymentId") -> public.fee_payments(id) ON UPDATE CASCADE ON DELETE RESTRICT
- notification_delivery_logs."notification_delivery_logs_feeReceiptId_fkey" ("feeReceiptId") -> public.fee_receipts(id) ON UPDATE CASCADE ON DELETE RESTRICT
- notification_delivery_logs."notification_delivery_logs_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- notification_delivery_logs."notification_delivery_logs_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE SET NULL
- notification_delivery_logs."notification_delivery_logs_triggeredByUserId_fkey" ("triggeredByUserId") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- notification_recipients."notification_recipients_notificationId_fkey" ("notificationId") -> public.notifications(id) ON UPDATE CASCADE ON DELETE CASCADE
- notification_recipients."notification_recipients_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- notifications."notifications_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- purchase_order_items."purchase_order_items_itemId_institutionId_fkey" ("itemId", "institutionId") -> public.inventory_items(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- purchase_order_items."purchase_order_items_purchaseOrderId_institutionId_fkey" ("purchaseOrderId", "institutionId") -> public.purchase_orders(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- purchase_orders."purchase_orders_purchaseRequestId_institutionId_fkey" ("purchaseRequestId", "institutionId") -> public.purchase_requests(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- purchase_orders."purchase_orders_supplierId_institutionId_fkey" ("supplierId", "institutionId") -> public.inventory_suppliers(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- quiz_attempts."quiz_attempts_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- quiz_attempts."quiz_attempts_quizId_fkey" ("quizId") -> public.quizzes(id) ON UPDATE CASCADE ON DELETE CASCADE
- quiz_attempts."quiz_attempts_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- quiz_questions."quiz_questions_quizId_fkey" ("quizId") -> public.quizzes(id) ON UPDATE CASCADE ON DELETE CASCADE
- quizzes."quizzes_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- quizzes."quizzes_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- resource_bookings."resource_bookings_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- resource_bookings."resource_bookings_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- student_biometric_credentials.student_biometric_credentials_institution_fkey ("institutionId") -> public.institutions(id) ON DELETE CASCADE
- student_biometric_credentials.student_biometric_credentials_student_fkey ("studentId") -> public.students(id) ON DELETE CASCADE
- student_documents."student_documents_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- student_fee_assignments."student_fee_assignments_academicYearId_fkey" ("academicYearId") -> public.academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT
- student_fee_assignments."student_fee_assignments_classId_fkey" ("classId") -> public."Class"(id) ON UPDATE CASCADE ON DELETE RESTRICT
- student_fee_assignments."student_fee_assignments_invoiceId_fkey" ("invoiceId") -> public.fee_invoices(id) ON UPDATE CASCADE ON DELETE RESTRICT
- student_fee_assignments."student_fee_assignments_sourceFeeDetailId_institutionUuid_fkey" ("sourceFeeDetailId", "institutionUuid") -> public.student_import_fee_details(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- student_fee_assignments."student_fee_assignments_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE RESTRICT
- student_fee_opening_balances."student_fee_opening_balances_assignmentId_institutionId_fkey" ("assignmentId", "institutionId") -> public.student_fee_assignments(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- student_import_fee_details."student_import_fee_details_studentImportRecordId_fkey" ("studentImportRecordId") -> public.student_import_records(id) ON UPDATE CASCADE ON DELETE RESTRICT
- student_import_records."student_import_records_importJobId_fkey" ("importJobId") -> public.student_import_jobs(id) ON UPDATE CASCADE ON DELETE CASCADE
- students."students_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- students."students_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- subjects."subjects_courseId_fkey" ("courseId") -> public.courses(id) ON UPDATE CASCADE ON DELETE CASCADE
- subjects."subjects_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- teacher_bank_information.teacher_bank_information_staff_fk ("staffId", "institutionId") -> public."Staff"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- teacher_documents.teacher_documents_staff_fk ("staffId", "institutionId") -> public."Staff"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- teacher_profile_correction_requests.teacher_profile_correction_requests_staff_fk ("staffId", "institutionId") -> public."Staff"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- teacher_qualifications.teacher_qualifications_staff_fk ("staffId", "institutionId") -> public."Staff"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- teachers."teachers_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- teachers."teachers_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- timetable_slots."timetable_slots_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- timetable_slots."timetable_slots_subjectId_fkey" ("subjectId") -> public.subjects(id) ON UPDATE CASCADE ON DELETE CASCADE
- timetable_slots."timetable_slots_teacherId_fkey" ("teacherId") -> public.teachers(id) ON UPDATE CASCADE ON DELETE SET NULL
- transport_allocations."transport_allocations_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE CASCADE
- transport_allocations."transport_allocations_studentId_fkey" ("studentId") -> public.students(id) ON UPDATE CASCADE ON DELETE CASCADE
- transport_maintenance_logs."transport_maintenance_logs_vehicleId_institutionId_fkey" ("vehicleId", "institutionId") -> public.transport_vehicles(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- transport_route_stops."transport_route_stops_routeId_institutionId_fkey" ("routeId", "institutionId") -> public.transport_routes(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- transport_routes."transport_routes_vehicleId_institutionId_fkey" ("vehicleId", "institutionId") -> public.transport_vehicles(id, "institutionId") ON UPDATE CASCADE ON DELETE RESTRICT
- user_role_assignments."user_role_assignments_roleId_institutionId_fkey" ("roleId", "institutionId") -> public."Role"(id, "institutionId") ON UPDATE CASCADE ON DELETE CASCADE
- user_role_assignments."user_role_assignments_userId_fkey" ("userId") -> public.users(id) ON UPDATE CASCADE ON DELETE CASCADE
- users."users_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE SET NULL
- visitor_passes."visitor_passes_checkedOutBy_fkey" ("checkedOutBy") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL
- visitor_passes."visitor_passes_institutionId_fkey" ("institutionId") -> public.institutions(id) ON UPDATE CASCADE ON DELETE RESTRICT
- visitor_passes."visitor_passes_issuedBy_fkey" ("issuedBy") -> public.users(id) ON UPDATE CASCADE ON DELETE SET NULL


## 6. Registry architecture

### Application registry
- institutions.id is TEXT; application tenant profile/type/status and tenant domain data.
- users.id is TEXT; application accounts and optional institution relation.
- audit_logs has text identity references and JSONB institutionSnapshot; application audit remains independent.
- Application FKs target lowercase app relations.

### Platform registry
- "Institution".id is UUID; platform onboarding, lifecycle and subscription identity.
- "User".id is UUID; platform user identity and role.
- "AuditLog" is a separate platform audit table with UUID relations.
- Platform FKs target uppercase platform relations.

No name-based or implicit TEXT/UUID mapping is valid. Any bridge requires an owner-approved authoritative mapping key and orphan/uniqueness policy.


## 7. Compatibility views

| View | Base object indicated by map |
|---|---|
| `AcademicYear` | `academic_years` |
| `AdmissionApplication` | `admission_applications` |
| `Course` | `courses` |
| `Student` | `students` |
| `Subject` | `subjects` |
| `TimetableSlot` | `timetable_slots` |

The six definitions/projections are in the private export. Confirm their full select lists, security_invoker settings, and SQL/app dependencies before replacement.


## 8. RLS, policies, grants
- RLS enabled on 149 tables; FORCE RLS statements: 0.
- 295 policies; tenant isolation policies: 144; platform-wide policies: 149; two additional specific platform policies.
- Policies reference erp_app_user and erp_super_admin.
- Export has no CREATE ROLE, ALTER ROLE, GRANT, or REVOKE statements; login roles, memberships, grants, default privileges, owners, and bypass flags are unresolved.
- Require security-owner approval for a separate least-privilege role bootstrap; credentials must remain out of migration SQL.

RLS-enabled tables:
- `AttendanceCorrectionAudit`
- `AttendanceThresholdConfig`
- `AuditLog`
- `CertificateApplication`
- `CertificateAuditLog`
- `CertificateNumberConfig`
- `CertificateTemplate`
- `Class`
- `Department`
- `ExamEligibilityOverride`
- `ExamHall`
- `ExamSubjectSlot`
- `Examination`
- `FacultyAttendance`
- `FacultySubjectAssignment`
- `GradingScale`
- `Guardian`
- `IAAssessment`
- `IAComponent`
- `Institution`
- `InstitutionAdminInvitation`
- `InstitutionBranding`
- `InstitutionDeletionRequest`
- `InstitutionDomain`
- `InstitutionFeatureOverride`
- `InstitutionMembership`
- `InstitutionSubscription`
- `InstitutionUsageMetric`
- `Invoice`
- `IssuedCertificate`
- `MarksAuditLog`
- `MarksSheet`
- `MembershipRole`
- `PendingRegistration`
- `PeriodConfig`
- `PlatformNotificationTarget`
- `PromotionAuditLog`
- `PromotionBatch`
- `PromotionHistory`
- `PromotionPolicy`
- `PromotionStudentRecord`
- `ResultAuditLog`
- `ResultBatch`
- `Role`
- `RolePermission`
- `Section`
- `StudentAssessmentMark`
- `StudentAttendance`
- `StudentComponentScore`
- `StudentGuardian`
- `StudentSemesterResult`
- `StudentSubjectResult`
- `SupportAccessSession`
- `SupportTicket`
- `academic_holidays`
- `academic_terms`
- `academic_years`
- `admission_applications`
- `admission_enquiries`
- `approval_requests`
- `assessment_records`
- `asset_maintenance_logs`
- `assignment_submissions`
- `assignments`
- `attendance_records`
- `audit_logs`
- `biometric_devices`
- `biometric_event_receipts`
- `biometric_unknown_scans`
- `campus_in_out_logs`
- `cashier_daily_settlements`
- `cashier_settlement_adjustments`
- `courses`
- `elective_courses`
- `elective_selections`
- `enrollments`
- `events`
- `exam_admit_cards`
- `exam_results`
- `exam_schedules`
- `exam_slots`
- `fee_heads`
- `fee_invoice_items`
- `fee_invoices`
- `fee_payments`
- `fee_receipt_configs`
- `fee_receipt_sequences`
- `fee_receipts`
- `fee_signature_assets`
- `feedback`
- `fixed_assets`
- `goods_receipt_notes`
- `guardian_accounts`
- `guardian_links`
- `hostel_allocations`
- `hostel_attendance`
- `hostel_beds`
- `hostel_blocks`
- `hostel_leave_requests`
- `hostel_maintenance_tickets`
- `hostel_rooms`
- `inventory_categories`
- `inventory_items`
- `inventory_stock_movements`
- `inventory_suppliers`
- `library_book_copies`
- `library_books`
- `library_issues`
- `library_policies`
- `library_reservations`
- `lms_course_materials`
- `log_book_entries`
- `mentoring_records`
- `notification_delivery_logs`
- `notification_recipients`
- `notifications`
- `parent_teacher_meetings`
- `purchase_order_items`
- `purchase_orders`
- `purchase_requests`
- `quiz_attempts`
- `quiz_questions`
- `quizzes`
- `resource_bookings`
- `school_policies`
- `staff_division_assignments`
- `student_biometric_credentials`
- `student_discipline_records`
- `student_documents`
- `student_fee_assignments`
- `student_fee_opening_balances`
- `student_health_incidents`
- `student_import_fee_details`
- `student_import_jobs`
- `students`
- `subjects`
- `teacher_portal_sessions`
- `teacher_sessions`
- `teachers`
- `timetable_revisions`
- `timetable_slots`
- `timetable_substitutions`
- `transport_allocations`
- `transport_maintenance_logs`
- `transport_route_stops`
- `transport_routes`
- `transport_vehicles`
- `user_role_assignments`
- `users`


All policies:
- `super_admin_platform_all` ON `AttendanceCorrectionAudit`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `AttendanceThresholdConfig`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `AuditLog`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `CertificateApplication`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `CertificateAuditLog`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `CertificateNumberConfig`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `CertificateTemplate`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Class`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Department`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `ExamEligibilityOverride`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `ExamHall`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `ExamSubjectSlot`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Examination`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `FacultyAttendance`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `FacultySubjectAssignment`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `GradingScale`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Guardian`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `IAAssessment`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `IAComponent`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Institution`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionAdminInvitation`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionBranding`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionDeletionRequest`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionDomain`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionFeatureOverride`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionMembership`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionSubscription`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `InstitutionUsageMetric`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Invoice`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `IssuedCertificate`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `MarksAuditLog`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `MarksSheet`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `MembershipRole`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PendingRegistration`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PeriodConfig`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PlatformNotificationTarget`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PromotionAuditLog`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PromotionBatch`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PromotionHistory`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PromotionPolicy`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `PromotionStudentRecord`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `ResultAuditLog`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `ResultBatch`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Role`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `RolePermission`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `Section`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `StudentAssessmentMark`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `StudentAttendance`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `StudentComponentScore`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `StudentGuardian`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `StudentSemesterResult`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `StudentSubjectResult`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `SupportAccessSession`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `SupportTicket`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `academic_holidays`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `academic_terms`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `academic_years`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `admission_applications`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `admission_enquiries`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `approval_requests`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `assessment_records`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `asset_maintenance_logs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `assignment_submissions`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `assignments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `attendance_records`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `audit_logs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `biometric_devices`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `biometric_event_receipts`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `biometric_unknown_scans`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `campus_in_out_logs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `cashier_daily_settlements`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `cashier_settlement_adjustments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `courses`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `elective_courses`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `elective_selections`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `enrollments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `events`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `exam_admit_cards`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `exam_results`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `exam_schedules`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `exam_slots`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_heads`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_invoice_items`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_invoices`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_payments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_receipt_configs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_receipt_sequences`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_receipts`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fee_signature_assets`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `feedback`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `fixed_assets`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `goods_receipt_notes`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `guardian_accounts`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `guardian_links`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_allocations`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_attendance`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_beds`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_blocks`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_leave_requests`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_maintenance_tickets`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `hostel_rooms`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `inventory_categories`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `inventory_items`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `inventory_stock_movements`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `inventory_suppliers`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `library_book_copies`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `library_books`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `library_issues`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `library_policies`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `library_reservations`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `lms_course_materials`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `log_book_entries`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `mentoring_records`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `notification_delivery_logs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `notification_recipients`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `notifications`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `parent_teacher_meetings`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `purchase_order_items`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `purchase_orders`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `purchase_requests`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `quiz_attempts`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `quiz_questions`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `quizzes`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `resource_bookings`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `school_policies`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `staff_division_assignments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_biometric_credentials`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_discipline_records`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_documents`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_fee_assignments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_fee_opening_balances`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_health_incidents`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_import_fee_details`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `student_import_jobs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `students`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `subjects`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `teacher_portal_sessions`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `teacher_sessions`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `teachers`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `timetable_revisions`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `timetable_slots`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `timetable_substitutions`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `transport_allocations`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `transport_maintenance_logs`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `transport_route_stops`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `transport_routes`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `transport_vehicles`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `user_role_assignments`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_platform_all` ON `users`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_support_access_all` ON `SupportAccessSession`: TO erp_super_admin USING (true) WITH CHECK (true)
- `super_admin_users_all` ON `users`: TO erp_super_admin USING (true) WITH CHECK (true)
- `tenant_isolation_erp_user` ON `AttendanceCorrectionAudit`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `AttendanceThresholdConfig`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `AuditLog`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `CertificateApplication`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `CertificateAuditLog`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `CertificateNumberConfig`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `CertificateTemplate`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `Class`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `Department`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `ExamEligibilityOverride`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `ExamHall`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `ExamSubjectSlot`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `Examination`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `FacultyAttendance`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `FacultySubjectAssignment`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `GradingScale`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `Guardian`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `IAAssessment`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `IAComponent`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionAdminInvitation`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionBranding`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionDeletionRequest`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionDomain`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionFeatureOverride`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionMembership`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionSubscription`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `InstitutionUsageMetric`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `Invoice`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `IssuedCertificate`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `MarksAuditLog`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `MarksSheet`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `MembershipRole`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PeriodConfig`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PlatformNotificationTarget`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PromotionAuditLog`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PromotionBatch`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PromotionHistory`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PromotionPolicy`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `PromotionStudentRecord`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `ResultAuditLog`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `ResultBatch`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `Role`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `RolePermission`: TO erp_app_user USING ((EXISTS ( SELECT 1 FROM public."Role" p WHERE ((p.id = "RolePermission"."roleId") AND ((p."institutionId")::text = current_setting('app.current_tenant_id'::text, true)))))) WITH CHECK ((EXISTS ( SELECT 1 FROM public."Role" p WHERE ((p.id = "RolePermission"."roleId") AND ((p."institutionId")::text = current_setting('app.current_tenant_id'::text, true))))))
- `tenant_isolation_erp_user` ON `Section`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `StudentAssessmentMark`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `StudentAttendance`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `StudentComponentScore`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `StudentGuardian`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `StudentSemesterResult`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `StudentSubjectResult`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `SupportAccessSession`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `SupportTicket`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `academic_holidays`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `academic_terms`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `academic_years`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `admission_applications`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `admission_enquiries`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `approval_requests`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `assessment_records`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `asset_maintenance_logs`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `assignment_submissions`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `assignments`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `attendance_records`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `audit_logs`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `biometric_devices`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `biometric_event_receipts`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `biometric_unknown_scans`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `campus_in_out_logs`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `cashier_daily_settlements`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `cashier_settlement_adjustments`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `courses`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `elective_courses`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `elective_selections`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `enrollments`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `events`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `exam_admit_cards`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `exam_results`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `exam_schedules`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `exam_slots`: TO erp_app_user USING ((EXISTS ( SELECT 1 FROM public.exam_schedules p WHERE ((p.id = exam_slots."examScheduleId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true)))))) WITH CHECK ((EXISTS ( SELECT 1 FROM public.exam_schedules p WHERE ((p.id = exam_slots."examScheduleId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true))))))
- `tenant_isolation_erp_user` ON `fee_heads`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fee_invoice_items`: TO erp_app_user USING ((EXISTS ( SELECT 1 FROM public.fee_invoices p WHERE ((p.id = fee_invoice_items."invoiceId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true)))))) WITH CHECK ((EXISTS ( SELECT 1 FROM public.fee_invoices p WHERE ((p.id = fee_invoice_items."invoiceId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true))))))
- `tenant_isolation_erp_user` ON `fee_invoices`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fee_payments`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fee_receipt_configs`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fee_receipt_sequences`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fee_receipts`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fee_signature_assets`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `feedback`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `fixed_assets`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `goods_receipt_notes`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `guardian_accounts`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `guardian_links`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_allocations`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_attendance`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_beds`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_blocks`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_leave_requests`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_maintenance_tickets`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `hostel_rooms`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `inventory_categories`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `inventory_items`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `inventory_stock_movements`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `inventory_suppliers`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `library_book_copies`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `library_books`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `library_issues`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `library_policies`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `library_reservations`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `lms_course_materials`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `log_book_entries`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `mentoring_records`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `notification_delivery_logs`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `notification_recipients`: TO erp_app_user USING ((EXISTS ( SELECT 1 FROM public.notifications p WHERE ((p.id = notification_recipients."notificationId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true)))))) WITH CHECK ((EXISTS ( SELECT 1 FROM public.notifications p WHERE ((p.id = notification_recipients."notificationId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true))))))
- `tenant_isolation_erp_user` ON `notifications`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `parent_teacher_meetings`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `purchase_order_items`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `purchase_orders`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `purchase_requests`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `quiz_attempts`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `quiz_questions`: TO erp_app_user USING ((EXISTS ( SELECT 1 FROM public.quizzes p WHERE ((p.id = quiz_questions."quizId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true)))))) WITH CHECK ((EXISTS ( SELECT 1 FROM public.quizzes p WHERE ((p.id = quiz_questions."quizId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true))))))
- `tenant_isolation_erp_user` ON `quizzes`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `resource_bookings`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `school_policies`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `student_biometric_credentials`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `student_discipline_records`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `student_documents`: TO erp_app_user USING ((EXISTS ( SELECT 1 FROM public.students p WHERE ((p.id = student_documents."studentId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true)))))) WITH CHECK ((EXISTS ( SELECT 1 FROM public.students p WHERE ((p.id = student_documents."studentId") AND (p."institutionId" = current_setting('app.current_tenant_id'::text, true))))))
- `tenant_isolation_erp_user` ON `student_fee_assignments`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `student_fee_opening_balances`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `student_health_incidents`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `student_import_fee_details`: TO erp_app_user USING ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((("institutionId")::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `students`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `subjects`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `teacher_portal_sessions`: TO erp_app_user USING ((institution_id = current_setting('app.current_tenant_id'::text, true))) WITH CHECK ((institution_id = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `teacher_sessions`: TO erp_app_user USING (((institution_id)::text = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (((institution_id)::text = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `teachers`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `timetable_revisions`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `timetable_slots`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `timetable_substitutions`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `transport_allocations`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `transport_maintenance_logs`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `transport_route_stops`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `transport_routes`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `transport_vehicles`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))
- `tenant_isolation_erp_user` ON `users`: TO erp_app_user USING (("institutionId" = current_setting('app.current_tenant_id'::text, true))) WITH CHECK (("institutionId" = current_setting('app.current_tenant_id'::text, true)))


## 9. Existing migration review

42 active folders. Lexicographic ordering puts 10_* through 13_* before 2_* through 9_*; do not rename existing folders.

- `0_init`: 8 CREATE TABLE; executable opening: CREATE SCHEMA IF NOT EXISTS "public"; CREATE TYPE "InstitutionType" AS ENUM ('SCHOOL', 'COLLEGE', 'OTHER'); CREATE TYPE "InstitutionStatus" AS EN.
- `10_event_host_teacher`: 0 CREATE TABLE; executable opening: ALTER TABLE "events" ADD COLUMN "hostTeacherId" TEXT; CREATE INDEX "events_hostTeacherId_idx" ON "events"("hostTeacherId"); ALTER TABLE "events" .
- `10_institution_types`: 0 CREATE TABLE; executable opening: ALTER TYPE "InstitutionType" ADD VALUE IF NOT EXISTS 'ACADEMY'; ALTER TABLE "Institution" ADD COLUMN IF NOT EXISTS "category" TEXT; ALTER TABLE ".
- `10_multi_division_core`: 3 CREATE TABLE; executable opening: SET LOCAL lock_timeout = '5s'; DO $$ DECLARE v_bad TEXT; BEGIN SELECT string_agg(t.name, ', ') INTO v_bad FROM (VALUES ('users'), ('students'), (.
- `11_rls_roles_foundation`: 0 CREATE TABLE; executable opening: DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN CREATE ROLE erp_app_user NOLOGIN NOINHERIT NOBYPASSRLS; EN.
- `12_staff_table_sync`: 1 CREATE TABLE; executable opening: DO $$ BEGIN CREATE TYPE "StaffEmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'VISITING', 'CONTRACT'); EXCEPTION WHEN duplicate_object THEN nu.
- `13_billing_schema_alignment`: 0 CREATE TABLE; executable opening: ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "description" TEXT; ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "providerOrderId" TEXT; CREATE .
- `1_super_admin_platform`: 18 CREATE TABLE; executable opening: CREATE TYPE "OnboardingStage" AS ENUM ('DETAILS', 'PLAN', 'DOMAIN', 'ADMIN', 'REVIEW', 'COMPLETED'); CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY.
- `20261126_saf005_storage`: 2 CREATE TABLE; executable opening: CREATE TYPE "StorageReservationStatus" AS ENUM ('RESERVED','FINALIZED','RELEASED','EXPIRED'); CREATE TABLE "InstitutionStorageUsage" ( "instituti.
- `20261126_saf007_support_access_duration`: 0 CREATE TABLE; executable opening: ALTER TABLE "SupportAccessSession" ADD COLUMN "requestedDurationMinutes" INTEGER NOT NULL DEFAULT 60; ALTER TABLE "SupportAccessSession" ADD CONS.
- `20261127_super_admin_mfa_and_rate_limit`: 2 CREATE TABLE; executable opening: CREATE TABLE "PlatformAdminMfa" ( "id" UUID NOT NULL, "userId" UUID NOT NULL, "encryptedSecret" TEXT NOT NULL, "secretIv" TEXT NOT NULL, "secretT.
- `20261201_student_import_jobs`: 1 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "student_import_jobs" ( "id" UUID NOT NULL, "institutionId" UUID NOT NULL, "actorUserId" TEXT NOT NULL, "fileName" TEX.
- `20261201_student_import_permission`: 0 CREATE TABLE; executable opening: INSERT INTO "Permission" ("id", "name", "code", "description") VALUES ( gen_random_uuid(), 'Bulk Student Import', 'students:import', 'Validate an.
- `20261202_bulk_import_approvals_outbox`: 2 CREATE TABLE; executable opening: ALTER TABLE "student_import_jobs" ADD COLUMN IF NOT EXISTS "submittedForApprovalAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "submittedByUserId" TE.
- `20261202_student_optional_demographics`: 0 CREATE TABLE; executable opening: ALTER TABLE "students" ALTER COLUMN "dateOfBirth" DROP NOT NULL, ALTER COLUMN "gender" DROP NOT NULL, ALTER COLUMN "gender" DROP DEFAULT;.
- `20261204_expense_module`: 3 CREATE TABLE; executable opening: CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED'); CREATE TYPE "ExpensePaymentStatus" AS ENUM ('UNPAID', 'PAID'); CREATE TY.
- `20261207_part1_p0_indexes`: 0 CREATE TABLE; executable opening: CREATE INDEX IF NOT EXISTS "students_institutionId_currentSemester_currentSection_status_idx" ON "students" ("institutionId", "currentSemester", .
- `20261207_subscription_billing_handoff_checkout_idempotency`: 2 CREATE TABLE; executable opening: CREATE TABLE "BillingHandoff" ( "id" UUID NOT NULL, "tokenHash" VARCHAR(64) NOT NULL, "userId" TEXT NOT NULL, "institutionId" TEXT NOT NULL, "pas.
- `20261208_accountant_fee_entry_receipts`: 7 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "fee_heads" ( "id" TEXT NOT NULL, "institutionId" TEXT NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL, "descript.
- `20261208_add_visitor_passes`: 1 CREATE TABLE; executable opening: CREATE TABLE "visitor_passes" ( "id" UUID NOT NULL, "institutionId" TEXT NOT NULL, "passNumber" TEXT NOT NULL, "visitorName" TEXT NOT NULL, "phon.
- `20261208_teacher_portal_indexes`: 0 CREATE TABLE; executable opening: CREATE INDEX IF NOT EXISTS "Department_institutionId_hodStaffId_idx" ON "Department" ("institutionId", "hodStaffId"); CREATE INDEX IF NOT EXISTS .
- `20261210_hostel_infrastructure`: 7 CREATE TABLE; executable opening: CREATE TABLE "hostel_blocks" ( "id" UUID NOT NULL, "institutionId" TEXT NOT NULL, "name" TEXT NOT NULL, "type" TEXT NOT NULL, "wardenUserId" TEXT.
- `20261214130000_teacher_profile_data`: 5 CREATE TABLE; executable opening: DO $$ BEGIN CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$; DO $$ BEGIN CREATE TYPE .
- `20261215_phase1_school_roles_policies_holidays`: 2 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "academic_holidays" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "academicYearId" TE.
- `20261215_phase2_enquiries_documents_withdrawal`: 1 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "admission_enquiries" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "academicYearId" .
- `20261215_phase3_operations_substitutions_ptm`: 3 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "timetable_substitutions" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "date" DATE N.
- `20261215_phase5_school_finance_enhancements`: 0 CREATE TABLE; executable opening: ALTER TABLE "fee_invoices" ADD COLUMN IF NOT EXISTS "instalmentNumber" INTEGER, ADD COLUMN IF NOT EXISTS "instalmentLabel" TEXT, ADD COLUMN IF NO.
- `20261216_permission_catalog_records`: 0 CREATE TABLE; executable opening: INSERT INTO "Permission" ("id", "name", "code", "description") VALUES (gen_random_uuid(), 'View Expenses', 'expense:read', 'View institution-scop.
- `20261216_phase6_library_relational_schema`: 5 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "library_policies" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "divisionId" UUID, ".
- `20261216_phase7_inventory_and_transport_normalization`: 14 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "inventory_categories" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "name" TEXT NOT .
- `20261216_phase8_student_welfare_health_discipline`: 2 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "student_health_incidents" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "divisionId".
- `20261216_timetable_period_configs`: 1 CREATE TABLE; executable opening: CREATE TYPE "PeriodType" AS ENUM ('TEACHING', 'BREAK', 'ASSEMBLY', 'LAB'); CREATE TABLE "PeriodConfig" ( "id" UUID NOT NULL, "institutionId" UUID.
- `20261216_transport_manager_enhancements`: 7 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "transport_drivers" ( "id" UUID NOT NULL DEFAULT gen_random_uuid(), "institutionId" TEXT NOT NULL, "staffId" UUID, "em.
- `2_institution_admin_invitations`: 1 CREATE TABLE; executable opening: CREATE TYPE "ProvisioningStatus" AS ENUM ('PENDING', 'PROVISIONING', 'INVITED', 'FAILED', 'ACTIVATED'); CREATE TYPE "InvitationStatus" AS ENUM ('.
- `3_users_email_unique`: 0 CREATE TABLE; executable opening: DO $$ BEGIN IF EXISTS ( SELECT LOWER(email) FROM "users" WHERE email IS NOT NULL GROUP BY LOWER(email) HAVING COUNT(*) > 1 ) THEN RAISE EXCEPTION.
- `4_users_pending_activation`: 0 CREATE TABLE; executable opening: ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;.
- `5_users_email_case_insensitive`: 0 CREATE TABLE; executable opening: DO $$ BEGIN IF EXISTS ( SELECT 1 FROM "users" WHERE email IS NOT NULL GROUP BY LOWER(BTRIM(email)) HAVING COUNT(*) > 1 ) THEN RAISE EXCEPTION 'Ca.
- `6_biometric_credentials_and_devices`: 4 CREATE TABLE; executable opening: CREATE TABLE IF NOT EXISTS "student_biometric_credentials" ( "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text, "institutionId" TEXT NOT NULL, ".
- `6_otp_auth_tables`: 2 CREATE TABLE; executable opening: CREATE TABLE "OtpToken" ( "id" UUID NOT NULL, "mobile" TEXT NOT NULL, "tokenHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL, "attempts" IN.
- `7_subscription_razorpay_billing`: 0 CREATE TABLE; executable opening: ALTER TABLE "Invoice" ADD COLUMN "description" TEXT; ALTER TABLE "Payment" ADD COLUMN "providerOrderId" TEXT; CREATE UNIQUE INDEX "Payment_provid.
- `8_student_capacity_limit`: 0 CREATE TABLE; executable opening: ALTER TABLE "SubscriptionPlan" ADD COLUMN IF NOT EXISTS "studentLimit" INTEGER; DO $$ BEGIN IF NOT EXISTS ( SELECT 1 FROM pg_constraint WHERE con.
- `9_pending_registration`: 1 CREATE TABLE; executable opening: CREATE TABLE "PendingRegistration" ( "id" TEXT NOT NULL, "mobile" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT .


Confirmed redesign candidates:
- 0_init is platform-only and not an app baseline.
- 10_event_host_teacher requires existing events/teachers; physical TEXT FK matches export but Prisma declares UUID.
- 20261127_super_admin_mfa_and_rate_limit references PlatformUser; export uses User.
- 12_staff_table_sync uses UUID tenant/user/department references against exported TEXT targets.
- 20261216_timetable_period_configs uses UUID/platform institution relation against app TEXT tenant/year identity.
- 10_multi_division_core documents pre-existing schema and deferred TEXT/UUID FKs; it is forward work, not a baseline.
- 10_institution_types alters both registry generations; verify independently.
- Other additive/index migrations remain conditional on table/column/type parity; IF NOT EXISTS does not verify definition equivalence.


### Migration-by-migration relation prerequisite audit

This scan lists table-creation statements and relations targeted by ALTER TABLE or CREATE INDEX, compared with names in the export. It does not validate all columns, types, predicates, enum values, FK actions, RLS semantics, data preconditions, permissions, or migration-history state. A “target exists” result is not an approval to apply.

| Folder | Tables created | ALTER/INDEX targets | Target absent in export | Static disposition |
|---|---|---|---|---|
| `0_init` | `Institution`, `User`, `InstitutionMembership`, `Role`, `Permission`, `MembershipRole`, `RolePermission`, `AuditLog` | `Institution`, `User`, `InstitutionMembership`, `Role`, `Permission`, `MembershipRole`, `RolePermission`, `AuditLog` | none | targets exist; columns/types still require validation |
| `10_event_host_teacher` | — | `events` | none | no tables created; targets exist; columns/types still require validation |
| `10_institution_types` | — | `Institution`, `institutions`, `SubscriptionPlan` | none | no tables created; targets exist; columns/types still require validation |
| `10_multi_division_core` | `institution_divisions`, `staff_division_assignments`, `division_memberships` | `institution_divisions`, `staff_division_assignments`, `division_memberships`, `users`, `Department`, `courses`, `Class`, `students`, `StudentEnrollmentHistory`, `enrollments`, `fee_invoices`, `Role` | none | targets exist; columns/types still require validation |
| `11_rls_roles_foundation` | — | — | none | no tables created; no table/index target detected |
| `12_staff_table_sync` | `Staff` | `Staff` | none | targets exist; columns/types still require validation |
| `13_billing_schema_alignment` | — | `Invoice`, `Payment` | none | no tables created; targets exist; columns/types still require validation |
| `1_super_admin_platform` | `SubscriptionPlan`, `PlatformFeature`, `PlanFeature`, `InstitutionFeatureOverride`, `InstitutionSubscription`, `SubscriptionEvent`, `Invoice`, `Payment`, `InstitutionBranding`, `InstitutionDomain`, `InstitutionUsageMetric`, `SupportTicket`, `SupportTicketNote`, `SupportAccessSession`, `PlatformNotification`, `PlatformNotificationTarget`, `InstitutionDeletionRequest`, `PlatformSetting` | `Institution`, `AuditLog`, `SubscriptionPlan`, `PlatformFeature`, `PlanFeature`, `InstitutionFeatureOverride`, `InstitutionSubscription`, `SubscriptionEvent`, `Invoice`, `Payment`, `InstitutionDomain`, `InstitutionUsageMetric`, `SupportTicket`, `SupportTicketNote`, `SupportAccessSession`, `PlatformNotification`, `PlatformNotificationTarget`, `InstitutionDeletionRequest`, `InstitutionBranding`, `PlatformSetting` | none | targets exist; columns/types still require validation |
| `20261126_saf005_storage` | `InstitutionStorageUsage`, `StorageUploadReservation` | `StorageUploadReservation`, `InstitutionStorageUsage` | none | targets exist; columns/types still require validation |
| `20261126_saf007_support_access_duration` | — | `SupportAccessSession` | none | no tables created; targets exist; columns/types still require validation |
| `20261127_super_admin_mfa_and_rate_limit` | `PlatformAdminMfa`, `LoginRateLimit` | `PlatformAdminMfa`, `LoginRateLimit` | none | targets exist; columns/types still require validation |
| `20261201_student_import_jobs` | `student_import_jobs` | `student_import_jobs` | none | targets exist; columns/types still require validation |
| `20261201_student_import_permission` | — | — | none | no tables created; no table/index target detected |
| `20261202_bulk_import_approvals_outbox` | `student_import_records`, `email_outbox_jobs` | `student_import_jobs`, `student_import_records`, `email_outbox_jobs` | none | targets exist; columns/types still require validation |
| `20261202_student_optional_demographics` | — | `students` | none | no tables created; targets exist; columns/types still require validation |
| `20261204_expense_module` | `expense_categories`, `expense_vendors`, `expenses` | `expense_categories`, `expense_vendors`, `expenses` | none | targets exist; columns/types still require validation |
| `20261207_part1_p0_indexes` | — | `students`, `timetable_slots`, `attendance_records`, `assessment_records`, `teacher_portal_sessions` | none | no tables created; targets exist; columns/types still require validation |
| `20261207_subscription_billing_handoff_checkout_idempotency` | `BillingHandoff`, `SubscriptionCheckoutRequest` | `BillingHandoff`, `Invoice`, `SubscriptionCheckoutRequest` | none | targets exist; columns/types still require validation |
| `20261208_accountant_fee_entry_receipts` | `fee_heads`, `fee_signature_assets`, `fee_receipt_configs`, `fee_receipt_sequences`, `cashier_daily_settlements`, `cashier_settlement_adjustments`, `notification_delivery_logs` | `fee_heads`, `fee_signature_assets`, `fee_receipt_configs`, `fee_receipt_sequences`, `fee_payments`, `fee_receipts`, `cashier_daily_settlements`, `cashier_settlement_adjustments`, `notification_delivery_logs`, `fee_invoices` | none | targets exist; columns/types still require validation |
| `20261208_add_visitor_passes` | `visitor_passes` | `visitor_passes` | none | targets exist; columns/types still require validation |
| `20261208_teacher_portal_indexes` | — | `Department`, `Section`, `timetable_slots`, `teachers`, `attendance_records`, `assessment_records`, `exam_results`, `assignment_submissions`, `quiz_attempts`, `mentoring_records`, `notification_recipients`, `approval_requests`, `teacher_portal_sessions`, `assignments`, `quizzes` | none | no tables created; targets exist; columns/types still require validation |
| `20261210_hostel_infrastructure` | `hostel_blocks`, `hostel_rooms`, `hostel_beds`, `hostel_allocations`, `hostel_leave_requests`, `hostel_maintenance_tickets`, `hostel_attendance` | `hostel_blocks`, `hostel_rooms`, `hostel_beds`, `hostel_allocations`, `hostel_leave_requests`, `hostel_maintenance_tickets`, `hostel_attendance` | none | targets exist; columns/types still require validation |
| `20261214130000_teacher_profile_data` | `Staff`, `teacher_qualifications`, `teacher_documents`, `teacher_bank_information`, `teacher_profile_correction_requests` | `Staff`, `teacher_qualifications`, `teacher_documents`, `teacher_bank_information`, `teacher_profile_correction_requests` | none | targets exist; columns/types still require validation |
| `20261215_phase1_school_roles_policies_holidays` | `academic_holidays`, `school_policies` | `academic_holidays`, `school_policies`, `public` | `public` | references absent export relation(s) |
| `20261215_phase2_enquiries_documents_withdrawal` | `admission_enquiries` | `admission_enquiries`, `admission_applications`, `students`, `student_documents` | none | targets exist; columns/types still require validation |
| `20261215_phase3_operations_substitutions_ptm` | `timetable_substitutions`, `timetable_revisions`, `parent_teacher_meetings` | `timetable_substitutions`, `timetable_revisions`, `lms_course_materials`, `assignments`, `notifications`, `notification_recipients`, `parent_teacher_meetings`, `public` | `public` | references absent export relation(s) |
| `20261215_phase5_school_finance_enhancements` | — | `fee_invoices`, `fee_receipts` | none | no tables created; targets exist; columns/types still require validation |
| `20261216_permission_catalog_records` | — | — | none | no tables created; no table/index target detected |
| `20261216_phase6_library_relational_schema` | `library_policies`, `library_books`, `library_book_copies`, `library_issues`, `library_reservations` | `library_policies`, `library_books`, `library_book_copies`, `library_issues`, `library_reservations`, `public` | `public` | references absent export relation(s) |
| `20261216_phase7_inventory_and_transport_normalization` | `inventory_categories`, `inventory_suppliers`, `inventory_items`, `purchase_requests`, `purchase_orders`, `purchase_order_items`, `goods_receipt_notes`, `inventory_stock_movements`, `fixed_assets`, `asset_maintenance_logs`, `transport_vehicles`, `transport_routes`, `transport_route_stops`, `transport_maintenance_logs` | `inventory_categories`, `inventory_suppliers`, `inventory_items`, `purchase_requests`, `purchase_orders`, `purchase_order_items`, `goods_receipt_notes`, `inventory_stock_movements`, `fixed_assets`, `asset_maintenance_logs`, `transport_vehicles`, `transport_routes`, `transport_route_stops`, `transport_maintenance_logs`, `transport_allocations`, `public` | `public` | references absent export relation(s) |
| `20261216_phase8_student_welfare_health_discipline` | `student_health_incidents`, `student_discipline_records` | `student_health_incidents`, `student_discipline_records`, `public` | `public` | references absent export relation(s) |
| `20261216_timetable_period_configs` | `PeriodConfig` | `PeriodConfig` | none | targets exist; columns/types still require validation |
| `20261216_transport_manager_enhancements` | `transport_drivers`, `transport_attendants`, `transport_vehicles`, `transport_vehicle_documents`, `transport_routes`, `transport_stops`, `transport_schedules` | `transport_vehicles`, `transport_vehicle_documents`, `transport_drivers`, `transport_attendants`, `transport_routes`, `transport_stops`, `transport_schedules`, `transport_allocations`, `public` | `public`, `transport_attendants`, `transport_drivers`, `transport_schedules`, `transport_stops`, `transport_vehicle_documents` | references absent export relation(s) |
| `2_institution_admin_invitations` | `InstitutionAdminInvitation` | `Institution`, `InstitutionAdminInvitation` | none | targets exist; columns/types still require validation |
| `3_users_email_unique` | — | `users` | none | no tables created; targets exist; columns/types still require validation |
| `4_users_pending_activation` | — | `users` | none | no tables created; targets exist; columns/types still require validation |
| `5_users_email_case_insensitive` | — | `users`, `User` | none | no tables created; targets exist; columns/types still require validation |
| `6_biometric_credentials_and_devices` | `student_biometric_credentials`, `biometric_devices`, `biometric_event_receipts`, `biometric_unknown_scans` | `student_biometric_credentials`, `biometric_devices`, `biometric_event_receipts`, `biometric_unknown_scans` | none | targets exist; columns/types still require validation |
| `6_otp_auth_tables` | `OtpToken`, `OtpRateLimit` | `OtpToken` | none | targets exist; columns/types still require validation |
| `7_subscription_razorpay_billing` | — | `Invoice`, `Payment` | none | no tables created; targets exist; columns/types still require validation |
| `8_student_capacity_limit` | — | `SubscriptionPlan` | none | no tables created; targets exist; columns/types still require validation |
| `9_pending_registration` | `PendingRegistration` | `PendingRegistration` | none | targets exist; columns/types still require validation |

## 10. Canonical baseline design
- Treat export as private structural evidence, not executable migration SQL.
- Approve registry separation, table/view ownership, scalar types, enums, defaults, FK actions, and operational table owners.
- Reconcile Prisma mappings to the approved contract; do not convert TEXT IDs to UUID without staged data analysis.
- Create one reviewed baseline for an empty disposable database; do not concatenate current migrations or include data.
- Provision roles/grants explicitly before RLS policies; keep secrets outside SQL.
- Add timestamped forward migrations in dependency order: role prerequisites, enums, registries/core tables, dependent tables, FKs/uniques, indexes, views, then RLS/policies/grants.
- Preserve existing folder names and separately design adoption for databases with existing history.


## 11. Fresh disposable PostgreSQL validation plan
- Use a new disposable database, not partially migrated sst_erp_test; assert loopback host, port and database before each command.
- Replay baseline and approved migrations sequentially; stop on first failure.
- Compare catalog tables/views/columns/types/null/defaults, PK/FK actions, unique/index definitions, enums, RLS/policies and grants.
- Verify the two registry boundaries and all six view definitions/dependencies.
- Test least-privilege roles, tenant A/B isolation, platform admin access, and unauthenticated denial.
- Run Prisma validation/client generation plus representative synthetic integration tests.
- Test rollback/recovery on a second disposable DB; no production change without separate authorization and verified backup.


## 12. Owner approval decisions
- Which missing transport models should exist in Supabase, and who owns the five export-only tables?
- Are application/platform registries permanently separate? If linked, what authoritative mapping is used?
- Which TEXT/UUID type is canonical per field and is any conversion approved?
- Which enum labels, nullability, defaults and timestamp semantics are approved?
- Which compatibility views remain and what is the retirement criterion?
- Who provisions roles, role memberships, grants/default privileges and connection identities?
- What FK delete actions preserve financial, academic, identity, subscription and audit history?
- How will existing migration histories be adopted without renaming/rewriting applied folders?


## Appendix A. Every exported table column
Format: column / PostgreSQL type / nullability / default. Export fact only.

### `AttendanceCorrectionAudit`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `attendanceId`: `uuid`; NOT NULL
- `previousStatus`: `public."AttendanceStatus"`; NOT NULL
- `newStatus`: `public."AttendanceStatus"`; NOT NULL
- `reason`: `text`; NOT NULL
- `correctedByUserId`: `text`; NOT NULL
- `correctedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `AttendanceThresholdConfig`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NULL
- `academicTermId`: `uuid`; NULL
- `courseId`: `text`; NULL
- `classId`: `uuid`; NULL
- `minAttendancePercentage`: `numeric(5,2)`; NOT NULL; DEFAULT `75.00`
- `warningAttendancePercentage`: `numeric(5,2)`; NOT NULL; DEFAULT `65.00`
- `medicalConcessionPercentage`: `numeric(5,2)`; NULL
- `isDefault`: `boolean`; NOT NULL; DEFAULT `false`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `AuditLog`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NULL
- `userId`: `uuid`; NULL
- `action`: `text`; NOT NULL
- `entity`: `text`; NOT NULL
- `entityId`: `text`; NULL
- `metadata`: `jsonb`; NULL
- `ipAddress`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `requestId`: `text`; NULL
- `result`: `text`; NULL

### `BillingHandoff`
- `id`: `uuid`; NOT NULL
- `tokenHash`: `character varying(64)`; NOT NULL
- `userId`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `passwordSignature`: `character varying(64)`; NOT NULL
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `consumedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `CertificateApplication`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `templateId`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `applicationNumber`: `text`; NOT NULL
- `purpose`: `text`; NOT NULL
- `additionalData`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'SUBMITTED'::text`
- `feeCleared`: `boolean`; NOT NULL; DEFAULT `true`
- `duesCleared`: `boolean`; NOT NULL; DEFAULT `true`
- `submittedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `reviewedByUserId`: `text`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `approvedByUserId`: `text`; NULL
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `rejectionReason`: `text`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `CertificateAuditLog`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `applicationId`: `uuid`; NULL
- `issuedCertificateId`: `uuid`; NULL
- `studentId`: `text`; NULL
- `action`: `text`; NOT NULL
- `previousStatus`: `text`; NULL
- `newStatus`: `text`; NULL
- `reason`: `text`; NOT NULL
- `performedByUserId`: `text`; NOT NULL
- `ipAddress`: `text`; NULL
- `userAgent`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `CertificateNumberConfig`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `templateId`: `uuid`; NULL
- `certificateType`: `text`; NOT NULL
- `prefix`: `text`; NOT NULL
- `suffix`: `text`; NULL
- `includeYear`: `boolean`; NOT NULL; DEFAULT `true`
- `delimiter`: `text`; NOT NULL; DEFAULT `'/'::text`
- `sequenceLength`: `integer`; NOT NULL; DEFAULT `4`
- `currentSequence`: `integer`; NOT NULL; DEFAULT `0`
- `resetPeriod`: `text`; NULL; DEFAULT `'YEARLY'::text`
- `lastResetYear`: `integer`; NULL
- `lastResetMonth`: `integer`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `CertificateTemplate`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `type`: `public."CertificateType"`; NOT NULL; DEFAULT `'BONAFIDE'::public."CertificateType"`
- `description`: `text`; NULL
- `templateBody`: `text`; NOT NULL; DEFAULT `'This is to certify that {{studentName}} has successfully completed...'::text`
- `headerHtml`: `text`; NULL
- `footerHtml`: `text`; NULL
- `requiresApproval`: `boolean`; NOT NULL; DEFAULT `true`
- `validityMonths`: `integer`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Class`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `courseId`: `uuid`; NULL
- `academicYearId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `semester`: `integer`; NULL
- `year`: `integer`; NULL
- `stream`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `divisionId`: `uuid`; NULL
- `gradeLevel`: `text`; NULL

### `Department`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `description`: `text`; NULL
- `email`: `text`; NULL
- `phone`: `text`; NULL
- `hodStaffId`: `uuid`; NULL
- `studentCapacity`: `integer`; NULL; DEFAULT `0`
- `status`: `public."DepartmentStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."DepartmentStatus"`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `divisionId`: `uuid`; NULL

### `ExamEligibilityOverride`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `examinationId`: `uuid`; NOT NULL
- `examSubjectSlotId`: `uuid`; NULL
- `studentId`: `text`; NOT NULL
- `type`: `public."OverrideType"`; NOT NULL
- `reason`: `text`; NOT NULL
- `previousStatus`: `text`; NULL
- `status`: `public."OverrideStatus"`; NOT NULL; DEFAULT `'PENDING'::public."OverrideStatus"`
- `requestedByUserId`: `text`; NOT NULL
- `approvedByUserId`: `text`; NULL
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `ExamHall`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NULL
- `building`: `text`; NOT NULL
- `floor`: `text`; NULL
- `capacity`: `integer`; NOT NULL
- `facilities`: `text`; NULL
- `status`: `public."ExamHallStatus"`; NOT NULL; DEFAULT `'AVAILABLE'::public."ExamHallStatus"`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `ExamSubjectSlot`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `examinationId`: `uuid`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `sectionId`: `uuid`; NULL
- `examHallId`: `uuid`; NULL
- `invigilatorStaffId`: `uuid`; NULL
- `examDate`: `date`; NOT NULL
- `startTime`: `text`; NOT NULL
- `endTime`: `text`; NOT NULL
- `durationMinutes`: `integer`; NOT NULL
- `maxMarks`: `numeric(5,2)`; NOT NULL
- `passingMarks`: `numeric(5,2)`; NOT NULL
- `session`: `text`; NULL
- `status`: `public."ExamStatus"`; NOT NULL; DEFAULT `'SCHEDULED'::public."ExamStatus"`
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Examination`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `type`: `public."ExamType"`; NOT NULL
- `startDate`: `timestamp(3) without time zone`; NOT NULL
- `endDate`: `timestamp(3) without time zone`; NOT NULL
- `registrationDeadline`: `timestamp(3) without time zone`; NULL
- `status`: `public."ExamStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."ExamStatus"`
- `description`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `FacultyAttendance`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `date`: `date`; NOT NULL
- `checkInTime`: `timestamp(3) without time zone`; NULL
- `checkOutTime`: `timestamp(3) without time zone`; NULL
- `workingMinutes`: `integer`; NULL
- `status`: `public."FacultyAttendanceStatus"`; NOT NULL; DEFAULT `'PRESENT'::public."FacultyAttendanceStatus"`
- `remarks`: `text`; NULL
- `verifiedByUserId`: `text`; NULL
- `verificationNotes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `FacultySubjectAssignment`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `sectionId`: `uuid`; NOT NULL
- `isPrimary`: `boolean`; NOT NULL; DEFAULT `true`
- `assignedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `GradingScale`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `courseId`: `text`; NULL
- `name`: `text`; NOT NULL
- `grade`: `text`; NOT NULL
- `minPercentage`: `numeric(5,2)`; NOT NULL
- `maxPercentage`: `numeric(5,2)`; NOT NULL
- `gradePoint`: `numeric(4,2)`; NOT NULL
- `description`: `text`; NULL
- `isPassing`: `boolean`; NOT NULL; DEFAULT `true`
- `displayOrder`: `integer`; NOT NULL; DEFAULT `1`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Guardian`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `userId`: `text`; NULL
- `guardianUniqueId`: `text`; NOT NULL
- `fullName`: `text`; NOT NULL
- `relationship`: `public."GuardianRelationship"`; NOT NULL; DEFAULT `'OTHER'::public."GuardianRelationship"`
- `phone`: `text`; NOT NULL
- `alternatePhone`: `text`; NULL
- `email`: `text`; NULL
- `addressLine`: `text`; NULL
- `city`: `text`; NULL
- `state`: `text`; NULL
- `postalCode`: `text`; NULL
- `occupation`: `text`; NULL
- `company`: `text`; NULL
- `status`: `public."GuardianStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."GuardianStatus"`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `IAAssessment`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `courseId`: `text`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `sectionId`: `uuid`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `type`: `public."IAAssessmentType"`; NOT NULL
- `assessmentDate`: `date`; NOT NULL
- `maxMarks`: `numeric(5,2)`; NOT NULL
- `passingMarks`: `numeric(5,2)`; NULL
- `weightagePercentage`: `numeric(5,2)`; NULL
- `status`: `public."IAAssessmentStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."IAAssessmentStatus"`
- `createdById`: `uuid`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `IAComponent`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `assessmentId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `type`: `text`; NULL
- `maxMarks`: `numeric(5,2)`; NOT NULL
- `weightagePercentage`: `numeric(5,2)`; NOT NULL
- `passingMarks`: `numeric(5,2)`; NULL
- `displayOrder`: `integer`; NOT NULL; DEFAULT `1`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Institution`
- `id`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `slug`: `text`; NOT NULL
- `type`: `public."InstitutionType"`; NOT NULL
- `status`: `public."InstitutionStatus"`; NOT NULL; DEFAULT `'PENDING'::public."InstitutionStatus"`
- `email`: `text`; NULL
- `phone`: `text`; NULL
- `address`: `text`; NULL
- `city`: `text`; NULL
- `state`: `text`; NULL
- `country`: `text`; NOT NULL; DEFAULT `'India'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `archivedAt`: `timestamp(3) without time zone`; NULL
- `code`: `text`; NULL
- `onboardingStage`: `public."OnboardingStage"`; NOT NULL; DEFAULT `'DETAILS'::public."OnboardingStage"`
- `postalCode`: `text`; NULL
- `website`: `text`; NULL
- `provisioningStatus`: `public."ProvisioningStatus"`; NOT NULL; DEFAULT `'PENDING'::public."ProvisioningStatus"`
- `primaryAdminUserId`: `uuid`; NULL
- `category`: `text`; NULL

### `InstitutionAdminInvitation`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `platformUserId`: `uuid`; NOT NULL
- `email`: `text`; NOT NULL
- `tokenHash`: `text`; NOT NULL
- `status`: `public."InvitationStatus"`; NOT NULL; DEFAULT `'PENDING'::public."InvitationStatus"`
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `sentAt`: `timestamp(3) without time zone`; NULL
- `acceptedAt`: `timestamp(3) without time zone`; NULL
- `revokedAt`: `timestamp(3) without time zone`; NULL
- `failedReason`: `text`; NULL
- `attemptCount`: `integer`; NOT NULL; DEFAULT `0`
- `lastAttemptAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionBranding`
- `institutionId`: `uuid`; NOT NULL
- `displayName`: `text`; NULL
- `logoUrl`: `text`; NULL
- `primaryColor`: `text`; NOT NULL; DEFAULT `'#153B66'::text`
- `secondaryColor`: `text`; NOT NULL; DEFAULT `'#2563EB'::text`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionDeletionRequest`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `requestedById`: `uuid`; NOT NULL
- `approvedById`: `uuid`; NULL
- `reason`: `text`; NOT NULL
- `status`: `public."DeletionRequestStatus"`; NOT NULL; DEFAULT `'REQUESTED'::public."DeletionRequestStatus"`
- `requestedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `scheduledFor`: `timestamp(3) without time zone`; NULL
- `completedAt`: `timestamp(3) without time zone`; NULL
- `retentionUntil`: `timestamp(3) without time zone`; NULL

### `InstitutionDomain`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `domain`: `text`; NOT NULL
- `status`: `public."DomainStatus"`; NOT NULL; DEFAULT `'PENDING_VERIFICATION'::public."DomainStatus"`
- `verificationToken`: `text`; NOT NULL
- `verifiedAt`: `timestamp(3) without time zone`; NULL
- `activatedAt`: `timestamp(3) without time zone`; NULL
- `removedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionFeatureOverride`
- `institutionId`: `uuid`; NOT NULL
- `featureId`: `uuid`; NOT NULL
- `enabled`: `boolean`; NOT NULL
- `reason`: `text`; NULL
- `expiresAt`: `timestamp(3) without time zone`; NULL
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionMembership`
- `id`: `uuid`; NOT NULL
- `userId`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `status`: `public."MembershipStatus"`; NOT NULL; DEFAULT `'INVITED'::public."MembershipStatus"`
- `joinedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionStorageUsage`
- `institutionId`: `uuid`; NOT NULL
- `usedBytes`: `bigint`; NOT NULL; DEFAULT `0`
- `reservedBytes`: `bigint`; NOT NULL; DEFAULT `0`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionSubscription`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `planId`: `uuid`; NOT NULL
- `status`: `public."SubscriptionStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."SubscriptionStatus"`
- `startsAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `endsAt`: `timestamp(3) without time zone`; NULL
- `renewsAt`: `timestamp(3) without time zone`; NULL
- `cancelledAt`: `timestamp(3) without time zone`; NULL
- `createdById`: `uuid`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `InstitutionUsageMetric`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `metric`: `text`; NOT NULL
- `value`: `numeric(20,4)`; NOT NULL
- `unit`: `text`; NOT NULL
- `source`: `text`; NOT NULL
- `measuredAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Invoice`
- `id`: `uuid`; NOT NULL
- `invoiceNumber`: `text`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `subscriptionId`: `uuid`; NULL
- `currency`: `text`; NOT NULL; DEFAULT `'INR'::text`
- `subtotal`: `numeric(12,2)`; NOT NULL
- `tax`: `numeric(12,2)`; NOT NULL; DEFAULT `0`
- `total`: `numeric(12,2)`; NOT NULL
- `status`: `public."InvoiceStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."InvoiceStatus"`
- `issuedAt`: `timestamp(3) without time zone`; NULL
- `dueAt`: `timestamp(3) without time zone`; NULL
- `paidAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `description`: `text`; NULL

### `IssuedCertificate`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `applicationId`: `uuid`; NULL
- `templateId`: `uuid`; NOT NULL
- `studentId`: `uuid`; NOT NULL
- `certificateNumber`: `text`; NOT NULL; DEFAULT `''::text`
- `verificationCode`: `text`; NOT NULL
- `certificateType`: `public."CertificateType"`; NOT NULL; DEFAULT `'BONAFIDE'::public."CertificateType"`
- `title`: `text`; NOT NULL; DEFAULT `'Bonafide Certificate'::text`
- `contentSnapshot`: `text`; NOT NULL; DEFAULT `''::text`
- `status`: `public."IssuedCertificateStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."IssuedCertificateStatus"`
- `issuedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `expiresAt`: `timestamp(3) without time zone`; NULL
- `issuedByUserId`: `uuid`; NULL
- `isRevoked`: `boolean`; NOT NULL; DEFAULT `false`
- `revokedAt`: `timestamp(3) without time zone`; NULL
- `revokedByUserId`: `uuid`; NULL
- `revocationReason`: `text`; NULL
- `reissuedFromId`: `uuid`; NULL
- `reissueReason`: `text`; NULL
- `qrCodePayload`: `text`; NULL
- `pdfUrl`: `text`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `LoginRateLimit`
- `id`: `uuid`; NOT NULL
- `key`: `text`; NOT NULL
- `failureCount`: `integer`; NOT NULL; DEFAULT `0`
- `windowStart`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `lockedUntil`: `timestamp(3) without time zone`; NULL
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `MarksAuditLog`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `assessmentMarkId`: `uuid`; NOT NULL
- `action`: `text`; NOT NULL
- `previousMarks`: `numeric(5,2)`; NULL
- `newMarks`: `numeric(5,2)`; NULL
- `previousAttendance`: `public."MarkAttendanceStatus"`; NULL
- `newAttendance`: `public."MarkAttendanceStatus"`; NULL
- `reason`: `text`; NOT NULL
- `changedByUserId`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `MarksSheet`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `contextType`: `public."AssessmentContext"`; NOT NULL
- `examinationId`: `uuid`; NULL
- `examSubjectSlotId`: `uuid`; NULL
- `iaAssessmentId`: `uuid`; NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `courseId`: `text`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `sectionId`: `uuid`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `evaluatedByStaffId`: `uuid`; NOT NULL
- `submittedByUserId`: `text`; NULL
- `reviewedByUserId`: `text`; NULL
- `status`: `public."MarksSheetStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."MarksSheetStatus"`
- `submittedAt`: `timestamp(3) without time zone`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `isLocked`: `boolean`; NOT NULL; DEFAULT `false`
- `lockedAt`: `timestamp(3) without time zone`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `MembershipRole`
- `membershipId`: `uuid`; NOT NULL
- `roleId`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `assignedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `OtpRateLimit`
- `mobile`: `text`; NOT NULL
- `lastSentAt`: `timestamp(3) without time zone`; NOT NULL
- `sendCount`: `integer`; NOT NULL; DEFAULT `0`
- `windowStart`: `timestamp(3) without time zone`; NOT NULL

### `OtpToken`
- `id`: `uuid`; NOT NULL
- `mobile`: `text`; NOT NULL
- `tokenHash`: `text`; NOT NULL
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `attempts`: `integer`; NOT NULL; DEFAULT `0`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `Payment`
- `id`: `uuid`; NOT NULL
- `invoiceId`: `uuid`; NOT NULL
- `amount`: `numeric(12,2)`; NOT NULL
- `currency`: `text`; NOT NULL; DEFAULT `'INR'::text`
- `status`: `public."PaymentStatus"`; NOT NULL; DEFAULT `'PENDING'::public."PaymentStatus"`
- `provider`: `text`; NULL
- `providerReference`: `text`; NULL
- `failureReason`: `text`; NULL
- `metadata`: `jsonb`; NULL
- `paidAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `providerOrderId`: `text`; NULL

### `PendingRegistration`
- `id`: `text`; NOT NULL
- `mobile`: `text`; NOT NULL
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `PeriodConfig`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `periodNumber`: `integer`; NOT NULL
- `name`: `text`; NOT NULL
- `startTime`: `text`; NOT NULL
- `endTime`: `text`; NOT NULL
- `durationMinutes`: `integer`; NOT NULL
- `type`: `public."PeriodType"`; NOT NULL; DEFAULT `'TEACHING'::public."PeriodType"`
- `isBreak`: `boolean`; NOT NULL; DEFAULT `false`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Permission`
- `id`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `description`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `PlanFeature`
- `planId`: `uuid`; NOT NULL
- `featureId`: `uuid`; NOT NULL
- `enabled`: `boolean`; NOT NULL; DEFAULT `true`
- `limitValue`: `integer`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `PlatformAdminMfa`
- `id`: `uuid`; NOT NULL
- `userId`: `uuid`; NOT NULL
- `encryptedSecret`: `text`; NOT NULL
- `secretIv`: `text`; NOT NULL
- `secretTag`: `text`; NOT NULL
- `isEnrolled`: `boolean`; NOT NULL; DEFAULT `false`
- `enrolledAt`: `timestamp(3) without time zone`; NULL
- `lastUsedCounter`: `bigint`; NOT NULL; DEFAULT `0`
- `backupCodes`: `jsonb`; NOT NULL; DEFAULT `'[]'::jsonb`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `PlatformFeature`
- `id`: `uuid`; NOT NULL
- `code`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `description`: `text`; NULL
- `category`: `text`; NOT NULL
- `isAvailable`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `PlatformNotification`
- `id`: `uuid`; NOT NULL
- `title`: `text`; NOT NULL
- `body`: `text`; NOT NULL
- `status`: `public."NotificationStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."NotificationStatus"`
- `targetAll`: `boolean`; NOT NULL; DEFAULT `true`
- `scheduledAt`: `timestamp(3) without time zone`; NULL
- `publishedAt`: `timestamp(3) without time zone`; NULL
- `expiresAt`: `timestamp(3) without time zone`; NULL
- `createdById`: `uuid`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `PlatformNotificationTarget`
- `notificationId`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL

### `PlatformSetting`
- `key`: `text`; NOT NULL
- `value`: `jsonb`; NOT NULL
- `description`: `text`; NULL
- `updatedById`: `uuid`; NULL
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `PromotionAuditLog`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `promotionBatchId`: `uuid`; NULL
- `studentId`: `text`; NULL
- `action`: `text`; NOT NULL
- `previousState`: `text`; NULL
- `newState`: `text`; NULL
- `reason`: `text`; NOT NULL
- `performedByUserId`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `PromotionBatch`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `policyId`: `uuid`; NULL
- `batchName`: `text`; NOT NULL
- `batchNumber`: `text`; NOT NULL
- `sourceAcademicYearId`: `uuid`; NOT NULL
- `sourceCourseId`: `uuid`; NOT NULL
- `sourceClassId`: `uuid`; NULL
- `sourceSectionId`: `uuid`; NULL
- `targetAcademicYearId`: `uuid`; NOT NULL
- `targetCourseId`: `uuid`; NOT NULL
- `targetClassId`: `uuid`; NULL
- `targetSectionId`: `uuid`; NULL
- `status`: `public."PromotionBatchStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."PromotionBatchStatus"`
- `totalStudents`: `integer`; NOT NULL; DEFAULT `0`
- `promotedCount`: `integer`; NOT NULL; DEFAULT `0`
- `conditionallyPromotedCount`: `integer`; NOT NULL; DEFAULT `0`
- `detainedCount`: `integer`; NOT NULL; DEFAULT `0`
- `heldCount`: `integer`; NOT NULL; DEFAULT `0`
- `processedAt`: `timestamp(3) without time zone`; NULL
- `approvedByUserId`: `uuid`; NULL
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `executedByUserId`: `uuid`; NULL
- `executedAt`: `timestamp(3) without time zone`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `PromotionHistory`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `promotionBatchId`: `uuid`; NOT NULL
- `promotionRecordId`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `fromAcademicYearId`: `text`; NOT NULL
- `fromCourseId`: `text`; NOT NULL
- `fromClassId`: `uuid`; NOT NULL
- `fromSectionId`: `uuid`; NULL
- `toAcademicYearId`: `text`; NOT NULL
- `toCourseId`: `text`; NOT NULL
- `toClassId`: `uuid`; NOT NULL
- `toSectionId`: `uuid`; NULL
- `decision`: `text`; NOT NULL
- `cgpaSnapshot`: `numeric(4,2)`; NULL
- `backlogsSnapshot`: `integer`; NOT NULL; DEFAULT `0`
- `promotedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `executedByUserId`: `text`; NULL
- `remarks`: `text`; NULL

### `PromotionPolicy`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `courseId`: `uuid`; NULL
- `name`: `text`; NOT NULL
- `description`: `text`; NULL
- `minCgpa`: `numeric(4,2)`; NULL
- `minSgpa`: `numeric(4,2)`; NULL
- `maxBacklogsAllowed`: `integer`; NOT NULL; DEFAULT `0`
- `maxConditionalBacklogs`: `integer`; NULL; DEFAULT `2`
- `minCreditsPercentage`: `numeric(5,2)`; NULL
- `minAttendancePercentage`: `numeric(5,2)`; NULL
- `isDefault`: `boolean`; NOT NULL; DEFAULT `false`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `PromotionStudentRecord`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `promotionBatchId`: `uuid`; NOT NULL
- `studentId`: `uuid`; NOT NULL
- `enrollmentId`: `uuid`; NOT NULL
- `currentSemester`: `integer`; NOT NULL; DEFAULT `1`
- `currentCgpa`: `numeric(4,2)`; NULL
- `currentSgpa`: `numeric(4,2)`; NULL
- `backlogCount`: `integer`; NOT NULL; DEFAULT `0`
- `earnedCredits`: `integer`; NULL
- `totalCredits`: `integer`; NULL
- `attendancePercentage`: `numeric(5,2)`; NULL
- `systemRecommendation`: `public."PromotionDecision"`; NOT NULL; DEFAULT `'ELIGIBLE'::public."PromotionDecision"`
- `finalDecision`: `public."PromotionDecision"`; NOT NULL; DEFAULT `'ELIGIBLE'::public."PromotionDecision"`
- `status`: `public."PromotionRecordStatus"`; NOT NULL; DEFAULT `'PENDING'::public."PromotionRecordStatus"`
- `isOverridden`: `boolean`; NOT NULL; DEFAULT `false`
- `overriddenByUserId`: `uuid`; NULL
- `overrideReason`: `text`; NULL
- `targetClassId`: `uuid`; NULL
- `targetSectionId`: `uuid`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `cgpa`: `numeric(4,2)`; NULL
- `sgpa`: `numeric(4,2)`; NULL
- `creditsEarned`: `numeric(5,2)`; NULL
- `creditsRequired`: `numeric(5,2)`; NULL
- `backlogsCount`: `integer`; NOT NULL; DEFAULT `0`
- `isEligible`: `boolean`; NOT NULL; DEFAULT `true`
- `isExecuted`: `boolean`; NOT NULL; DEFAULT `false`
- `executedAt`: `timestamp(3) without time zone`; NULL

### `ResultAuditLog`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `resultBatchId`: `uuid`; NULL
- `semesterResultId`: `uuid`; NULL
- `action`: `text`; NOT NULL
- `previousStatus`: `text`; NULL
- `newStatus`: `text`; NULL
- `previousSgpa`: `numeric(4,2)`; NULL
- `newSgpa`: `numeric(4,2)`; NULL
- `reason`: `text`; NOT NULL
- `changedByUserId`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `ResultBatch`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `courseId`: `text`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `examinationId`: `uuid`; NULL
- `batchName`: `text`; NOT NULL
- `batchNumber`: `text`; NOT NULL
- `resultType`: `public."ResultType"`; NOT NULL; DEFAULT `'REGULAR'::public."ResultType"`
- `status`: `public."ResultBatchStatus"`; NOT NULL; DEFAULT `'DRAFT'::public."ResultBatchStatus"`
- `totalStudents`: `integer`; NOT NULL; DEFAULT `0`
- `passedStudents`: `integer`; NOT NULL; DEFAULT `0`
- `failedStudents`: `integer`; NOT NULL; DEFAULT `0`
- `passPercentage`: `numeric(5,2)`; NULL
- `processedAt`: `timestamp(3) without time zone`; NULL
- `publishedAt`: `timestamp(3) without time zone`; NULL
- `approvedByUserId`: `text`; NULL
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Role`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `description`: `text`; NULL
- `isSystem`: `boolean`; NOT NULL; DEFAULT `false`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `RolePermission`
- `roleId`: `uuid`; NOT NULL
- `permissionId`: `uuid`; NOT NULL
- `assignedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Section`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `batchName`: `text`; NULL
- `maxCapacity`: `integer`; NOT NULL; DEFAULT `60`
- `roomNumber`: `text`; NULL
- `classTeacherStaffId`: `uuid`; NULL
- `status`: `public."SectionStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."SectionStatus"`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `Staff`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `userId`: `text`; NULL
- `staffEmployeeId`: `text`; NOT NULL
- `firstName`: `text`; NOT NULL
- `lastName`: `text`; NOT NULL
- `fullName`: `text`; NOT NULL
- `email`: `text`; NOT NULL
- `phone`: `text`; NOT NULL; DEFAULT `''::text`
- `departmentId`: `text`; NULL
- `designation`: `text`; NOT NULL; DEFAULT `'Faculty'::text`
- `employmentType`: `public."StaffEmploymentType"`; NOT NULL; DEFAULT `'FULL_TIME'::public."StaffEmploymentType"`
- `qualification`: `text`; NULL
- `joiningDate`: `timestamp(3) without time zone`; NULL
- `gender`: `public."Gender"`; NULL
- `status`: `public."StaffStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."StaffStatus"`
- `dateOfBirth`: `timestamp(3) without time zone`; NULL
- `bloodGroup`: `text`; NULL
- `nationality`: `text`; NULL
- `maritalStatus`: `text`; NULL
- `personalEmail`: `text`; NULL
- `experienceYears`: `double precision`; NULL
- `previousInstitution`: `text`; NULL
- `reportingManager`: `text`; NULL
- `staffCategory`: `text`; NULL
- `presentAddress`: `text`; NULL
- `permanentAddress`: `text`; NULL
- `emergencyContactName`: `text`; NULL
- `emergencyContactRelationship`: `text`; NULL
- `emergencyContactPhone`: `text`; NULL
- `emergencyContactEmail`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StorageUploadReservation`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `fileSizeBytes`: `bigint`; NOT NULL
- `objectPath`: `text`; NOT NULL
- `status`: `public."StorageReservationStatus"`; NOT NULL; DEFAULT `'RESERVED'::public."StorageReservationStatus"`
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `heartbeatAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `StudentAssessmentMark`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `marksSheetId`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `attendance`: `public."MarkAttendanceStatus"`; NOT NULL; DEFAULT `'PRESENT'::public."MarkAttendanceStatus"`
- `marksObtained`: `numeric(5,2)`; NULL
- `maxMarks`: `numeric(5,2)`; NOT NULL
- `percentage`: `numeric(5,2)`; NULL
- `isPassed`: `boolean`; NULL
- `graceMarks`: `numeric(5,2)`; NULL; DEFAULT `0.00`
- `isModerated`: `boolean`; NOT NULL; DEFAULT `false`
- `moderatedMarks`: `numeric(5,2)`; NULL
- `moderationReason`: `text`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StudentAttendance`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `classId`: `uuid`; NOT NULL
- `sectionId`: `uuid`; NOT NULL
- `subjectId`: `text`; NULL
- `timetableSlotId`: `text`; NULL
- `periodConfigId`: `uuid`; NULL
- `markedByStaffId`: `uuid`; NOT NULL
- `date`: `date`; NOT NULL
- `status`: `public."AttendanceStatus"`; NOT NULL; DEFAULT `'PRESENT'::public."AttendanceStatus"`
- `session`: `text`; NULL
- `remarks`: `text`; NULL
- `isCorrected`: `boolean`; NOT NULL; DEFAULT `false`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StudentComponentScore`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `assessmentMarkId`: `uuid`; NOT NULL
- `componentId`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `marksObtained`: `numeric(5,2)`; NULL
- `maxMarks`: `numeric(5,2)`; NOT NULL
- `isAbsent`: `boolean`; NOT NULL; DEFAULT `false`
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StudentEnrollmentHistory`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `divisionId`: `uuid`; NULL
- `studentId`: `uuid`; NOT NULL
- `academicYearId`: `uuid`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `sectionId`: `uuid`; NULL
- `gradeLevel`: `text`; NULL
- `semester`: `integer`; NULL
- `enrolledAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `promotionDecision`: `text`; NULL
- `sgpa`: `numeric(4,2)`; NULL
- `cgpa`: `numeric(4,2)`; NULL
- `carriedBacklogsCount`: `integer`; NULL; DEFAULT `0`
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StudentGuardian`
- `studentId`: `text`; NOT NULL
- `guardianId`: `uuid`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `relationship`: `public."GuardianRelationship"`; NOT NULL; DEFAULT `'OTHER'::public."GuardianRelationship"`
- `isEmergencyContact`: `boolean`; NOT NULL; DEFAULT `false`
- `canPickup`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StudentSemesterResult`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `resultBatchId`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `academicTermId`: `uuid`; NULL
- `courseId`: `text`; NOT NULL
- `classId`: `uuid`; NOT NULL
- `sectionId`: `uuid`; NULL
- `semester`: `integer`; NOT NULL
- `totalCreditsOffered`: `numeric(5,2)`; NOT NULL
- `totalCreditsEarned`: `numeric(5,2)`; NOT NULL
- `totalQualityPoints`: `numeric(7,2)`; NOT NULL
- `sgpa`: `numeric(4,2)`; NOT NULL
- `cgpa`: `numeric(4,2)`; NULL
- `status`: `public."SemesterResultStatus"`; NOT NULL; DEFAULT `'PASS'::public."SemesterResultStatus"`
- `classification`: `text`; NULL
- `backlogsCount`: `integer`; NOT NULL; DEFAULT `0`
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `StudentSubjectResult`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `semesterResultId`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `internalMarks`: `numeric(5,2)`; NULL
- `externalMarks`: `numeric(5,2)`; NULL
- `totalMarks`: `numeric(5,2)`; NOT NULL
- `maxMarks`: `numeric(5,2)`; NOT NULL
- `percentage`: `numeric(5,2)`; NOT NULL
- `grade`: `text`; NOT NULL
- `gradePoint`: `numeric(4,2)`; NOT NULL
- `credits`: `integer`; NOT NULL
- `qualityPoints`: `numeric(6,2)`; NOT NULL
- `isPassed`: `boolean`; NOT NULL; DEFAULT `true`
- `attemptsCount`: `integer`; NOT NULL; DEFAULT `1`
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `SubscriptionCheckoutRequest`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `requestedByUserId`: `text`; NOT NULL
- `idempotencyKeyHash`: `character varying(64)`; NOT NULL
- `requestHash`: `character varying(64)`; NOT NULL
- `intentHash`: `character varying(64)`; NOT NULL
- `status`: `character varying(32)`; NOT NULL; DEFAULT `'READY'::character varying`
- `invoiceId`: `uuid`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `SubscriptionEvent`
- `id`: `uuid`; NOT NULL
- `subscriptionId`: `uuid`; NOT NULL
- `actorId`: `uuid`; NULL
- `action`: `text`; NOT NULL
- `details`: `jsonb`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `SubscriptionPlan`
- `id`: `uuid`; NOT NULL
- `code`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `description`: `text`; NULL
- `billingCycle`: `public."BillingCycle"`; NOT NULL; DEFAULT `'MONTHLY'::public."BillingCycle"`
- `customCycleDays`: `integer`; NULL
- `price`: `numeric(12,2)`; NOT NULL
- `currency`: `text`; NOT NULL; DEFAULT `'INR'::text`
- `maxUsers`: `integer`; NULL
- `storageLimitMb`: `bigint`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `archivedAt`: `timestamp(3) without time zone`; NULL
- `createdById`: `uuid`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `studentLimit`: `integer`; NULL
- `institutionTypes`: `text[]`; NOT NULL; DEFAULT `ARRAY[]::text[]`

### `SupportAccessSession`
- `id`: `uuid`; NOT NULL
- `ticketId`: `uuid`; NULL
- `institutionId`: `uuid`; NOT NULL
- `requestedById`: `uuid`; NOT NULL
- `approvedById`: `uuid`; NULL
- `reason`: `text`; NOT NULL
- `allowedActions`: `jsonb`; NOT NULL
- `status`: `public."SupportAccessStatus"`; NOT NULL; DEFAULT `'REQUESTED'::public."SupportAccessStatus"`
- `startsAt`: `timestamp(3) without time zone`; NULL
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `endedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `requestedDurationMinutes`: `integer`; NOT NULL; DEFAULT `60`

### `SupportTicket`
- `id`: `uuid`; NOT NULL
- `ticketNumber`: `text`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `openedById`: `uuid`; NULL
- `assignedToId`: `uuid`; NULL
- `subject`: `text`; NOT NULL
- `description`: `text`; NOT NULL
- `status`: `public."SupportTicketStatus"`; NOT NULL; DEFAULT `'OPEN'::public."SupportTicketStatus"`
- `priority`: `public."SupportTicketPriority"`; NOT NULL; DEFAULT `'NORMAL'::public."SupportTicketPriority"`
- `resolvedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `SupportTicketNote`
- `id`: `uuid`; NOT NULL
- `ticketId`: `uuid`; NOT NULL
- `authorId`: `uuid`; NULL
- `body`: `text`; NOT NULL
- `isInternal`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `User`
- `id`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `email`: `text`; NOT NULL
- `phone`: `text`; NULL
- `status`: `public."UserStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."UserStatus"`
- `platformRole`: `public."PlatformRole"`; NOT NULL; DEFAULT `'NONE'::public."PlatformRole"`
- `emailVerifiedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `_prisma_migrations`
- `id`: `character varying(36)`; NOT NULL
- `checksum`: `character varying(64)`; NOT NULL
- `finished_at`: `timestamp with time zone`; NULL
- `migration_name`: `character varying(255)`; NOT NULL
- `logs`: `text`; NULL
- `rolled_back_at`: `timestamp with time zone`; NULL
- `started_at`: `timestamp with time zone`; NOT NULL; DEFAULT `now()`
- `applied_steps_count`: `integer`; NOT NULL; DEFAULT `0`

### `academic_holidays`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `title`: `text`; NOT NULL
- `date`: `date`; NOT NULL
- `endDate`: `date`; NULL
- `holidayType`: `text`; NOT NULL; DEFAULT `'PUBLIC_HOLIDAY'::text`
- `description`: `text`; NULL
- `isRecurringAnnual`: `boolean`; NOT NULL; DEFAULT `false`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `academic_terms`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `name`: `character varying(255)`; NOT NULL
- `code`: `character varying(50)`; NULL
- `startDate`: `timestamp(3) without time zone`; NOT NULL
- `endDate`: `timestamp(3) without time zone`; NOT NULL
- `isCurrent`: `boolean`; NOT NULL; DEFAULT `false`
- `status`: `character varying(50)`; NOT NULL; DEFAULT `'ACTIVE'::character varying`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `academic_years`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `startDate`: `timestamp(3) without time zone`; NOT NULL
- `endDate`: `timestamp(3) without time zone`; NOT NULL
- `isCurrent`: `boolean`; NOT NULL; DEFAULT `false`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `code`: `text`; NULL
- `status`: `text`; NULL; DEFAULT `'ACTIVE'::text`
- `updatedAt`: `timestamp with time zone`; NULL; DEFAULT `now()`

### `admission_applications`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `courseId`: `text`; NOT NULL
- `applicationNumber`: `text`; NOT NULL
- `firstName`: `text`; NOT NULL
- `lastName`: `text`; NOT NULL
- `fullName`: `text`; NOT NULL
- `email`: `text`; NOT NULL
- `phone`: `text`; NOT NULL
- `dob`: `timestamp(3) without time zone`; NOT NULL
- `gender`: `text`; NOT NULL; DEFAULT `'MALE'::text`
- `addressLine`: `text`; NULL
- `city`: `text`; NULL
- `state`: `text`; NULL
- `postalCode`: `text`; NULL
- `guardianName`: `text`; NULL
- `guardianRelationship`: `text`; NULL
- `guardianPhone`: `text`; NULL
- `guardianEmail`: `text`; NULL
- `guardianOccupation`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'SUBMITTED'::text`
- `documentStatus`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `documentsJson`: `text`; NULL
- `convertedStudentId`: `text`; NULL
- `remarks`: `text`; NULL
- `reviewedByUserId`: `text`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `assessmentDate`: `timestamp(3) without time zone`; NULL
- `assessmentScore`: `numeric(5,2)`; NULL
- `assessmentStatus`: `text`; NULL
- `assessmentRemarks`: `text`; NULL
- `interviewerName`: `text`; NULL
- `preferredSectionId`: `uuid`; NULL

### `admission_enquiries`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NULL
- `divisionId`: `uuid`; NULL
- `enquiryNumber`: `text`; NOT NULL
- `studentName`: `text`; NOT NULL
- `parentName`: `text`; NOT NULL
- `phone`: `text`; NOT NULL
- `email`: `text`; NULL
- `classAppliedFor`: `text`; NOT NULL
- `courseId`: `text`; NULL
- `source`: `text`; NOT NULL; DEFAULT `'WALK_IN'::text`
- `followUpDate`: `timestamp(3) without time zone`; NULL
- `assignedStaffUserId`: `text`; NULL
- `assignedStaffName`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'NEW'::text`
- `notes`: `text`; NULL
- `convertedApplicationId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `approval_requests`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `userId`: `text`; NOT NULL
- `requestType`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `requestedDataJson`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `adminRemarks`: `text`; NULL
- `reviewedByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `reviewedAt`: `timestamp(3) without time zone`; NULL

### `assessment_records`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `enrollmentId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `assessmentName`: `text`; NOT NULL
- `maxMarks`: `double precision`; NOT NULL
- `marksObtained`: `double precision`; NOT NULL
- `weightage`: `double precision`; NULL
- `remarks`: `text`; NULL
- `conductedDate`: `timestamp(3) without time zone`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `asset_maintenance_logs`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `assetId`: `uuid`; NOT NULL
- `maintenanceDate`: `date`; NOT NULL
- `maintenanceType`: `text`; NOT NULL; DEFAULT `'REPAIR'::text`
- `vendorName`: `text`; NULL
- `cost`: `numeric(12,2)`; NOT NULL; DEFAULT `0.00`
- `summary`: `text`; NOT NULL
- `nextDueDate`: `date`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'SCHEDULED'::text`
- `recordedByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `assignment_submissions`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `assignmentId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `fileUrl`: `text`; NULL
- `textContent`: `text`; NULL
- `submittedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `score`: `double precision`; NULL
- `feedback`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'SUBMITTED'::text`

### `assignments`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `description`: `text`; NOT NULL
- `dueDate`: `timestamp(3) without time zone`; NOT NULL
- `totalPoints`: `double precision`; NOT NULL; DEFAULT `100`
- `attachmentUrl`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `allowResubmission`: `boolean`; NOT NULL; DEFAULT `false`

### `attendance_records`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `enrollmentId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `date`: `timestamp(3) without time zone`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PRESENT'::text`
- `remarks`: `text`; NULL
- `recordedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `audit_logs`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NULL
- `actorUserId`: `text`; NULL
- `action`: `text`; NOT NULL
- `entityType`: `text`; NOT NULL
- `entityId`: `text`; NOT NULL
- `oldValuesJson`: `text`; NULL
- `newValuesJson`: `text`; NULL
- `ipAddress`: `text`; NULL
- `userAgent`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `userId`: `text`; NULL
- `institutionSnapshot`: `jsonb`; NULL

### `biometric_devices`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `deviceId`: `character varying(64)`; NOT NULL
- `apiKeyHash`: `character varying(64)`; NOT NULL
- `deviceName`: `character varying(128)`; NULL
- `gateName`: `character varying(128)`; NOT NULL; DEFAULT `'Main Gate'::character varying`
- `directionMode`: `character varying(16)`; NOT NULL; DEFAULT `'AUTO'::character varying`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `lastHeartbeat`: `timestamp(3) without time zone`; NULL
- `firmwareVersion`: `character varying(64)`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `biometric_event_receipts`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `eventId`: `character varying(64)`; NOT NULL
- `deviceId`: `character varying(64)`; NOT NULL
- `authMethod`: `character varying(32)`; NOT NULL
- `identifier`: `character varying(128)`; NOT NULL
- `status`: `character varying(32)`; NOT NULL
- `campusLogId`: `text`; NULL
- `receivedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `biometric_unknown_scans`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `deviceId`: `character varying(64)`; NOT NULL
- `eventId`: `character varying(64)`; NOT NULL
- `authMethod`: `character varying(32)`; NOT NULL
- `identifier`: `character varying(128)`; NOT NULL
- `gateName`: `character varying(128)`; NOT NULL; DEFAULT `'Main Gate'::character varying`
- `scannedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `reviewed`: `boolean`; NOT NULL; DEFAULT `false`
- `reviewedBy`: `text`; NULL
- `resolvedStudentId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `campus_in_out_logs`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `logType`: `text`; NOT NULL
- `timestamp`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `gateName`: `text`; NOT NULL
- `verifiedBy`: `text`; NULL

### `cashier_daily_settlements`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `businessDate`: `text`; NOT NULL
- `settlementScope`: `text`; NOT NULL; DEFAULT `'INSTITUTION'::text`
- `scopeKey`: `text`; NOT NULL; DEFAULT `'INSTITUTION'::text`
- `cashierUserId`: `text`; NULL
- `cashierName`: `text`; NOT NULL
- `submittedByUserId`: `text`; NULL
- `cashCollectedPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `upiCollectedPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `neftCollectedPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `cardCollectedPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `otherCollectedPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `refundsTotalPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `cashRefundsPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `expectedDrawerCashPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `netCollectedPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `physicalCashPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `discrepancyPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `transactionCount`: `integer`; NOT NULL; DEFAULT `0`
- `pendingCount`: `integer`; NOT NULL; DEFAULT `0`
- `pendingAmountPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `failedCount`: `integer`; NOT NULL; DEFAULT `0`
- `unverifiedCount`: `integer`; NOT NULL; DEFAULT `0`
- `unverifiedAmountPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `reconciledCashierCount`: `integer`; NULL
- `notes`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'CLOSED'::text`
- `submittedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `cashier_settlement_adjustments`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `settlementId`: `text`; NOT NULL
- `businessDate`: `text`; NOT NULL
- `adjustmentType`: `text`; NOT NULL
- `deltaAmountPaise`: `bigint`; NOT NULL
- `relatedPaymentId`: `text`; NULL
- `reason`: `text`; NOT NULL
- `recordedByUserId`: `text`; NULL
- `recordedByName`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `courses`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `department`: `text`; NULL; DEFAULT `'General'::text`
- `totalSemesters`: `integer`; NOT NULL; DEFAULT `8`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `departmentId`: `uuid`; NULL
- `updatedAt`: `timestamp with time zone`; NULL; DEFAULT `now()`
- `degreeType`: `text`; NULL; DEFAULT `'UNDERGRADUATE'::text`
- `durationYears`: `integer`; NULL; DEFAULT `4`
- `totalCredits`: `integer`; NULL; DEFAULT `160`
- `description`: `text`; NULL
- `status`: `text`; NULL; DEFAULT `'ACTIVE'::text`
- `divisionId`: `uuid`; NULL

### `division_memberships`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `userId`: `uuid`; NOT NULL
- `divisionId`: `uuid`; NOT NULL
- `roleId`: `uuid`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `elective_courses`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `courseId`: `text`; NOT NULL
- `semester`: `integer`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `capacity`: `integer`; NOT NULL; DEFAULT `60`
- `enrolledCount`: `integer`; NOT NULL; DEFAULT `0`
- `description`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `elective_selections`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `electiveCourseId`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `requestedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `email_outbox_jobs`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `studentImportRecordId`: `uuid`; NULL
- `studentId`: `uuid`; NULL
- `userId`: `uuid`; NULL
- `recipientEmail`: `text`; NOT NULL
- `recipientName`: `text`; NULL
- `purpose`: `text`; NOT NULL
- `subject`: `text`; NOT NULL
- `payloadJson`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `attempts`: `integer`; NOT NULL; DEFAULT `0`
- `maxAttempts`: `integer`; NOT NULL; DEFAULT `5`
- `providerUsed`: `text`; NULL
- `providerMessageId`: `text`; NULL
- `lastError`: `text`; NULL
- `lastAttemptAt`: `timestamp(3) without time zone`; NULL
- `sentAt`: `timestamp(3) without time zone`; NULL
- `nextRetryAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `enrollments`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `courseId`: `text`; NULL
- `semester`: `integer`; NULL
- `section`: `text`; NULL; DEFAULT `'A'::text`
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `gradePointAverage`: `double precision`; NULL
- `promotionRemarks`: `text`; NULL
- `enrolledDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `completedDate`: `timestamp(3) without time zone`; NULL
- `divisionId`: `uuid`; NULL
- `classId`: `uuid`; NULL
- `isPrimary`: `boolean`; NOT NULL; DEFAULT `true`

### `events`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `description`: `text`; NOT NULL
- `category`: `text`; NOT NULL
- `eventDate`: `timestamp(3) without time zone`; NOT NULL
- `venue`: `text`; NOT NULL
- `organizer`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `hostTeacherId`: `text`; NULL

### `exam_admit_cards`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `examScheduleId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `hallTicketNo`: `text`; NOT NULL
- `isEligible`: `boolean`; NOT NULL; DEFAULT `true`
- `qrCodeData`: `text`; NOT NULL
- `generatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `exam_results`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `examScheduleId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `internalMarks`: `double precision`; NOT NULL
- `externalMarks`: `double precision`; NOT NULL
- `totalMarks`: `double precision`; NOT NULL
- `maxMarks`: `double precision`; NOT NULL; DEFAULT `100`
- `grade`: `text`; NOT NULL
- `gradePoint`: `double precision`; NOT NULL
- `credits`: `integer`; NOT NULL
- `isPassed`: `boolean`; NOT NULL; DEFAULT `true`
- `isSupplementary`: `boolean`; NOT NULL; DEFAULT `false`
- `attemptNumber`: `integer`; NOT NULL; DEFAULT `1`
- `publishedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `exam_schedules`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `semester`: `integer`; NOT NULL
- `title`: `text`; NOT NULL
- `examType`: `text`; NOT NULL; DEFAULT `'FINAL'::text`
- `startDate`: `timestamp(3) without time zone`; NOT NULL
- `endDate`: `timestamp(3) without time zone`; NOT NULL
- `isPublished`: `boolean`; NOT NULL; DEFAULT `false`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `exam_slots`
- `id`: `text`; NOT NULL
- `examScheduleId`: `text`; NOT NULL
- `subjectCode`: `text`; NOT NULL
- `subjectName`: `text`; NOT NULL
- `examDate`: `timestamp(3) without time zone`; NOT NULL
- `startTime`: `text`; NOT NULL
- `endTime`: `text`; NOT NULL
- `roomNumber`: `text`; NOT NULL

### `expense_categories`
- `id`: `uuid`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `description`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `expense_vendors`
- `id`: `uuid`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `contactPerson`: `text`; NULL
- `phone`: `text`; NULL
- `email`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `expenses`
- `id`: `uuid`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `categoryId`: `uuid`; NULL
- `vendorId`: `uuid`; NULL
- `title`: `text`; NOT NULL
- `description`: `text`; NULL
- `amount`: `numeric(12,2)`; NOT NULL
- `currency`: `text`; NOT NULL; DEFAULT `'INR'::text`
- `expenseDate`: `timestamp(3) without time zone`; NOT NULL
- `paymentMode`: `public."ExpensePaymentMode"`; NOT NULL; DEFAULT `'UNKNOWN'::public."ExpensePaymentMode"`
- `status`: `public."ExpenseStatus"`; NOT NULL; DEFAULT `'PENDING'::public."ExpenseStatus"`
- `paymentStatus`: `public."ExpensePaymentStatus"`; NOT NULL; DEFAULT `'UNPAID'::public."ExpensePaymentStatus"`
- `referenceNumber`: `text`; NULL
- `attachmentUrl`: `text`; NULL
- `notes`: `text`; NULL
- `isArchived`: `boolean`; NOT NULL; DEFAULT `false`
- `createdBy`: `uuid`; NULL
- `approvedBy`: `uuid`; NULL
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `paidBy`: `uuid`; NULL
- `paidAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `fee_heads`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `description`: `text`; NULL
- `defaultAmountPaise`: `bigint`; NOT NULL; DEFAULT `0`
- `sortOrder`: `integer`; NOT NULL; DEFAULT `0`
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `fee_invoice_items`
- `id`: `text`; NOT NULL
- `invoiceId`: `text`; NOT NULL
- `description`: `text`; NOT NULL
- `amount`: `double precision`; NOT NULL

### `fee_invoices`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `enrollmentId`: `text`; NULL
- `invoiceNumber`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `totalAmount`: `double precision`; NOT NULL
- `paidAmount`: `double precision`; NOT NULL; DEFAULT `0`
- `outstandingAmount`: `double precision`; NOT NULL
- `dueDate`: `timestamp(3) without time zone`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'UNPAID'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `divisionId`: `uuid`; NULL
- `instalmentNumber`: `integer`; NULL
- `instalmentLabel`: `text`; NULL
- `lateFeeApplied`: `double precision`; NOT NULL; DEFAULT `0`
- `lateFeeCalculatedAt`: `timestamp(3) without time zone`; NULL
- `academicYearId`: `text`; NULL

### `fee_payments`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `invoiceId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `amount`: `double precision`; NOT NULL
- `paymentMethod`: `text`; NOT NULL
- `transactionRef`: `text`; NOT NULL
- `gatewayOrderId`: `text`; NULL
- `gatewaySignature`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `verifiedAt`: `timestamp(3) without time zone`; NULL
- `backendVerified`: `boolean`; NOT NULL; DEFAULT `false`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `paymentDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `referenceDate`: `timestamp(3) without time zone`; NULL
- `referenceBank`: `text`; NULL
- `paymentSource`: `text`; NOT NULL; DEFAULT `'ADMIN_DESK'::text`
- `collectedByUserId`: `text`; NULL
- `collectedByName`: `text`; NULL
- `remarks`: `text`; NULL
- `signatureAssetId`: `text`; NULL
- `particularsJson`: `jsonb`; NULL
- `voidedAt`: `timestamp(3) without time zone`; NULL
- `voidedByUserId`: `text`; NULL
- `voidReason`: `text`; NULL

### `fee_receipt_configs`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `receiptPrefix`: `text`; NOT NULL; DEFAULT `'REC'::text`
- `includeAcademicYearInNumber`: `boolean`; NOT NULL; DEFAULT `true`
- `sequencePadding`: `integer`; NOT NULL; DEFAULT `6`
- `resetPerAcademicPeriod`: `boolean`; NOT NULL; DEFAULT `false`
- `defaultCopyMode`: `text`; NOT NULL; DEFAULT `'DUAL'::text`
- `receiptHeading`: `text`; NOT NULL; DEFAULT `'Academic Fee'::text`
- `headerSubtitle`: `text`; NULL
- `copyLabelPrimary`: `text`; NOT NULL; DEFAULT `'COLLEGE COPY'::text`
- `copyLabelSecondary`: `text`; NOT NULL; DEFAULT `'STUDENT COPY'::text`
- `singleCopyTopLabel`: `text`; NOT NULL; DEFAULT `'STUDENT DUPLICATE COPY'::text`
- `jurisdictionText`: `text`; NULL
- `legalExemptionNote`: `text`; NULL
- `computerGeneratedNote`: `text`; NULL
- `signatoryLabel`: `text`; NULL
- `showGeneratedBy`: `boolean`; NOT NULL; DEFAULT `true`
- `showWatermark`: `boolean`; NOT NULL; DEFAULT `true`
- `defaultSignatureAssetId`: `text`; NULL
- `authorizedSignatureUpdatedAt`: `timestamp(3) without time zone`; NULL
- `authorizedSignatureUpdatedById`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `fee_receipt_sequences`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `periodKey`: `text`; NOT NULL
- `nextSequence`: `integer`; NOT NULL; DEFAULT `1`
- `lastAllocatedNumber`: `text`; NULL
- `lastAllocatedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `fee_receipts`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `feePaymentId`: `text`; NOT NULL
- `receiptNumber`: `text`; NOT NULL
- `issuedDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `amountPaid`: `double precision`; NOT NULL
- `paymentMode`: `text`; NOT NULL
- `pdfUrl`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'ISSUED'::text`
- `cancelledAt`: `timestamp(3) without time zone`; NULL
- `cancelledByUserId`: `text`; NULL
- `cancellationReason`: `text`; NULL
- `reprintCount`: `integer`; NOT NULL; DEFAULT `0`
- `lastReprintedAt`: `timestamp(3) without time zone`; NULL
- `lastReprintedByUserId`: `text`; NULL
- `copyMode`: `text`; NULL
- `generatedByName`: `text`; NULL
- `amountInWords`: `text`; NULL
- `signatureAssetId`: `text`; NULL

### `fee_signature_assets`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `uploadedByUserId`: `text`; NULL
- `label`: `text`; NULL
- `mimeType`: `text`; NOT NULL; DEFAULT `'image/png'::text`
- `byteLength`: `integer`; NOT NULL
- `sha256`: `text`; NOT NULL
- `storageProvider`: `text`; NOT NULL; DEFAULT `'DB_DEDUPLICATED'::text`
- `storageKey`: `text`; NULL
- `imageBase64`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `feedback`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `category`: `text`; NOT NULL
- `subject`: `text`; NOT NULL
- `message`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `response`: `text`; NULL
- `submittedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `respondedAt`: `timestamp(3) without time zone`; NULL

### `fixed_assets`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `categoryId`: `uuid`; NULL
- `supplierId`: `uuid`; NULL
- `assetTag`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `serialNumber`: `text`; NULL
- `modelNumber`: `text`; NULL
- `location`: `text`; NULL
- `assignedToName`: `text`; NULL
- `assignedDepartment`: `text`; NULL
- `purchaseDate`: `date`; NULL
- `purchaseCost`: `numeric(12,2)`; NULL
- `warrantyExpiry`: `date`; NULL
- `condition`: `text`; NOT NULL; DEFAULT `'GOOD'::text`
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `goods_receipt_notes`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `grnNumber`: `text`; NOT NULL
- `purchaseOrderId`: `uuid`; NOT NULL
- `receivedDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `receivedByUserId`: `text`; NULL
- `receivedByName`: `text`; NOT NULL
- `invoiceNumber`: `text`; NULL
- `itemsReceivedJson`: `text`; NOT NULL
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `guardian_accounts`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `userId`: `text`; NOT NULL
- `fullName`: `text`; NOT NULL
- `phone`: `text`; NOT NULL
- `relationship`: `text`; NOT NULL
- `occupation`: `text`; NULL
- `address`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `guardian_links`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `guardianAccountId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `relationship`: `text`; NOT NULL
- `isVerified`: `boolean`; NOT NULL; DEFAULT `true`
- `isPrimary`: `boolean`; NOT NULL; DEFAULT `false`
- `canAccessPortal`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `hostel_allocations`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `hostelName`: `text`; NOT NULL
- `roomNumber`: `text`; NOT NULL
- `bedNumber`: `text`; NOT NULL
- `wardenName`: `text`; NOT NULL
- `wardenContact`: `text`; NOT NULL
- `allocatedDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `bedId`: `text`; NULL
- `roomId`: `text`; NULL
- `vacatedDate`: `timestamp(3) without time zone`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`

### `hostel_attendance`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `date`: `date`; NOT NULL
- `status`: `text`; NOT NULL
- `markedById`: `text`; NOT NULL
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `hostel_beds`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `roomId`: `text`; NOT NULL
- `bedNumber`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'VACANT'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `hostel_blocks`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `type`: `text`; NOT NULL
- `wardenUserId`: `text`; NULL
- `address`: `text`; NULL
- `phone`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `hostel_leave_requests`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `approvalRequestId`: `text`; NOT NULL
- `leaveType`: `text`; NOT NULL
- `departureDate`: `timestamp(3) without time zone`; NOT NULL
- `returnDate`: `timestamp(3) without time zone`; NOT NULL
- `destination`: `text`; NULL
- `purpose`: `text`; NOT NULL
- `emergencyContact`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `approvedById`: `text`; NULL
- `approvedAt`: `timestamp(3) without time zone`; NULL
- `actualDeparture`: `timestamp(3) without time zone`; NULL
- `actualReturn`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `hostel_maintenance_tickets`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `blockId`: `text`; NULL
- `roomId`: `text`; NULL
- `bedId`: `text`; NULL
- `reportedById`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `description`: `text`; NOT NULL
- `category`: `text`; NOT NULL
- `priority`: `text`; NOT NULL; DEFAULT `'MEDIUM'::text`
- `status`: `text`; NOT NULL; DEFAULT `'OPEN'::text`
- `assignedToId`: `text`; NULL
- `estimatedCost`: `double precision`; NULL
- `actualCost`: `double precision`; NULL
- `resolvedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `hostel_rooms`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `blockId`: `text`; NOT NULL
- `roomNumber`: `text`; NOT NULL
- `capacity`: `integer`; NOT NULL
- `floor`: `integer`; NULL
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `institution_divisions`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `slug`: `text`; NOT NULL
- `type`: `public."DivisionType"`; NOT NULL; DEFAULT `'COLLEGE'::public."DivisionType"`
- `status`: `public."DivisionStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."DivisionStatus"`
- `isDefault`: `boolean`; NOT NULL; DEFAULT `false`
- `description`: `text`; NULL
- `logoUrl`: `text`; NULL
- `academicSettings`: `jsonb`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `institutions`
- `id`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `logoUrl`: `text`; NULL
- `address`: `text`; NULL
- `phone`: `text`; NULL
- `email`: `text`; NULL
- `website`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `slug`: `text`; NULL
- `type`: `text`; NULL; DEFAULT `'COLLEGE'::text`
- `status`: `text`; NULL; DEFAULT `'ACTIVE'::text`
- `city`: `text`; NULL
- `state`: `text`; NULL
- `country`: `text`; NULL; DEFAULT `'India'::text`
- `category`: `text`; NULL

### `inventory_categories`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `description`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `inventory_items`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `categoryId`: `uuid`; NULL
- `preferredSupplierId`: `uuid`; NULL
- `sku`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `unit`: `text`; NOT NULL; DEFAULT `'PCS'::text`
- `currentStock`: `numeric(12,2)`; NOT NULL; DEFAULT `0.00`
- `minStockLevel`: `numeric(12,2)`; NOT NULL; DEFAULT `5.00`
- `reorderQuantity`: `numeric(12,2)`; NOT NULL; DEFAULT `10.00`
- `unitCost`: `numeric(12,2)`; NOT NULL; DEFAULT `0.00`
- `location`: `text`; NULL
- `description`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `inventory_stock_movements`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `itemId`: `uuid`; NOT NULL
- `movementType`: `text`; NOT NULL
- `quantity`: `numeric(12,2)`; NOT NULL
- `balanceAfter`: `numeric(12,2)`; NOT NULL
- `unitCost`: `numeric(12,2)`; NULL
- `fromLocation`: `text`; NULL
- `toLocation`: `text`; NULL
- `issuedToName`: `text`; NULL
- `issuedToDepartment`: `text`; NULL
- `referenceNumber`: `text`; NULL
- `purchaseOrderId`: `uuid`; NULL
- `notes`: `text`; NULL
- `recordedByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `inventory_suppliers`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `code`: `text`; NULL
- `contactPerson`: `text`; NULL
- `phone`: `text`; NULL
- `email`: `text`; NULL
- `gstNumber`: `text`; NULL
- `address`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `library_book_copies`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `bookId`: `uuid`; NOT NULL
- `accessionNumber`: `text`; NOT NULL
- `barcode`: `text`; NULL
- `qrCode`: `text`; NULL
- `condition`: `text`; NOT NULL; DEFAULT `'GOOD'::text`
- `status`: `text`; NOT NULL; DEFAULT `'AVAILABLE'::text`
- `rackLocation`: `text`; NULL
- `acquiredAt`: `date`; NULL
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `library_books`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `title`: `text`; NOT NULL
- `isbn`: `text`; NOT NULL
- `author`: `text`; NOT NULL
- `category`: `text`; NOT NULL; DEFAULT `'General'::text`
- `publisher`: `text`; NULL
- `edition`: `text`; NULL
- `publicationYear`: `integer`; NULL
- `language`: `text`; NULL; DEFAULT `'English'::text`
- `callNumber`: `text`; NULL
- `shelfLocation`: `text`; NULL
- `price`: `numeric(10,2)`; NULL
- `description`: `text`; NULL
- `totalCopies`: `integer`; NOT NULL; DEFAULT `1`
- `availableCopies`: `integer`; NOT NULL; DEFAULT `1`
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `createdByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `library_issues`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `bookId`: `uuid`; NOT NULL
- `copyId`: `uuid`; NULL
- `borrowerUserId`: `text`; NOT NULL
- `borrowerRole`: `text`; NOT NULL
- `borrowerName`: `text`; NOT NULL
- `borrowerIdentifier`: `text`; NULL
- `issueDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `dueDate`: `timestamp(3) without time zone`; NOT NULL
- `returnDate`: `timestamp(3) without time zone`; NULL
- `renewalCount`: `integer`; NOT NULL; DEFAULT `0`
- `lastRenewedAt`: `timestamp(3) without time zone`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'ISSUED'::text`
- `fineAmount`: `numeric(10,2)`; NOT NULL; DEFAULT `0.00`
- `finePaid`: `boolean`; NOT NULL; DEFAULT `false`
- `fineWaived`: `boolean`; NOT NULL; DEFAULT `false`
- `conditionOnReturn`: `text`; NULL
- `lostOrDamagedReason`: `text`; NULL
- `issuedByUserId`: `text`; NULL
- `returnedByUserId`: `text`; NULL
- `remarks`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `library_policies`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `studentMaxBooks`: `integer`; NOT NULL; DEFAULT `3`
- `studentLoanDays`: `integer`; NOT NULL; DEFAULT `14`
- `staffMaxBooks`: `integer`; NOT NULL; DEFAULT `5`
- `staffLoanDays`: `integer`; NOT NULL; DEFAULT `30`
- `maxRenewals`: `integer`; NOT NULL; DEFAULT `2`
- `renewalDays`: `integer`; NOT NULL; DEFAULT `7`
- `dailyOverdueFine`: `numeric(10,2)`; NOT NULL; DEFAULT `5.00`
- `graceDays`: `integer`; NOT NULL; DEFAULT `0`
- `lostBookFineMultiplier`: `numeric(5,2)`; NOT NULL; DEFAULT `1.00`
- `lostBookProcessingFee`: `numeric(10,2)`; NOT NULL; DEFAULT `100.00`
- `reservationExpiryHours`: `integer`; NOT NULL; DEFAULT `48`
- `allowSelfReservation`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `library_reservations`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `bookId`: `uuid`; NOT NULL
- `copyId`: `uuid`; NULL
- `requesterUserId`: `text`; NOT NULL
- `requesterRole`: `text`; NOT NULL
- `requesterName`: `text`; NOT NULL
- `requesterIdentifier`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `queuePosition`: `integer`; NOT NULL; DEFAULT `1`
- `reservedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `expiresAt`: `timestamp(3) without time zone`; NULL
- `fulfilledAt`: `timestamp(3) without time zone`; NULL
- `cancelledAt`: `timestamp(3) without time zone`; NULL
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `lms_course_materials`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `description`: `text`; NULL
- `fileUrl`: `text`; NOT NULL
- `fileType`: `text`; NOT NULL
- `fileSizeBytes`: `integer`; NULL
- `unitNumber`: `integer`; NULL
- `uploadedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `allowDownload`: `boolean`; NOT NULL; DEFAULT `true`

### `log_book_entries`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `activityType`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `description`: `text`; NOT NULL
- `entryDate`: `timestamp(3) without time zone`; NOT NULL
- `hoursSpent`: `double precision`; NOT NULL; DEFAULT `2.0`
- `status`: `text`; NOT NULL; DEFAULT `'DRAFT'::text`
- `supervisorFeedback`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `mentoring_records`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `mentorTeacherId`: `text`; NOT NULL
- `sessionDate`: `timestamp(3) without time zone`; NOT NULL
- `topicsDiscussed`: `text`; NOT NULL
- `studentActionItems`: `text`; NULL
- `followUpDate`: `timestamp(3) without time zone`; NULL
- `isPrivateNote`: `boolean`; NOT NULL; DEFAULT `false`
- `mentorNotes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `notification_delivery_logs`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NULL
- `feePaymentId`: `text`; NULL
- `feeReceiptId`: `text`; NULL
- `channel`: `text`; NOT NULL
- `purpose`: `text`; NOT NULL
- `recipientMasked`: `text`; NULL
- `providerName`: `text`; NULL
- `status`: `text`; NOT NULL
- `errorMessage`: `text`; NULL
- `creditsUsed`: `integer`; NOT NULL; DEFAULT `0`
- `triggeredByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `notification_recipients`
- `id`: `text`; NOT NULL
- `notificationId`: `text`; NOT NULL
- `userId`: `text`; NOT NULL
- `isRead`: `boolean`; NOT NULL; DEFAULT `false`
- `readAt`: `timestamp(3) without time zone`; NULL
- `acknowledgedAt`: `timestamp(3) without time zone`; NULL
- `acknowledgementNote`: `text`; NULL

### `notifications`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `message`: `text`; NOT NULL
- `category`: `text`; NOT NULL; DEFAULT `'ANNOUNCEMENT'::text`
- `audienceRole`: `text`; NOT NULL; DEFAULT `'ALL'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `isEmergency`: `boolean`; NOT NULL; DEFAULT `false`
- `requiresAcknowledgement`: `boolean`; NOT NULL; DEFAULT `false`

### `otp_rate_limits`
- `key`: `text`; NOT NULL
- `count`: `integer`; NOT NULL; DEFAULT `0`
- `expiresAt`: `timestamp(3) without time zone`; NOT NULL
- `cooldownUntil`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL

### `parent_teacher_meetings`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `meetingDate`: `date`; NOT NULL
- `startTime`: `text`; NOT NULL
- `endTime`: `text`; NOT NULL
- `mode`: `text`; NOT NULL; DEFAULT `'IN_PERSON'::text`
- `locationOrLink`: `text`; NULL
- `teacherId`: `text`; NULL
- `studentId`: `text`; NOT NULL
- `guardianId`: `text`; NULL
- `parentUserId`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'SCHEDULED'::text`
- `agenda`: `text`; NULL
- `notes`: `text`; NULL
- `createdByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `purchase_order_items`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `purchaseOrderId`: `uuid`; NOT NULL
- `itemId`: `uuid`; NULL
- `itemName`: `text`; NOT NULL
- `quantityOrdered`: `numeric(12,2)`; NOT NULL
- `quantityReceived`: `numeric(12,2)`; NOT NULL; DEFAULT `0.00`
- `unitCost`: `numeric(12,2)`; NOT NULL
- `lineTotal`: `numeric(12,2)`; NOT NULL

### `purchase_orders`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `poNumber`: `text`; NOT NULL
- `supplierId`: `uuid`; NOT NULL
- `purchaseRequestId`: `uuid`; NULL
- `orderDate`: `date`; NOT NULL; DEFAULT `CURRENT_DATE`
- `expectedDate`: `date`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'ORDERED'::text`
- `totalAmount`: `numeric(12,2)`; NOT NULL; DEFAULT `0.00`
- `notes`: `text`; NULL
- `createdByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `purchase_requests`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `requestNumber`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `department`: `text`; NULL
- `requestedByUserId`: `text`; NULL
- `requestedByName`: `text`; NOT NULL
- `neededByDate`: `date`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `itemsJson`: `text`; NOT NULL
- `estimatedTotal`: `numeric(12,2)`; NOT NULL; DEFAULT `0.00`
- `notes`: `text`; NULL
- `reviewedByUserId`: `text`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `quiz_attempts`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `quizId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `score`: `double precision`; NOT NULL
- `answersJson`: `text`; NOT NULL
- `submittedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `quiz_questions`
- `id`: `text`; NOT NULL
- `quizId`: `text`; NOT NULL
- `questionText`: `text`; NOT NULL
- `optionA`: `text`; NOT NULL
- `optionB`: `text`; NOT NULL
- `optionC`: `text`; NOT NULL
- `optionD`: `text`; NOT NULL
- `correctOption`: `text`; NOT NULL
- `points`: `double precision`; NOT NULL; DEFAULT `10`

### `quizzes`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `subjectId`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `durationMinutes`: `integer`; NOT NULL; DEFAULT `30`
- `totalPoints`: `double precision`; NOT NULL; DEFAULT `50`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `resource_bookings`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `resourceType`: `text`; NOT NULL
- `resourceName`: `text`; NOT NULL
- `bookingDate`: `timestamp(3) without time zone`; NOT NULL
- `timeSlot`: `text`; NOT NULL
- `purpose`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `school_policies`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `attendanceMode`: `text`; NOT NULL; DEFAULT `'DAILY'::text`
- `workingDaysJson`: `text`; NOT NULL; DEFAULT `'["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY"]'::text`
- `lateArrivalGraceMinutes`: `integer`; NOT NULL; DEFAULT `10`
- `halfDayCutoffTime`: `text`; NULL; DEFAULT `'11:30'::text`
- `autoNotifyLowAttendance`: `boolean`; NOT NULL; DEFAULT `true`
- `gradingPattern`: `text`; NOT NULL; DEFAULT `'PERCENTAGE_GRADE'::text`
- `showRankOnReportCard`: `boolean`; NOT NULL; DEFAULT `false`
- `minPassPercentage`: `numeric(5,2)`; NOT NULL; DEFAULT `33.00`
- `iaWeightage`: `integer`; NOT NULL; DEFAULT `20`
- `examWeightage`: `integer`; NOT NULL; DEFAULT `80`
- `feeGraceDays`: `integer`; NOT NULL; DEFAULT `7`
- `lateFeePerDay`: `numeric(10,2)`; NOT NULL; DEFAULT `0.00`
- `allowPartialFeePayment`: `boolean`; NOT NULL; DEFAULT `true`
- `promotionMinAttendance`: `numeric(5,2)`; NOT NULL; DEFAULT `75.00`
- `promotionMinPassPct`: `numeric(5,2)`; NOT NULL; DEFAULT `33.00`
- `autoPromoteWithGrace`: `boolean`; NOT NULL; DEFAULT `false`
- `notifyOnAbsence`: `boolean`; NOT NULL; DEFAULT `true`
- `notifyOnFeeDue`: `boolean`; NOT NULL; DEFAULT `true`
- `notifyOnResultPublish`: `boolean`; NOT NULL; DEFAULT `true`
- `enableSmsNotifications`: `boolean`; NOT NULL; DEFAULT `false`
- `enableWhatsappNotifications`: `boolean`; NOT NULL; DEFAULT `false`
- `enableEmailNotifications`: `boolean`; NOT NULL; DEFAULT `true`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `staff_division_assignments`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `divisionId`: `uuid`; NOT NULL
- `designation`: `text`; NOT NULL
- `isPrimary`: `boolean`; NOT NULL; DEFAULT `false`
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_biometric_credentials`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `credentialType`: `character varying(32)`; NOT NULL
- `credentialValue`: `character varying(128)`; NOT NULL
- `status`: `character varying(32)`; NOT NULL; DEFAULT `'ACTIVE'::character varying`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_discipline_records`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `studentId`: `text`; NOT NULL
- `incidentDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `recordType`: `text`; NOT NULL; DEFAULT `'COUNSELLING'::text`
- `severity`: `text`; NOT NULL; DEFAULT `'LOW'::text`
- `title`: `text`; NOT NULL
- `summary`: `text`; NOT NULL
- `actionTaken`: `text`; NULL
- `counsellingNotes`: `text`; NULL
- `confidentialNotes`: `text`; NULL
- `isConfidential`: `boolean`; NOT NULL; DEFAULT `true`
- `sharedWithParent`: `boolean`; NOT NULL; DEFAULT `false`
- `parentVisibleSummary`: `text`; NULL
- `parentNotifiedAt`: `timestamp(3) without time zone`; NULL
- `followUpRequired`: `boolean`; NOT NULL; DEFAULT `false`
- `followUpDate`: `date`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'OPEN'::text`
- `reportedByUserId`: `text`; NULL
- `reportedByRole`: `text`; NULL
- `reportedByName`: `text`; NULL
- `counselledByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_documents`
- `id`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `documentType`: `text`; NOT NULL
- `title`: `text`; NOT NULL
- `fileUrl`: `text`; NOT NULL
- `fileSize`: `integer`; NULL
- `uploadedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `institutionId`: `text`; NULL
- `verificationStatus`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `expiryDate`: `date`; NULL
- `reminderDate`: `date`; NULL
- `verifiedByUserId`: `text`; NULL
- `verifiedAt`: `timestamp(3) without time zone`; NULL
- `remarks`: `text`; NULL

### `student_fee_assignments`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `institutionUuid`: `uuid`; NOT NULL
- `studentId`: `text`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `classId`: `uuid`; NULL
- `invoiceId`: `text`; NOT NULL
- `sourceFeeDetailId`: `uuid`; NOT NULL
- `feeKey`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_fee_opening_balances`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `assignmentId`: `uuid`; NOT NULL
- `amount`: `numeric(12,2)`; NOT NULL
- `asOfDate`: `timestamp(3) without time zone`; NULL
- `reviewedByUserId`: `text`; NOT NULL
- `reviewedAt`: `timestamp(3) without time zone`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_health_incidents`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `studentId`: `text`; NOT NULL
- `incidentDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `category`: `text`; NOT NULL; DEFAULT `'INFIRMARY_VISIT'::text`
- `severity`: `text`; NOT NULL; DEFAULT `'LOW'::text`
- `summary`: `text`; NOT NULL
- `actionTaken`: `text`; NULL
- `confidentialNotes`: `text`; NULL
- `isConfidential`: `boolean`; NOT NULL; DEFAULT `true`
- `sharedWithParent`: `boolean`; NOT NULL; DEFAULT `false`
- `parentVisibleSummary`: `text`; NULL
- `parentNotifiedAt`: `timestamp(3) without time zone`; NULL
- `followUpRequired`: `boolean`; NOT NULL; DEFAULT `false`
- `followUpDate`: `date`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'OPEN'::text`
- `recordedByUserId`: `text`; NULL
- `recordedByRole`: `text`; NULL
- `recordedByName`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_import_fee_details`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `studentImportRecordId`: `uuid`; NOT NULL
- `sourceSheet`: `text`; NOT NULL
- `sourceRow`: `integer`; NOT NULL
- `academicYearId`: `text`; NOT NULL
- `classId`: `uuid`; NULL
- `feeKey`: `text`; NOT NULL
- `totalAmount`: `numeric(12,2)`; NOT NULL
- `suppliedHistoricalPaid`: `numeric(12,2)`; NULL
- `suppliedBalance`: `numeric(12,2)`; NULL
- `dueDate`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `student_import_jobs`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `uuid`; NOT NULL
- `actorUserId`: `text`; NOT NULL
- `fileName`: `text`; NOT NULL
- `fileType`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `totalRows`: `integer`; NOT NULL; DEFAULT `0`
- `processedRows`: `integer`; NOT NULL; DEFAULT `0`
- `successCount`: `integer`; NOT NULL; DEFAULT `0`
- `skippedCount`: `integer`; NOT NULL; DEFAULT `0`
- `failedCount`: `integer`; NOT NULL; DEFAULT `0`
- `errorReportJson`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `completedAt`: `timestamp(3) without time zone`; NULL
- `submittedForApprovalAt`: `timestamp(3) without time zone`; NULL
- `submittedByUserId`: `text`; NULL
- `approvalSummaryStatus`: `text`; NOT NULL; DEFAULT `'NOT_SUBMITTED'::text`

### `student_import_records`
- `id`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `importJobId`: `uuid`; NOT NULL
- `rowNumber`: `integer`; NOT NULL
- `operation`: `text`; NOT NULL
- `approvalStatus`: `text`; NOT NULL; DEFAULT `'DRAFT'::text`
- `studentId`: `uuid`; NULL
- `fullName`: `text`; NOT NULL
- `rollNumber`: `text`; NOT NULL
- `admissionNumber`: `text`; NOT NULL
- `email`: `text`; NULL
- `phone`: `text`; NULL
- `gender`: `text`; NULL
- `dateOfBirth`: `timestamp(3) without time zone`; NULL
- `academicYearId`: `uuid`; NULL
- `academicYearName`: `text`; NULL
- `courseId`: `uuid`; NULL
- `courseCode`: `text`; NULL
- `departmentId`: `uuid`; NULL
- `departmentName`: `text`; NULL
- `semester`: `integer`; NOT NULL; DEFAULT `1`
- `section`: `text`; NOT NULL; DEFAULT `'A'::text`
- `batch`: `text`; NULL
- `addressLine`: `text`; NULL
- `city`: `text`; NULL
- `state`: `text`; NULL
- `postalCode`: `text`; NULL
- `changedFieldsJson`: `text`; NULL
- `submittedAt`: `timestamp(3) without time zone`; NULL
- `submittedByUserId`: `text`; NULL
- `reviewedByUserId`: `text`; NULL
- `reviewedByName`: `text`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `rejectionReason`: `text`; NULL
- `accountProvisionStatus`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `students`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `userId`: `text`; NULL
- `admissionNumber`: `text`; NOT NULL
- `rollNumber`: `text`; NOT NULL
- `firstName`: `text`; NOT NULL
- `lastName`: `text`; NOT NULL
- `dateOfBirth`: `timestamp(3) without time zone`; NULL
- `gender`: `text`; NULL
- `bloodGroup`: `text`; NULL
- `emergencyContact`: `text`; NULL
- `addressLine`: `text`; NULL
- `city`: `text`; NULL
- `state`: `text`; NULL
- `pincode`: `text`; NULL
- `admissionDate`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `currentSemester`: `integer`; NOT NULL; DEFAULT `1`
- `currentSection`: `text`; NOT NULL; DEFAULT `'A'::text`
- `status`: `public."StudentStatus"`; NOT NULL; DEFAULT `'ACTIVE'::public."StudentStatus"`
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `studentUniqueId`: `text`; NULL
- `fullName`: `text`; NULL
- `dob`: `timestamp with time zone`; NULL
- `email`: `text`; NULL
- `phone`: `text`; NULL
- `institutionalEmail`: `text`; NULL
- `category`: `text`; NULL
- `emergencyPhone`: `text`; NULL
- `postalCode`: `text`; NULL
- `currentAcademicYearId`: `uuid`; NULL
- `currentCourseId`: `uuid`; NULL
- `currentDepartmentId`: `uuid`; NULL
- `currentClassId`: `uuid`; NULL
- `currentSectionId`: `uuid`; NULL
- `batch`: `text`; NULL
- `currentDivisionId`: `uuid`; NULL
- `medicalConditions`: `text`; NULL
- `allergies`: `text`; NULL
- `doctorName`: `text`; NULL
- `doctorPhone`: `text`; NULL
- `authorisedPickupJson`: `text`; NULL

### `subjects`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `courseId`: `text`; NOT NULL
- `code`: `text`; NOT NULL
- `name`: `text`; NOT NULL
- `semester`: `integer`; NOT NULL
- `credits`: `integer`; NOT NULL; DEFAULT `3`
- `isElective`: `boolean`; NOT NULL; DEFAULT `false`
- `syllabus`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp with time zone`; NULL; DEFAULT `now()`
- `departmentId`: `uuid`; NULL
- `type`: `text`; NULL; DEFAULT `'CORE_THEORY'::text`
- `hoursPerWeek`: `integer`; NULL; DEFAULT `3`
- `description`: `text`; NULL
- `status`: `text`; NULL; DEFAULT `'ACTIVE'::text`

### `teacher_bank_information`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `accountHolderName`: `text`; NULL
- `bankName`: `text`; NULL
- `accountNumber`: `text`; NULL
- `ifscCode`: `text`; NULL
- `branch`: `text`; NULL
- `proofUrl`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `teacher_documents`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `documentType`: `text`; NOT NULL
- `title`: `text`; NULL
- `fileName`: `text`; NULL
- `fileUrl`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `verificationNote`: `text`; NULL
- `uploadedAt`: `timestamp(3) without time zone`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `reviewedByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `teacher_portal_seed_batches`
- `seed_batch_id`: `text`; NOT NULL
- `institution_id`: `uuid`; NOT NULL
- `teacher_employee_id`: `text`; NOT NULL
- `academic_year`: `text`; NOT NULL
- `summary_json`: `jsonb`; NOT NULL; DEFAULT `'{}'::jsonb`
- `applied_at`: `timestamp with time zone`; NOT NULL; DEFAULT `now()`

### `teacher_portal_seed_records`
- `seed_batch_id`: `text`; NOT NULL
- `institution_id`: `uuid`; NOT NULL
- `table_name`: `text`; NOT NULL
- `record_id`: `text`; NOT NULL
- `action`: `text`; NOT NULL
- `previous_values`: `jsonb`; NOT NULL; DEFAULT `'{}'::jsonb`
- `created_at`: `timestamp with time zone`; NOT NULL; DEFAULT `now()`

### `teacher_portal_seed_state`
- `seed_key`: `text`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `record_type`: `text`; NOT NULL
- `record_id`: `text`; NOT NULL
- `previous_values`: `jsonb`; NOT NULL

### `teacher_portal_sessions`
- `id`: `text`; NOT NULL; DEFAULT `(gen_random_uuid())::text`
- `token_hash`: `text`; NOT NULL
- `user_id`: `text`; NOT NULL
- `institution_id`: `text`; NOT NULL
- `active_role`: `text`; NOT NULL
- `expires_at`: `timestamp with time zone`; NOT NULL
- `revoked_at`: `timestamp with time zone`; NULL
- `created_at`: `timestamp with time zone`; NULL; DEFAULT `now()`
- `updated_at`: `timestamp with time zone`; NULL; DEFAULT `now()`

### `teacher_profile_correction_requests`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `requestedByUserId`: `text`; NOT NULL
- `fieldName`: `text`; NOT NULL
- `currentValue`: `text`; NULL
- `requestedValue`: `text`; NOT NULL
- `reason`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'PENDING'::text`
- `reviewNote`: `text`; NULL
- `reviewedByUserId`: `text`; NULL
- `reviewedAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `teacher_qualifications`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `staffId`: `uuid`; NOT NULL
- `degree`: `text`; NULL
- `specialization`: `text`; NULL
- `collegeOrUniversity`: `text`; NULL
- `passingYear`: `integer`; NULL
- `grade`: `text`; NULL
- `certificateUrl`: `text`; NULL
- `previousRole`: `text`; NULL
- `subjectsTaught`: `text`; NULL
- `achievements`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `teacher_sessions`
- `id`: `character varying(255)`; NOT NULL
- `session_token_hash`: `character varying(255)`; NOT NULL
- `user_id`: `character varying(255)`; NOT NULL
- `institution_id`: `character varying(255)`; NOT NULL
- `active_role`: `character varying(50)`; NOT NULL
- `expires_at`: `timestamp with time zone`; NOT NULL
- `revoked_at`: `timestamp with time zone`; NULL
- `created_at`: `timestamp with time zone`; NULL; DEFAULT `now()`
- `updated_at`: `timestamp with time zone`; NULL; DEFAULT `now()`

### `teachers`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `userId`: `text`; NOT NULL
- `employeeId`: `text`; NOT NULL
- `department`: `text`; NOT NULL
- `designation`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `timetable_revisions`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `academicYearId`: `text`; NULL
- `academicTermId`: `uuid`; NULL
- `sectionId`: `uuid`; NULL
- `versionNumber`: `integer`; NOT NULL; DEFAULT `1`
- `status`: `text`; NOT NULL; DEFAULT `'DRAFT'::text`
- `changeSummary`: `text`; NULL
- `snapshotJson`: `text`; NOT NULL
- `publishedByUserId`: `text`; NULL
- `publishedAt`: `timestamp(3) without time zone`; NULL
- `createdByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `timetable_slots`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `courseId`: `text`; NOT NULL
- `semester`: `integer`; NOT NULL
- `section`: `text`; NOT NULL; DEFAULT `'A'::text`
- `subjectId`: `text`; NOT NULL
- `teacherId`: `text`; NULL
- `dayOfWeek`: `public."DayOfWeek"`; NOT NULL
- `startTime`: `text`; NOT NULL
- `endTime`: `text`; NOT NULL
- `roomNumber`: `text`; NOT NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `academicYearId`: `uuid`; NULL
- `academicTermId`: `uuid`; NULL
- `sectionId`: `uuid`; NULL
- `staffId`: `uuid`; NULL
- `periodConfigId`: `uuid`; NULL
- `status`: `text`; NULL; DEFAULT `'ACTIVE'::text`
- `remarks`: `text`; NULL
- `updatedAt`: `timestamp with time zone`; NULL; DEFAULT `now()`

### `timetable_substitutions`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `date`: `date`; NOT NULL
- `timetableSlotId`: `text`; NOT NULL
- `originalTeacherId`: `text`; NULL
- `substituteTeacherId`: `text`; NOT NULL
- `status`: `text`; NOT NULL; DEFAULT `'ASSIGNED'::text`
- `reason`: `text`; NULL
- `notes`: `text`; NULL
- `notifiedAt`: `timestamp(3) without time zone`; NULL
- `createdByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `transport_allocations`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `studentId`: `text`; NOT NULL
- `routeName`: `text`; NOT NULL
- `routeNumber`: `text`; NOT NULL
- `vehicleNumber`: `text`; NOT NULL
- `driverName`: `text`; NOT NULL
- `driverContact`: `text`; NOT NULL
- `pickupPoint`: `text`; NOT NULL
- `pickupTime`: `text`; NOT NULL
- `dropTime`: `text`; NOT NULL
- `routeId`: `uuid`; NULL
- `vehicleId`: `uuid`; NULL
- `stopId`: `uuid`; NULL

### `transport_maintenance_logs`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `vehicleId`: `uuid`; NULL
- `vehicleNumber`: `text`; NOT NULL
- `maintenanceType`: `text`; NOT NULL; DEFAULT `'ROUTINE'::text`
- `summary`: `text`; NOT NULL
- `cost`: `numeric(10,2)`; NOT NULL; DEFAULT `0.00`
- `serviceDate`: `date`; NOT NULL; DEFAULT `CURRENT_DATE`
- `nextServiceDate`: `date`; NULL
- `vendorName`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'SCHEDULED'::text`
- `recordedByUserId`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `transport_route_stops`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `routeId`: `uuid`; NOT NULL
- `stopOrder`: `integer`; NOT NULL
- `stopName`: `text`; NOT NULL
- `pickupTime`: `text`; NULL
- `dropTime`: `text`; NULL
- `landmark`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `transport_routes`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `divisionId`: `uuid`; NULL
- `routeNumber`: `text`; NOT NULL
- `routeName`: `text`; NOT NULL
- `vehicleId`: `uuid`; NULL
- `startPoint`: `text`; NULL
- `endPoint`: `text`; NULL
- `morningStartTime`: `text`; NULL
- `eveningStartTime`: `text`; NULL
- `monthlyFee`: `numeric(10,2)`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `transport_vehicles`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `institutionId`: `text`; NOT NULL
- `vehicleNumber`: `text`; NOT NULL
- `vehicleType`: `text`; NOT NULL; DEFAULT `'BUS'::text`
- `makeModel`: `text`; NULL
- `seatingCapacity`: `integer`; NOT NULL; DEFAULT `40`
- `driverName`: `text`; NOT NULL
- `driverContact`: `text`; NULL
- `driverLicenseNumber`: `text`; NULL
- `attendantName`: `text`; NULL
- `attendantContact`: `text`; NULL
- `insuranceNumber`: `text`; NULL
- `insuranceExpiry`: `date`; NULL
- `permitNumber`: `text`; NULL
- `permitExpiry`: `date`; NULL
- `fitnessExpiry`: `date`; NULL
- `pucExpiry`: `date`; NULL
- `gpsDeviceId`: `text`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'ACTIVE'::text`
- `notes`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `user_role_assignments`
- `id`: `uuid`; NOT NULL; DEFAULT `gen_random_uuid()`
- `userId`: `text`; NOT NULL
- `roleId`: `uuid`; NOT NULL
- `institutionId`: `uuid`; NOT NULL
- `assignedAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`

### `users`
- `id`: `text`; NOT NULL
- `institutionId`: `text`; NULL
- `email`: `text`; NOT NULL
- `passwordHash`: `text`; NULL
- `role`: `text`; NOT NULL
- `fullName`: `text`; NOT NULL
- `phone`: `text`; NULL
- `avatarUrl`: `text`; NULL
- `isActive`: `boolean`; NOT NULL; DEFAULT `true`
- `lastLoginAt`: `timestamp(3) without time zone`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL
- `name`: `text`; NULL
- `status`: `text`; NULL; DEFAULT `'ACTIVE'::text`
- `platformRole`: `text`; NULL; DEFAULT `'NONE'::text`
- `emailVerifiedAt`: `timestamp with time zone`; NULL
- `passwordResetTokenHash`: `text`; NULL
- `passwordResetExpiresAt`: `timestamp(3) without time zone`; NULL
- `otpMobile`: `text`; NULL
- `otpMobileVerifiedAt`: `timestamp(3) without time zone`; NULL

### `visitor_passes`
- `id`: `uuid`; NOT NULL
- `institutionId`: `text`; NOT NULL
- `passNumber`: `text`; NOT NULL
- `visitorName`: `text`; NOT NULL
- `phoneNumber`: `text`; NOT NULL
- `idProofType`: `text`; NULL
- `idProofNumber`: `text`; NULL
- `organization`: `text`; NULL
- `purpose`: `text`; NOT NULL
- `hostName`: `text`; NOT NULL
- `hostDepartment`: `text`; NULL
- `gateName`: `text`; NULL
- `vehicleNumber`: `text`; NULL
- `checkInTime`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `checkOutTime`: `timestamp(3) without time zone`; NULL
- `status`: `text`; NOT NULL; DEFAULT `'CHECKED_IN'::text`
- `issuedBy`: `text`; NULL
- `checkedOutBy`: `text`; NULL
- `createdAt`: `timestamp(3) without time zone`; NOT NULL; DEFAULT `CURRENT_TIMESTAMP`
- `updatedAt`: `timestamp(3) without time zone`; NOT NULL


## Appendix B. Limits
- No export SQL was executed; no database or Supabase connection used.
- Schema export does not confirm row counts, live role membership, actual grants, runtime use, or alignment to current migration ledger.
- Classifications are provisional design labels, not authorization to drop/merge/migrate objects.
