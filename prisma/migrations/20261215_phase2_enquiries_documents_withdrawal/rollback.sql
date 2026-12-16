-- Rollback for Phase 2: drops only objects created by 20261215_phase2_enquiries_documents_withdrawal.

BEGIN;

DROP INDEX IF EXISTS "student_documents_institutionId_verificationStatus_idx";

ALTER TABLE "student_documents"
  DROP COLUMN IF EXISTS "remarks",
  DROP COLUMN IF EXISTS "verifiedAt",
  DROP COLUMN IF EXISTS "verifiedByUserId",
  DROP COLUMN IF EXISTS "reminderDate",
  DROP COLUMN IF EXISTS "expiryDate",
  DROP COLUMN IF EXISTS "verificationStatus",
  DROP COLUMN IF EXISTS "institutionId";

ALTER TABLE "students"
  DROP COLUMN IF EXISTS "authorisedPickupJson",
  DROP COLUMN IF EXISTS "doctorPhone",
  DROP COLUMN IF EXISTS "doctorName",
  DROP COLUMN IF EXISTS "allergies",
  DROP COLUMN IF EXISTS "medicalConditions";

ALTER TABLE "admission_applications"
  DROP COLUMN IF EXISTS "preferredSectionId",
  DROP COLUMN IF EXISTS "interviewerName",
  DROP COLUMN IF EXISTS "assessmentRemarks",
  DROP COLUMN IF EXISTS "assessmentStatus",
  DROP COLUMN IF EXISTS "assessmentScore",
  DROP COLUMN IF EXISTS "assessmentDate";

DROP TABLE IF EXISTS "admission_enquiries";

COMMIT;
