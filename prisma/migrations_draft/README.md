# `prisma/migrations_draft/` Disposition Registry (`DB-014`)

> **Status:** Audited & Classified (2026-12-04). Do **not** execute files in this directory directly against production.

## 1. Obsolete / Superseded Drafts (`archived/` directory, `12` files)
These drafts conflict with the reconciled live database / `prisma/schema.prisma` and have been archived under `prisma/migrations_draft/archived/` as historical reference until P1 baseline cleanup (`DB-012`, `DB-013`):
- `batch_1_academic_foundation.sql`
- `batch_2_people_workload.sql`
- `batch_3_operations_attendance.sql`
- `batch_4_examinations_ia.sql`
- `batch_5_marks_results.sql`
- `batch_6_promotions_certificates.sql`
- `batch_9_academic_terms_and_unique_indexes.sql`
- `batch_10_admission_applications.sql` / `batch_10_admission_applications_rollback.sql`
- `batch_12_student_status_enum.sql` / `batch_12_student_status_enum_rollback.sql`
- `pending_departments_and_admissions.sql`

## 2. Pending Clean Timestamped Migration Promotion (`5` files / 3 features)
The following features remain absent from `prisma/schema.prisma` and the live database, and must be promoted through clean `YYYYMMDDHHMMSS_name` migrations after `DB-012`/`DB-013` baseline approval:
- `batch_7_visitor_gate_management.sql` (`visitor_passes`)
- `batch_8_institution_theme_customization.sql` (institution theme columns)
- `batch_11_institution_payment_gateways.sql` / `batch_11_institution_payment_gateways_rollback.sql` (payment gateway tables)
