import type { ApprovalStatus, DayOfWeek } from "./common"

// ---------------------------------------------------------------------------
// 1. Teacher Profile & Department (teachers, teacher_profiles, teacher_departments)
// ---------------------------------------------------------------------------
export interface TeacherProfile {
  id: string
  institutionId: string
  employeeCode: string
  fullName: string
  email: string
  phone: string
  photoUrl?: string
  designation: string
  departmentId: string
  departmentName: string
  qualification: string | null
  specialization?: string | null
  officeRoom?: string | null
  bio?: string | null
  experienceYears: number | null
  joiningDate: string | null
  employmentType?: string | null
  employmentStatus?: string | null
  gender?: string | null
  dateOfBirth?: string | null
  bloodGroup?: string | null
  nationality?: string | null
  maritalStatus?: string | null
  personalEmail?: string | null
  previousInstitution?: string | null
  reportingManager?: string | null
  staffCategory?: string | null
  presentAddress?: string | null
  permanentAddress?: string | null
  emergencyContactName?: string | null
  emergencyContactRelationship?: string | null
  emergencyContactPhone?: string | null
  emergencyContactEmail?: string | null
  extendedProfileFieldsAvailable?: boolean
  qualifications?: TeacherQualificationRecord[]
  documents?: TeacherDocumentRecord[]
  correctionRequests?: TeacherProfileCorrectionRequest[]
  isClassTeacher: boolean
  classTeacherOf?: string
  subjectsHandled: string[]
  academicResponsibilities?: TeacherAcademicResponsibility[]
  status: "active" | "on_leave" | "inactive" | "not_recorded"
}

export interface TeacherQualificationRecord {
  id: string
  degree: string | null
  specialization: string | null
  collegeOrUniversity: string | null
  passingYear: number | null
  grade: string | null
  certificateUrl: string | null
  previousRole: string | null
  subjectsTaught: string | null
  achievements: string | null
}

export interface TeacherDocumentRecord {
  id: string
  documentType: string
  title: string | null
  fileName: string | null
  fileUrl: string | null
  status: "pending" | "approved" | "rejected"
  verificationNote: string | null
  uploadedAt: string | null
  reviewedAt: string | null
}

export interface UploadTeacherDocumentInput {
  documentType: string
  title: string
  fileName: string
  fileUrl: string
}

export interface TeacherProfileCorrectionRequest {
  id: string
  fieldName: string
  currentValue: string | null
  requestedValue: string
  reason: string
  status: string
  reviewNote: string | null
  createdAt: string
  reviewedAt: string | null
}

export interface TeacherAcademicResponsibility {
  id: string
  academicYear: string | null
  className: string | null
  section: string | null
  semester: number | null
  subjects: string[]
  studentCount: number | null
  isClassTeacher: boolean
  timetable: Array<{
    day: string
    period: number | null
    startTime: string | null
    endTime: string | null
    room: string | null
  }>
}

export type TeacherOwnPresenceStatus =
  | "present"
  | "absent"
  | "not_yet"
  | "on_leave"
  | "half_day"
  | "late"

export interface TeacherOwnPresence {
  status: TeacherOwnPresenceStatus
  date: string
  timeZone: string
}

// ---------------------------------------------------------------------------
// 2. Class & Subject Allocations
//    (teacher_class_allocations, teacher_subject_allocations)
// ---------------------------------------------------------------------------
export interface ClassAllocation {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  sectionId: string
  section: string
  role: "class_teacher" | "co_class_teacher" | "subject_teacher"
  studentCount: number
  roomNo: string
  averageAttendancePercent: number | null
}

export interface SubjectAllocation {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectCode: string
  subjectName: string
  weeklyHours: number
  weeklyPeriods?: number
  syllabusCompletionPercent: number
  isElective?: boolean
  isLab?: boolean
}

// ---------------------------------------------------------------------------
// 3. Student Roster (strictly NO Aadhaar, PAN, bank, or income fields)
// ---------------------------------------------------------------------------
export interface GuardianContact {
  guardianName: string
  relation: "Father" | "Mother" | "Guardian"
  phone: string
}

