-- Rollback for Phase 8 Student Welfare migration (drops ONLY Phase 8 objects)
DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "student_discipline_records";
DROP POLICY IF EXISTS "super_admin_platform_all" ON "student_discipline_records";
DROP TABLE IF EXISTS "student_discipline_records";

DROP POLICY IF EXISTS "tenant_isolation_erp_user" ON "student_health_incidents";
DROP POLICY IF EXISTS "super_admin_platform_all" ON "student_health_incidents";
DROP TABLE IF EXISTS "student_health_incidents";
