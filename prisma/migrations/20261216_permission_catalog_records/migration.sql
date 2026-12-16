-- Idempotent seed: missing Permission catalog records
-- Follows the 20261201_student_import_permission migration pattern:
--   INSERT ... ON CONFLICT ("code") DO NOTHING
-- No tables created or altered. No existing data modified.
-- No automatic assignment to existing roles.

INSERT INTO "Permission" ("id", "name", "code", "description")
VALUES
  (gen_random_uuid(), 'View Expenses', 'expense:read', 'View institution-scoped expenses, categories, and vendors'),
  (gen_random_uuid(), 'Manage Expenses', 'expense:write', 'Create and update institution-scoped expenses, categories, and vendors'),
  (gen_random_uuid(), 'Approve Expenses', 'expense:approve', 'Approve or reject submitted institution-scoped expenses'),
  (gen_random_uuid(), 'Record Expense Payments', 'expense:pay', 'Mark approved institution-scoped expenses as paid'),
  (gen_random_uuid(), 'Archive Expenses', 'expense:archive', 'Archive institution-scoped expenses, vendors, and categories'),
  (gen_random_uuid(), 'View Expense Reports', 'expense:report', 'Access institution-scoped expense reports and exports'),
  (gen_random_uuid(), 'Import Fees & Receipts', 'fees:import', 'Import fee structures, payments, and receipts from external workbooks'),
  (gen_random_uuid(), 'View Campus Gate Access', 'security:gate:read', 'Inspect campus gate entry and exit logs for students, staff, and visitors')
ON CONFLICT ("code") DO NOTHING;