export interface StudentRosterItem {
  studentId: string
  rollNo: string
  admissionNo: string
  fullName: string
  photoUrl?: string
  classId: string
  className: string
  sectionId: string
  section: string
  attendancePercent: number | null
  iaAverage: number
  guardianContact: GuardianContact
  houseOrGroup?: string
  standingTag?: StandingTag
  standingRemark?: string
  manualDefaulterStatus?: "defaulter" | "shortage"
  manualDefaulterReason?: string
  manualDefaulterUpdatedBy?: string
}

// ---------------------------------------------------------------------------
// 4. Weekly Timetable (teacher_timetable)
// ---------------------------------------------------------------------------
export type TimetableDay = DayOfWeek | "Sunday"

export interface TimetableSlot {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  day: TimetableDay
  period: number
  periodNumberRecorded?: boolean
  startTime: string
  endTime: string
  subjectId?: string
  subjectCode?: string
  subject: string
  classId: string
  className: string
  sectionId: string
  section: string
  room: string
  isSubstituted: boolean
  status?: "active" | "cancelled" | "rescheduled"
  isBreak?: boolean
  periodName?: string
  periodType?: "teaching" | "break" | "assembly" | "lab"
  substitutedFor?: string
  isLab?: boolean
  notes?: string
}

export interface TeacherTimetablePeriod {
  periodNumber: number
  name: string
  startTime: string
  endTime: string
  isBreak: boolean
  type: "teaching" | "break" | "assembly" | "lab"
}

// ---------------------------------------------------------------------------
// 5. Attendance (teacher_attendance_records)
// ---------------------------------------------------------------------------
export type AttendanceStatus = "present" | "absent" | "late" | "excused"

export type FinalDayAttendanceStatus =
  | "present"
  | "absent"
  | "partial"
  | "pending"
  | "excused"
  | "holiday"

export interface DailyPeriodAttendanceColumn {
  key: string
  subjectId: string
  subjectCode?: string
  subjectName: string
  periodNumber?: number
  startTime?: string
  endTime?: string
  markedCount: number
  totalStudents: number
}

export interface DailyStudentAttendanceCell {
  subjectId: string
  status: AttendanceStatus | "unmarked"
}

export interface DailyStudentAttendanceRow {
  studentId: string
  rollNo: string
  admissionNo: string
  fullName: string
  cells: Record<string, DailyStudentAttendanceCell>
  attendedCount: number
  totalClasses: number
  finalDayStatus: FinalDayAttendanceStatus
  finalDayLabel: string
}

export interface ClassTeacherDailyAttendanceReport {
  date: string
  dayOfWeek: string
  sectionId: string
  className: string
  section: string
  isHoliday: boolean
  holidayLabel?: string
  columns: DailyPeriodAttendanceColumn[]
  rows: DailyStudentAttendanceRow[]
  summary: {
    totalStudents: number
    presentCount: number
    partialCount: number
    absentCount: number
    pendingCount: number
    excusedCount: number
  }
}

export interface AttendanceAuditEntry {
  id: string
  timestamp: string
  actorId: string
  actorName: string
  action: "created" | "updated" | "submitted" | "locked"
  summary: string
  reason?: string
}

export interface AttendanceRecord {
  id: string
  sessionId: string
  studentId: string
  rollNo: string
  studentName: string
  status: AttendanceStatus
  remarks?: string
  markedAt: string
}

export interface AttendanceSession {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId?: string
  subjectName?: string
  date: string
  period?: number
  totalStudents: number
  presentCount: number
  absentCount: number
  lateCount: number
  onDutyCount: number
  status: "draft" | "submitted" | "locked"
  editWindowOpen: boolean
  editWindowClosesAt?: string
  records: AttendanceRecord[]
  auditHistory: AttendanceAuditEntry[]
}

export interface SubmitAttendanceInput {
  sessionId?: string
  institutionId: string
  academicYearId: string
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId?: string
  subjectName?: string
  date: string
  period?: number
  status: "draft" | "submitted"
  correctionReason?: string
  records: Array<{
    studentId: string
    rollNo: string
    studentName: string
    status: AttendanceStatus
    remarks?: string
  }>
}

