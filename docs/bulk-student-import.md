# Bulk Student Import & Approval Workflow

Institution administrators and Admissions Officers granted the narrow `students:import` permission can open the CSV/XLSX import workflow from the **Bulk Import Students** action on the Admissions page. Imported rows stage create or update operations under `StudentImportRecord` without creating login accounts or activating portals prematurely. Only Institution Administrators (or Super Admins) can open **Institution Admin -> Approvals -> Bulk Imported Students** (`/api/admin/approvals/imported-students`) to review, approve, reject, provision dormant `STUDENT` accounts, and retry failed activation/status emails via `EmailOutboxJob`.

Before deploying or enabling imports in an environment, apply all bulk import, permission, approval, and outbox migrations using the authorized database migration pipeline:

```sh
npx prisma migrate deploy
```

The migrations are `prisma/migrations/20261201_student_import_jobs/migration.sql`, `prisma/migrations/20261201_student_import_permission/migration.sql`, and `prisma/migrations/20261202_bulk_import_approvals_outbox/migration.sql`. They create the import-job, staged import-record, and email-outbox tables with institution-scoped indexes/foreign keys, register `students:import`, and grant that permission to existing Admissions Officer roles. Verify all three migrations are applied in the target environment before accepting imports. Do not substitute `prisma db push` or run migrations manually against production.
