-- Part 1 P0 Performance Indexes for Teacher & Student Portals
-- Safe idempotent DDL verified against PostgreSQL table mappings.

CREATE INDEX IF NOT EXISTS "students_institutionId_currentSemester_currentSection_status_idx"
  ON "students" ("institutionId", "currentSemester", "currentSection", "status");

CREATE INDEX IF NOT EXISTS "timetable_slots_institutionId_teacherId_idx"
  ON "timetable_slots" ("institutionId", "teacherId");

CREATE INDEX IF NOT EXISTS "attendance_records_institutionId_date_subjectId_idx"
  ON "attendance_records" ("institutionId", "date", "subjectId");

CREATE INDEX IF NOT EXISTS "assessment_records_institutionId_subjectId_idx"
  ON "assessment_records" ("institutionId", "subjectId");

CREATE INDEX IF NOT EXISTS "teacher_portal_sessions_user_id_institution_id_idx"
  ON "teacher_portal_sessions" ("user_id", "institution_id");

CREATE INDEX IF NOT EXISTS "teacher_portal_sessions_expires_at_idx"
  ON "teacher_portal_sessions" ("expires_at");