// ---------------------------------------------------------------------------
// 6. Internal Assessments (internal_assessments, assessment_marks)
// ---------------------------------------------------------------------------
export interface AssessmentMark {
  id: string
  assessmentId: string
  studentId: string
  rollNo: string
  studentName: string
  componentName: string
  maxMarks: number
  obtainedMarks: number | null
  isAbsent?: boolean
  remarks?: string
  recheckFlagged?: boolean
  recheckReason?: string
  recheckRequested?: boolean
  recheckNote?: string
  status: ApprovalStatus
}

export interface InternalAssessment {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectName: string
  title: string
  componentName: string
  maxMarks: number
  passingMarks: number
  weightagePercent: number
  conductedDate: string
  mode?: "ONLINE" | "OFFLINE"
  venue?: string
  syllabus?: string
  scheduledTime?: string
  status: ApprovalStatus
  publishedToStudents?: boolean
  correctionNote?: string
  correctionRequested?: boolean
  correctionRequestNote?: string
  totalStudents?: number
  marksEnteredCount?: number
  recheckCount?: number
  marks: AssessmentMark[]
}

export interface UpdateInternalAssessmentInput {
  title: string
  componentName: string
  maxMarks: number
  passingMarks: number
  weightagePercent: number
  conductedDate: string
  mode?: "ONLINE" | "OFFLINE"
  venue?: string
  syllabus?: string
  scheduledTime?: string
}

export interface CreateInternalAssessmentInput {
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectName: string
  title: string
  componentName: string
  maxMarks: number
  passingMarks: number
  weightagePercent: number
  conductedDate: string
  mode?: "ONLINE" | "OFFLINE"
  venue?: string
  syllabus?: string
  scheduledTime?: string
}

export interface SaveIAMarksInput {
  assessmentId: string
  marks: Array<{
    studentId: string
    obtainedMarks: number | null
    isAbsent?: boolean
    remarks?: string
    recheckFlagged?: boolean
    recheckReason?: string
    recheckRequested?: boolean
    recheckNote?: string
  }>
  nextStatus?: ApprovalStatus | "published"
}

// ---------------------------------------------------------------------------
// 7. Assignments & Submissions (assignments, assignment_submissions)
// ---------------------------------------------------------------------------
export interface Assignment {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectName: string
  title: string
  description: string
  unit?: string
  dueDate: string
  maxMarks: number
  allowLateSubmission?: boolean
  allowResubmission?: boolean
  attachmentUrl?: string
  attachmentName?: string
  status: "draft" | "published" | "closed"
  canEdit?: boolean
  totalStudents: number
  submittedCount: number
  gradedCount: number
  createdAt: string
}

export interface AssignmentSubmission {
  id: string
  assignmentId: string
  studentId: string
  rollNo: string
  studentName: string
  submittedAt?: string
  fileUrl?: string
  fileName?: string
  submissionText?: string
  status: "pending" | "submitted" | "late" | "graded" | "returned"
  obtainedMarks: number | null
  feedback?: string
  gradedAt?: string
}

export interface CreateAssignmentInput {
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectName: string
  title: string
  description: string
  unit?: string
  dueDate: string
  maxMarks: number
  allowLateSubmission?: boolean
  allowResubmission?: boolean
  attachmentName?: string
  attachmentUrl?: string
  status?: "draft" | "published"
}

export interface UpdateAssignmentInput {
  title: string
  description: string
  unit?: string
  dueDate: string
  maxMarks: number
  allowLateSubmission?: boolean
  allowResubmission?: boolean
  attachmentName?: string
  attachmentUrl?: string
  clearAttachment?: boolean
}

export interface TeacherActivityEvent {
  id: string
  action: string
  actorName: string
  occurredAt: string
  className?: string
  section?: string
  subjectName?: string
  relatedRecord: string
  summary?: string
}

// ---------------------------------------------------------------------------
// 8. Learning Materials (learning_materials)
// ---------------------------------------------------------------------------
export type LearningMaterialType = "pdf" | "video" | "link" | "note"

