-- Rollback for Phase 1: drops only objects created by 20261215_phase1_school_roles_policies_holidays.
-- Run only intentionally inside a transaction after confirming no production data depends on these objects.

BEGIN;

DROP TABLE IF EXISTS "school_policies";
DROP TABLE IF EXISTS "academic_holidays";

DELETE FROM "Permission"
WHERE "code" IN (
  'staff:read', 'academics:read', 'academics:write',
  'policies:read', 'policies:write',
  'attendance:read', 'attendance:write',
  'timetable:read', 'timetable:write',
  'exams:read', 'exams:write',
  'approvals:manage', 'reports:academic',
  'library:read', 'library:write',
  'inventory:read', 'inventory:write',
  'welfare:read', 'welfare:write'
)
AND NOT EXISTS (
  SELECT 1 FROM "RolePermission" rp WHERE rp."permissionId" = "Permission"."id"
);

COMMIT;
