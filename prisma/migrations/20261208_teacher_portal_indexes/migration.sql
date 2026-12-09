-- Teacher Portal Performance Composite Indexes (Additive, Idempotent)
-- Safe non-destructive DDL aligned with prisma/schema.prisma.

CREATE INDEX IF NOT EXISTS "Department_institutionId_hodStaffId_idx"
  ON "Department" ("institutionId", "hodStaffId");

CREATE INDEX IF NOT EXISTS "Section_institutionId_classTeacherStaffId_idx"
  ON "Section" ("institutionId", "classTeacherStaffId");

CREATE INDEX IF NOT EXISTS "timetable_slots_institutionId_teacherId_dayOfWeek_startTime_idx"
  ON "timetable_slots" ("institutionId", "teacherId", "dayOfWeek", "startTime");

CREATE INDEX IF NOT EXISTS "teachers_institutionId_department_idx"
  ON "teachers" ("institutionId", "department");

CREATE INDEX IF NOT EXISTS "attendance_records_institutionId_subjectId_date_idx"
  ON "attendance_records" ("institutionId", "subjectId", "date");

CREATE INDEX IF NOT EXISTS "attendance_records_institutionId_date_desc_idx"
  ON "attendance_records" ("institutionId", "date" DESC);

CREATE INDEX IF NOT EXISTS "assessment_records_institutionId_conductedDate_desc_idx"
  ON "assessment_records" ("institutionId", "conductedDate" DESC);

CREATE INDEX IF NOT EXISTS "exam_results_institutionId_examScheduleId_subjectId_idx"
  ON "exam_results" ("institutionId", "examScheduleId", "subjectId");

CREATE INDEX IF NOT EXISTS "assignment_submissions_institutionId_assignmentId_idx"
  ON "assignment_submissions" ("institutionId", "assignmentId");

CREATE INDEX IF NOT EXISTS "quiz_attempts_institutionId_quizId_idx"
  ON "quiz_attempts" ("institutionId", "quizId");

CREATE INDEX IF NOT EXISTS "mentoring_records_institutionId_mentorTeacherId_sessionDate_desc_idx"
  ON "mentoring_records" ("institutionId", "mentorTeacherId", "sessionDate" DESC);

CREATE INDEX IF NOT EXISTS "notification_recipients_userId_id_desc_idx"
  ON "notification_recipients" ("userId", "id" DESC);

CREATE INDEX IF NOT EXISTS "approval_requests_institutionId_requestType_createdAt_desc_idx"
  ON "approval_requests" ("institutionId", "requestType", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "approval_requests_institutionId_userId_requestType_createdAt_desc_idx"
  ON "approval_requests" ("institutionId", "userId", "requestType", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "teacher_portal_sessions_institution_id_user_id_idx"
  ON "teacher_portal_sessions" ("institution_id", "user_id");

CREATE INDEX IF NOT EXISTS "assignments_institutionId_createdAt_desc_idx"
  ON "assignments" ("institutionId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "quizzes_institutionId_createdAt_desc_idx"
  ON "quizzes" ("institutionId", "createdAt" DESC);
