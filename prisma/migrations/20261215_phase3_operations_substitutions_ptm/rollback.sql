-- Rollback for Phase 3: drops only objects created by 20261215_phase3_operations_substitutions_ptm.

BEGIN;

DROP TABLE IF EXISTS "parent_teacher_meetings";
DROP TABLE IF EXISTS "timetable_revisions";
DROP TABLE IF EXISTS "timetable_substitutions";

ALTER TABLE "notification_recipients"
  DROP COLUMN IF EXISTS "acknowledgementNote",
  DROP COLUMN IF EXISTS "acknowledgedAt";

ALTER TABLE "notifications"
  DROP COLUMN IF EXISTS "requiresAcknowledgement",
  DROP COLUMN IF EXISTS "isEmergency";

ALTER TABLE "assignments"
  DROP COLUMN IF EXISTS "allowResubmission";

ALTER TABLE "lms_course_materials"
  DROP COLUMN IF EXISTS "allowDownload";

COMMIT;
