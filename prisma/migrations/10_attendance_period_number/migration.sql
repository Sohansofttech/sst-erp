-- Add periodNumber to attendance_records so multiple periods of the same subject on one day
-- are stored independently without overwriting earlier periods.

ALTER TABLE "attendance_records"
  ADD COLUMN IF NOT EXISTS "periodNumber" INTEGER NOT NULL DEFAULT 1;

-- Preserve any pre-existing multi-period records on the same (institutionId, studentId, date, subjectId)
-- by assigning sequential periodNumber values ordered by recordedAt.
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "institutionId", "studentId", "date", "subjectId"
      ORDER BY "recordedAt" ASC, "id" ASC
    ) AS rn
  FROM "attendance_records"
)
UPDATE "attendance_records" ar
SET "periodNumber" = ranked.rn
FROM ranked
WHERE ar."id" = ranked."id"
  AND ranked.rn > 1
  AND ar."periodNumber" = 1;

DROP INDEX IF EXISTS "attendance_records_institutionId_date_subjectId_idx";

CREATE INDEX IF NOT EXISTS "attendance_records_institutionId_date_subjectId_periodNumber_idx"
  ON "attendance_records"("institutionId", "date", "subjectId", "periodNumber");

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_records_institutionId_studentId_date_subjectId_periodNumber_key"
  ON "attendance_records"("institutionId", "studentId", "date", "subjectId", "periodNumber");