export interface LearningMaterial {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  section: string
  subjectId: string
  subjectName: string
  unit: string
  title: string
  description?: string
  type: LearningMaterialType
  fileUrl: string
  fileSizeLabel?: string
  isPublished: boolean
  allowDownload?: boolean
  uploadedAt: string
}

export interface UpdateLearningMaterialInput {
  unit: string
  title: string
  description?: string
  type: LearningMaterialType
  fileUrl?: string
  fileSizeLabel?: string
  isPublished?: boolean
  allowDownload?: boolean
}

export interface UpdateQuizInput {
  title: string
  description?: string
  durationMinutes: number
  scheduledAt: string
  closesAt: string
  status?: "draft" | "published" | "closed"
  questions?: Array<Omit<QuizQuestion, "id" | "quizId">>
}

export interface CreateLearningMaterialInput {
  classId: string
  className: string
  section: string
  subjectId: string
  subjectName: string
  unit: string
  title: string
  description?: string
  type: LearningMaterialType
  fileUrl: string
  fileSizeLabel?: string
  isPublished?: boolean
  allowDownload?: boolean
}

// ---------------------------------------------------------------------------
// 9. Quizzes (quizzes, quiz_questions, quiz_submissions)
// ---------------------------------------------------------------------------
export interface QuizQuestion {
  id: string
  quizId: string
  questionNumber: number
  prompt: string
  questionType: "mcq" | "true_false" | "short_answer"
  options?: string[]
  correctAnswer: string
  marks: number
  explanation?: string
}

export interface Quiz {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectName: string
  title: string
  description?: string
  durationMinutes: number
  totalMarks: number
  scheduledAt: string
  closesAt: string
  status: "draft" | "published" | "closed"
  questions: QuizQuestion[]
  attemptCount: number
  totalStudents: number
}

export interface QuizSubmission {
  id: string
  quizId: string
  studentId: string
  rollNo: string
  studentName: string
  startedAt: string
  submittedAt?: string
  score: number | null
  totalMarks: number
  status: "in_progress" | "submitted" | "graded"
  answers: Record<string, string>
  feedback?: string
}

export interface CreateQuizInput {
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectName: string
  title: string
  description?: string
  durationMinutes: number
  scheduledAt: string
  closesAt: string
  status?: "draft" | "published"
  questions: Array<Omit<QuizQuestion, "id" | "quizId">>
}

// ---------------------------------------------------------------------------
// 10. Exams, Invigilation Duties & Result Entries (exam_duties, results)
// ---------------------------------------------------------------------------
export interface ExamDuty {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  examName: string
  examDate: string
  session: "Morning" | "Afternoon"
  startTime: string
  endTime: string
  roomNo: string
  dutyRole: "Invigilator" | "Chief Invigilator" | "Squad" | "Evaluator"
  className?: string
  subjectName?: string
  status: "assigned" | "completed" | "excused"
  hallAttendance?: {
    registeredCount: number
    presentCount: number
    absentRollNos: string[]
    malpracticeCount: number
    malpracticeNotes?: string
    submittedAt: string
  }
}

export interface CampusDuty {
  id: string
  title: string
  category: "Assembly" | "Discipline" | "Club" | "Transport" | "Lab Supervision"
  schedule: string
  location: string
  assignedBy: string
  status: "active" | "completed"
}

export interface ExamScheduleItem {
  id: string
  examName: string
  examDate: string
  startTime: string
  endTime: string
  className: string
  section: string
  subjectCode: string
  subjectName: string
  maxMarks: number
  passingMarks: number
  roomNo: string
}

export interface ResultMarkRow {
  studentId: string
  rollNo: string
  studentName: string
  theoryMarks: number | null
  practicalMarks: number | null
  totalMarks: number | null
  grade?: string
  isAbsent?: boolean
  remarks?: string
}

export interface ResultEntry {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  examScheduleId?: string
  examName: string
  semester?: number
  classId: string
  className: string
  sectionId: string
  section: string
  subjectId: string
  subjectCode?: string
  subjectName: string
  maxTheoryMarks: number
  maxPracticalMarks: number
  maxTotalMarks: number
  entryStatus: ApprovalStatus
  publicationStatus: "draft" | "published" | "locked"
  submissionDeadline: string
  lastUpdatedAt: string
  submittedByUserId?: string
  submittedByName?: string
  reviewedByName?: string
  reviewerRemarks?: string
  rows: ResultMarkRow[]
}

export interface SaveResultMarksInput {
  resultEntryId: string
  rows: Array<{
    studentId: string
    theoryMarks: number | null
    practicalMarks: number | null
    isAbsent?: boolean
    remarks?: string
  }>
  entryStatus?: ApprovalStatus
}

// ---------------------------------------------------------------------------
// 11. Mentorship (teacher_mentorships)
// ---------------------------------------------------------------------------
export interface Mentee {
  id: string
  institutionId: string
  academicYearId: string
  mentorTeacherId: string
  studentId: string
  rollNo: string
  admissionNo: string
  fullName: string
  className: string
  section: string
  photoUrl?: string
  attendancePercent: number | null
  iaAverage: number
  iaTrend?: "up" | "down" | "stable"
  riskLevel: "on_track" | "watch" | "at_risk"
  guardianContact: GuardianContact
  lastSessionDate?: string
  notesSummary?: string
  confidentialNotes?: string
  escalated?: boolean
  escalationReason?: string
}

export interface MentoringSession {
  id: string
  menteeId: string
  studentId: string
  studentName: string
  mentorTeacherId: string
  sessionDate: string
  mode: "in_person" | "parent_call" | "online"
  topic: string
  observations: string
  actionItems: string[]
  followUpDate?: string
  status: "scheduled" | "completed" | "cancelled"
  isAcknowledged?: boolean
  acknowledgedAt?: string
  studentReflection?: string
}

export interface CreateMentoringSessionInput {
  menteeId: string
  sessionDate: string
  mode: "in_person" | "parent_call" | "online"
  topic: string
  observations: string
  actionItems: string[]
  followUpDate?: string
  status?: "scheduled" | "completed"
}

// ---------------------------------------------------------------------------
// 12. Teacher Logbook (teacher_logbooks)
// ---------------------------------------------------------------------------
export interface LogBookEntry {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  teacherName?: string
  date: string
  period: number
  classId: string
  className: string
  section: string
  subjectId: string
  subjectName: string
  unit: string
  topicCovered: string
  teachingMethod:
    | "Lecture"
    | "Lab Demo"
    | "Lab Demonstration"
    | "Interactive"
    | "Activity"
    | "Assessment"
  homeworkAssigned?: string
  remarks?: string
  syllabusProgressPercent: number
  status: ApprovalStatus
  verifiedBy?: string
  reviewerRemarks?: string
}

export interface StudentLogReview {
  id: string
  studentId: string
  rollNo: string
  studentName: string
  className: string
  section: string
  projectTitle: string
  weekLabel: string
  entryDate: string
  hoursLogged: number
  summary: string
  teacherRemarks?: string
  status: "pending" | "returned" | "approved" | "locked"
}

export interface CreateLogBookEntryInput {
  date: string
  period: number
  classId: string
  className: string
  section: string
  subjectId: string
  subjectName: string
  unit: string
  topicCovered: string
  teachingMethod: LogBookEntry["teachingMethod"]
  homeworkAssigned?: string
  remarks?: string
  syllabusProgressPercent: number
  status?: "draft" | "submitted"
}

// ---------------------------------------------------------------------------
// 13. Leave Requests (teacher_leave_requests & student leave approvals)
// ---------------------------------------------------------------------------
export interface TeacherLeaveRequest {
  id: string
  institutionId: string
  academicYearId: string
  teacherId: string
  teacherName: string
  leaveType:
    | "Casual Leave"
    | "Earned Leave"
    | "Sick Leave"
    | "On-Duty"
    | "Academic Leave"
  fromDate: string
  toDate: string
  daysCount: number
  reason: string
  substituteTeacherId?: string
  substituteTeacherName?: string
  handoverNotes?: string
  appliedAt: string
  status: ApprovalStatus
  reviewedBy?: string
  reviewerRemarks?: string
}

export interface CreateTeacherLeaveInput {
  leaveType: TeacherLeaveRequest["leaveType"]
  fromDate: string
  toDate: string
  daysCount: number
  reason: string
  substituteTeacherId?: string
  substituteTeacherName?: string
  handoverNotes?: string
}

export interface StudentLeaveRequest {
  id: string
  institutionId: string
  academicYearId: string
  studentId: string
  rollNo: string
  studentName: string
  className: string
  section: string
  leaveType: "Medical" | "Family" | "On-Duty" | "Co-Curricular"
  fromDate: string
  toDate: string
  daysCount: number
  reason: string
  guardianName: string
  guardianPhone: string
  attachmentUrl?: string
  appliedAt: string
  status: "pending" | "approved" | "rejected"
  reviewedBy?: string
  reviewerRemarks?: string
}

// ---------------------------------------------------------------------------
// 14. Notifications & Announcements
// ---------------------------------------------------------------------------
export interface NotificationItem {
  id: string
  institutionId: string
  title: string
  message: string
  category:
    | "attendance"
    | "assessment"
    | "leave"
    | "exam"
    | "announcement"
    | "system"
  createdAt: string
  isRead: boolean
  actionHref?: string
}

export interface Announcement {
  id: string
  institutionId: string
  academicYearId: string
  title: string
  content: string
  audience: "All Staff" | "Class Teachers" | "Class & Parents" | "Parents" | "Department"
  targetClasses?: string[]
  authorName: string
  authorRole: string
  publishedAt: string
  isPinned: boolean
  priority: "normal" | "important" | "urgent"
}

export interface CreateAnnouncementInput {
  title: string
  content: string
  audience: Announcement["audience"]
  targetClasses?: string[]
  targetStudentIds?: string[]
  priority?: Announcement["priority"]
  isPinned?: boolean
}

export type StandingTag =
  | "Good Standing"
  | "Academic Watch"
  | "Remedial Support"
  | "Parent Meeting"

export interface StudentStandingEntry {
  studentId: string
  standing: StandingTag
  remark?: string
  sectionName?: string
  updatedBy?: string
  updatedAt?: string
}

export interface DepartmentFacultyLoad {
  teacherId: string
  fullName: string
  designation: string
  subjects: string[]
  sectionsCount: number
  weeklyHours: number
  weeklyPeriods?: number
  syllabusAveragePercent: number
  attendanceAveragePercent: number | null
}

export interface FacultyTimetableEntry {
  slotId: string
  day: string
  period: number
  startTime: string
  endTime: string
  subjectCode: string
  subjectName: string
  className: string
  section: string
  roomNumber: string
  isCurrentPeriod?: boolean
  isSubstituted?: boolean
  substituteTeacherName?: string
}

export interface DepartmentFacultySchedule {
  teacherId: string
  fullName: string
  designation: string
  todaySlots: FacultyTimetableEntry[]
  currentSlot: FacultyTimetableEntry | null
  weeklyPeriods: number
  weeklyHours: number
  attendanceStatus: "Present" | "On Leave" | "Substituted" | "No Class"
  leaveReason?: string
}

export type FacultyAttendanceStatus = "present" | "absent" | "on_leave" | "half_day"

export interface FacultyAttendanceEntry {
  teacherId: string
  fullName: string
  designation: string
  department: string
  date: string
  status: FacultyAttendanceStatus
  scheduledPeriodsToday: number
  coveredBy?: string
  remarks?: string
}

// ---------------------------------------------------------------------------
// 15. Teacher Dashboard Aggregate
// ---------------------------------------------------------------------------
export interface TeacherDashboardData {
  profile: TeacherProfile
  kpis: {
    assignedClassesCount: number
    totalStudentsCount: number
    todayAttendancePercent: number
    pendingApprovalsCount: number
    pendingSubmissionsToGrade: number
    unreadNotificationsCount: number
  }
  todayTimetable: TimetableSlot[]
  classAllocations: ClassAllocation[]
  subjectAllocations: SubjectAllocation[]
  recentAttendance: AttendanceSession[]
  pendingStudentLeaves: StudentLeaveRequest[]
  upcomingExamDuties: ExamDuty[]
  announcements: Announcement[]
  notifications: NotificationItem[]
}

// ---------------------------------------------------------------------------
// 16. Section-Level Result Compilation, HoD Approval & Report Cards
// ---------------------------------------------------------------------------
export type SectionResultStatus =
  | "draft"
  | "submitted"
  | "returned"
  | "approved"
  | "published"
  | "locked"

export interface SectionSubjectStatus {
  subjectId: string
  subjectCode: string
  subjectName: string
  credits: number
  teacherName: string
  resultEntryId: string
  maxTheoryMarks: number
  maxPracticalMarks: number
  maxTotalMarks: number
  enteredCount: number
  totalStudents: number
  entryStatus: ApprovalStatus
  publicationStatus: "draft" | "published" | "locked"
  averageMarks: number | null
  passRate: number | null
  highestMarks: number | null
}

export interface SectionStudentSubjectMark {
  subjectId: string
  subjectCode: string
  subjectName: string
  credits: number
  theoryMarks: number | null
  practicalMarks: number | null
  maxTheoryMarks: number
  maxPracticalMarks: number
  totalMarks: number | null
  maxMarks: number
  percentage: number | null
  grade: string
  gradePoint: number
  isAbsent: boolean
  isPassed: boolean
  remarks?: string
}

export interface SectionStudentCompiledRow {
  studentId: string
  rollNo: string
  admissionNo: string
  fullName: string
  attendancePercent: number | null
  attendancePresentDays?: number
  attendanceTotalDays?: number
  subjectMarks: SectionStudentSubjectMark[]
  obtainedTotal: number
  maxTotal: number
  overallPercentage: number
  overallGrade: string
  sgpa: number
  resultStatus: "PASS" | "NEEDS_REVIEW" | "FAIL" | "INCOMPLETE"
  rank: number | null
  standingTag: StandingTag
  classTeacherRemark: string
}

export interface SectionResultAuditEntry {
  id: string
  timestamp: string
  actorId: string
  actorName: string
  actorRole: string
  action: string
  previousStatus?: string
  newStatus: string
  note?: string
}

export interface SectionExamOption {
  examScheduleId: string
  examName: string
  examType: string
  semester: number
  startDate: string
  endDate: string
  isSchedulePublished: boolean
}

export interface SectionResultCompilation {
  key: string
  institutionId: string
  academicYearId: string
  academicYearName: string
  examScheduleId: string
  examName: string
  examType: string
  semester: number
  classId: string
  className: string
  sectionId: string
  section: string
  status: SectionResultStatus
  overallNote?: string
  hodRemarks?: string
  submittedAt?: string
  submittedBy?: string
  submittedByUserId?: string
  reviewedAt?: string
  reviewedBy?: string
  publishedAt?: string
  publishedBy?: string
  lockedAt?: string
  subjects: SectionSubjectStatus[]
  students: SectionStudentCompiledRow[]
  summary: {
    totalStudents: number
    evaluatedStudents: number
    passedStudents: number
    failedStudents: number
    incompleteStudents: number
    passRate: number
    partialPassRate?: number
    isPartialCompilation?: boolean
    classAveragePercent: number
    subjectsReadyCount: number
    totalSubjectsCount: number
  }
  auditLog: SectionResultAuditEntry[]
}

export interface StudentReportCard {
  id: string
  examScheduleId: string
  examName: string
  examType: string
  academicYearName: string
  className: string
  section: string
  semester: number
  status: "published" | "locked"
  publishedAt: string
  student: {
    id: string
    fullName: string
    rollNumber: string
    admissionNumber: string
  }
  attendance: {
    presentDays: number
    totalDays: number
    percentage: number | null
  }
  subjects: SectionStudentSubjectMark[]
  totals: {
    obtainedMarks: number
    maxMarks: number
    percentage: number
    overallGrade: string
    sgpa: number
    resultStatus: "PASS" | "NEEDS_REVIEW" | "FAIL" | "INCOMPLETE"
    rank: number | null
    sectionSize: number
  }
  standingTag: StandingTag
  classTeacherRemark: string
  classTeacherName: string
  hodName: string
  hodRemarks?: string
}


