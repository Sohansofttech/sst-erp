"use server"

import { AsyncLocalStorage } from "async_hooks"
import crypto from "node:crypto"

function deterministicApprovalUuid(prefix: string, rawId: string): string {
  const hash = crypto.createHash("sha256").update(`${prefix}:${rawId}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x40
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}
import type {
  AcademicYear,
  ApprovalStatus,
  DayOfWeek,
  Institution,
  TenantContext,
} from "@/types/common"
import type {
  Announcement,
  Assignment,
  AssignmentSubmission,
  AttendanceAuditEntry,
  AttendanceRecord,
  AttendanceSession,
  AttendanceStatus,
  CampusDuty,
  ClassAllocation,
  ClassTeacherDailyAttendanceReport,
  CreateAnnouncementInput,
  CreateAssignmentInput,
  UpdateAssignmentInput,
  CreateInternalAssessmentInput,
  UpdateInternalAssessmentInput,
  CreateLearningMaterialInput,
  UpdateLearningMaterialInput,
  CreateLogBookEntryInput,
  CreateMentoringSessionInput,
  CreateQuizInput,
  UpdateQuizInput,
  CreateTeacherLeaveInput,
  DailyPeriodAttendanceColumn,
  DailyStudentAttendanceCell,
  DailyStudentAttendanceRow,
  DepartmentFacultyLoad,
  DepartmentFacultySchedule,
  ExamDuty,
  ExamScheduleItem,
  FacultyAttendanceEntry,
  FacultyAttendanceStatus,
  FacultyTimetableEntry,
  FinalDayAttendanceStatus,
  GuardianContact,
  InternalAssessment,
  LearningMaterial,
  LearningMaterialType,
  LogBookEntry,
  Mentee,
  MentoringSession,
  NotificationItem,
  Quiz,
  QuizQuestion,
  QuizSubmission,
  ResultEntry,
  ResultMarkRow,
  SaveIAMarksInput,
  SaveResultMarksInput,
  SectionExamOption,
  SectionResultAuditEntry,
  SectionResultCompilation,
  SectionResultStatus,
  StandingTag,
  StudentLeaveRequest,
  StudentLogReview,
  StudentRosterItem,
  StudentStandingEntry,
  SubjectAllocation,
  SubmitAttendanceInput,
  TeacherAcademicResponsibility,
  TeacherOwnPresence,
  TeacherDashboardData,
  TeacherActivityEvent,
  TeacherLeaveRequest,
  TeacherProfile,
  UploadTeacherDocumentInput,
  TimetableDay,
  TimetableSlot,
} from "@/types/teacher"
import { FEE_REPORTING_TIMEZONE, getReportingDateString } from "@/lib/fees/day-boundary"
import { prisma } from "@/lib/prisma"
import {
  getTeacherSession,
  getTeacherSessionToken,
  invalidateTeacherSessionCache,
  verifyTeacherSession,
  TeacherAuthError,
  resolveInstitution as resolveDbInstitution,
} from "@/lib/auth/teacher-session"
import { getSession } from "@/lib/auth/session"
import {
  doesNotificationMatchTeacherRole,
  isTeacherBellExcludedNotification,
} from "@/lib/notifications/teacher-role-filter"
import type { TeacherRole } from "@/lib/auth/roles"
import { calculateAttendance, RawAttendanceRecord } from "@/lib/services/attendance-calculator"
import { loadInstitutionCalendarExclusions } from "@/lib/services/attendance-calendar-context"
import { isSchoolInstitutionId } from "@/lib/security/school-gate"
import { filterVisiblePlatformAnnouncements, notifyStudentAndParents, sendNotification } from "@/lib/services/notification.service"
import { recordAudit } from "@/lib/services/audit.service"
import {
  compileSectionResultData,
  makeSectionResultKey,
  normalizeSectionStatus,
  parseSectionResultKey,
  reconcileRegisterStatuses,
} from "@/lib/services/section-results.service"
import { after } from "next/server"
import { getTeacherAssignedDivisions } from "@/lib/auth/teacher-divisions"
import { invalidateTeacherLayoutCache } from "@/lib/cache/layout-cache"
import { setBoundedMap } from "@/lib/cache/bounded-cache"
import { computeWeeklyTeachingHours, parseTimeToMinutes } from "@/lib/time-utils"

function runInBackground(label: string, fn: () => Promise<unknown>): void {
  const exec = () => {
    Promise.resolve()
      .then(() => fn())
      .catch((err) => console.warn(`[${label}] background error:`, err))
  }
  try {
    after(exec)
  } catch {
    exec()
  }
}

// ---------------------------------------------------------------------------
// Multi-tenant Active Teacher Resolution (with strict authentication & tenant isolation)
// ---------------------------------------------------------------------------
export interface ResolvedTeacher {
  teacher: any
  user: any
  institutionId: string
  activeRole?: TeacherRole
  availableRoles?: TeacherRole[]
  homeroomClass?: string
  department?: string
  isAdmin?: boolean
}

const teacherCache = new Map<string, { data: ResolvedTeacher; timestamp: number }>()
const inFlightResolutions = new Map<string, Promise<ResolvedTeacher>>()
const ayMetaCache = new Map<string, { id: string; name: string; startDate: Date; endDate: Date; timestamp: number }>()

const SERVICE_CACHE_TTL_MS = 45_000
const teacherSlotsCache = new Map<string, { data: any[]; timestamp: number }>()
const classAllocCache = new Map<string, { data: ClassAllocation[]; timestamp: number }>()
const inFlightClassAlloc = new Map<string, Promise<ClassAllocation[]>>()
const timetableCache = new Map<string, { data: TimetableSlot[]; timestamp: number }>()
const assessmentsCache = new Map<string, { data: InternalAssessment[]; timestamp: number }>()
const inFlightAssessments = new Map<string, Promise<InternalAssessment[]>>()
const assignmentsCache = new Map<string, { data: Assignment[]; timestamp: number }>()
const inFlightAssignments = new Map<string, Promise<Assignment[]>>()
const quizzesCache = new Map<string, { data: Quiz[]; timestamp: number }>()
const inFlightQuizzes = new Map<string, Promise<Quiz[]>>()
const resultsCache = new Map<string, { data: ResultEntry[]; timestamp: number }>()
const inFlightResults = new Map<string, Promise<ResultEntry[]>>()
const menteesCache = new Map<string, { data: Mentee[]; timestamp: number }>()
const studentLeavesCache = new Map<string, { data: StudentLeaveRequest[]; timestamp: number }>()
const teacherLeavesCache = new Map<string, { data: TeacherLeaveRequest[]; timestamp: number }>()
const lmsCache = new Map<string, { data: LearningMaterial[]; timestamp: number }>()
const deptFacultyCache = new Map<string, { data: any; timestamp: number }>()

function clearCacheForInst(cache: Map<string, any>, institutionId?: string): void {
  if (!institutionId) {
    cache.clear()
    return
  }
  const prefix = `${institutionId}|`
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key)
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(val?: string | null): val is string {
  return typeof val === "string" && UUID_REGEX.test(val)
}

interface TeacherRequestScope {
  resolved: ResolvedTeacher
  slug?: string
  currentAY?: { id: string; name: string; startDate: Date; endDate: Date } | null
  teacherSlots?: any[]
  resolvedSectionId?: string
  sectionRosters?: Map<string, StudentRosterItem[]>
  sectionAttendancePool?: {
    pairs: Set<string>
    students: Array<{
      id: string
      rollNumber: string
      admissionNumber: string
      firstName: string
      lastName: string
      currentSemester: number | null
      currentSection: string | null
    }>
    records: Array<{
      studentId: string
      status: string
      date: Date
      subjectId: string
    }>
  }
  sectionAttendancePoolPromise?: Promise<{
    pairs: Set<string>
    students: Array<{
      id: string
      rollNumber: string
      admissionNumber: string
      firstName: string
      lastName: string
      currentSemester: number | null
      currentSection: string | null
    }>
    records: Array<{
      studentId: string
      status: string
      date: Date
      subjectId: string
    }>
  }>
}
const activeTeacherScope = new AsyncLocalStorage<TeacherRequestScope>()

function matchesActiveTeacherScope(
  scoped: TeacherRequestScope | undefined,
  resolvedTeacherId?: string,
  resolvedInstId?: string,
  resolvedSlug?: string
): scoped is TeacherRequestScope {
  if (!scoped) return false
  if (resolvedTeacherId && resolvedTeacherId !== scoped.resolved.teacher?.id) return false
  if (resolvedInstId && resolvedInstId !== scoped.resolved.institutionId) return false
  if (resolvedSlug) {
    const reqSlug = resolvedSlug.toLowerCase()
    const scopedSlug = scoped.slug?.toLowerCase()
    const scopedInstId = scoped.resolved.institutionId?.toLowerCase()
    if (reqSlug !== scopedSlug && reqSlug !== scopedInstId) return false
  }
  return true
}

export async function resolveActiveTeacher(
  teacherId?: string | any,
  institutionId?: string | any,
  slug?: string | any
): Promise<ResolvedTeacher> {
  let resolvedTeacherId: string | undefined = undefined
  let resolvedInstId: string | undefined = undefined
  let resolvedSlug: string | undefined = undefined

  if (typeof teacherId === "object" && teacherId !== null) {
    if (typeof teacherId.teacherId === "string") resolvedTeacherId = teacherId.teacherId.trim()
    if (typeof teacherId.institutionId === "string") resolvedInstId = teacherId.institutionId.trim()
    if (typeof teacherId.slug === "string") resolvedSlug = teacherId.slug.trim()
  } else if (typeof teacherId === "string" && teacherId.trim().length > 0) {
    resolvedTeacherId = teacherId.trim()
  }

  if (typeof institutionId === "string" && institutionId.trim().length > 0) {
    resolvedInstId = institutionId.trim()
  }

  if (typeof slug === "string" && slug.trim().length > 0) {
    resolvedSlug = slug.trim()
  }

  const scoped = activeTeacherScope.getStore()
  if (matchesActiveTeacherScope(scoped, resolvedTeacherId, resolvedInstId, resolvedSlug)) {
    return scoped.resolved
  }

  // 1. Resolve active session from teacher cookie or general ERP session
  let session = null
  let erpSession = null

  // If a slug was passed, attempt to get teacher session for this campus slug
  if (resolvedSlug) {
    try {
      session = await getTeacherSession(resolvedSlug)
    } catch (err) {
      console.warn("[resolveActiveTeacher] getTeacherSession slug error:", err)
    }
  }

  // If no session resolved yet, check teacher session token
  if (!session) {
    try {
      const teacherToken = await getTeacherSessionToken()
      if (teacherToken) {
        const payload = await verifyTeacherSession(teacherToken, { skipOperationalCheck: true })
        if (payload?.institutionSlug) {
          session = await getTeacherSession(payload.institutionSlug)
        } else if (payload?.institutionId) {
          const inst = await resolveDbInstitution(payload.institutionId)
          if (inst) {
            session = await getTeacherSession(inst.slug || inst.code || inst.id)
          }
        }
      }
    } catch (err) {
      console.warn("[resolveActiveTeacher] teacherToken verification error:", err)
    }
  }

  // If still no teacher session, check general ERP session
  if (!session) {
    try {
      erpSession = await getSession()
      if (erpSession && (erpSession.role === "TEACHER" || erpSession.role === "ADMIN" || erpSession.role === "SUPER_ADMIN")) {
        if (erpSession.institutionId) {
          const inst = await resolveDbInstitution(erpSession.institutionId)
          if (inst) {
            session = await getTeacherSession(inst.slug || inst.code || inst.id)
          }
        }
      }
    } catch (err) {
      console.warn("[resolveActiveTeacher] erpSession check error:", err)
    }
  }

  // 2. Reject unauthenticated requests immediately - NO DB or mock fallbacks!
  if (!session && !erpSession) {
    throw new TeacherAuthError(
      "Authentication required: No active faculty session.",
      "UNAUTHENTICATED",
      401
    )
  }

  let effectiveInstId = session ? session.institution.id : erpSession!.institutionId!
  let effectiveUser = session ? session.user : null
  let effectiveTeacher = session ? session.teacher : null

  // Admin acting in teacher context
  if (!effectiveTeacher && erpSession && (erpSession.role === "ADMIN" || erpSession.role === "SUPER_ADMIN")) {
    const isSuperAdmin = erpSession.role === "SUPER_ADMIN"
    const targetInstId = (isSuperAdmin && resolvedInstId) ? resolvedInstId : effectiveInstId
    if (resolvedTeacherId) {
      const dbTeacher = await prisma.teachers.findFirst({
        where: {
          id: resolvedTeacherId,
          ...(targetInstId ? { institutionId: targetInstId } : {}),
        },
        include: { user: true, institution: true },
      })
      if (!dbTeacher) {
        throw new TeacherAuthError("Teacher not found in this institution.", "TEACHER_RECORD_NOT_FOUND", 404)
      }
      effectiveTeacher = dbTeacher
      effectiveUser = dbTeacher.user ?? (dbTeacher as any).users
      effectiveInstId = dbTeacher.institutionId
    }
  }

  if (!effectiveTeacher) {
    throw new TeacherAuthError(
      "Authentication required: No active faculty session.",
      "UNAUTHENTICATED",
      401
    )
  }

  // 3. Multi-institution boundary verification (Tenant Isolation)
  const isSuperAdmin = erpSession?.role === "SUPER_ADMIN"
  if (!isSuperAdmin) {
    if (resolvedInstId && resolvedInstId !== effectiveInstId) {
      throw new TeacherAuthError(
        "Tenant violation: You do not have permission to access another institution's data.",
        "TENANT_MISMATCH",
        403
      )
    }

    if (resolvedSlug) {
      const inst = session?.institution
      const expectedSlug = (inst?.slug || inst?.code || "").toLowerCase()
      if (expectedSlug && resolvedSlug.toLowerCase() !== expectedSlug && resolvedSlug.toLowerCase() !== inst?.id.toLowerCase()) {
        throw new TeacherAuthError(
          "Tenant violation: Campus slug does not match your institution.",
          "TENANT_MISMATCH",
          403
        )
      }
    }
  }

  // 4. Verify teacherId against authenticated user
  if (resolvedTeacherId) {
    if (!isSuperAdmin && erpSession?.role !== "ADMIN") {
      if (effectiveTeacher.id !== resolvedTeacherId) {
        throw new TeacherAuthError(
          "Forbidden: Cannot access another teacher's data.",
          "FORBIDDEN",
          403
        )
      }
    }
  }

  const isAdmin = isSuperAdmin || erpSession?.role === "ADMIN"

  return {
    teacher: effectiveTeacher,
    user: effectiveUser,
    institutionId: effectiveInstId,
    activeRole: session?.activeRole || ((erpSession?.role as any) === "HOD" ? "hod" : "teacher"),
    availableRoles: session?.availableRoles || (isAdmin ? ["teacher", "class_teacher", "hod"] : ["teacher"]),
    homeroomClass: session?.profile?.classTeacherOf,
    department: session?.profile?.departmentName || effectiveTeacher.department,
    isAdmin,
  }
}

/**
 * TSEC-01: Action-level role capability check. Denies execution if teacher lacks required role.
 */
function requireTeacherRole(
  resolved: ResolvedTeacher,
  allowedRoles: TeacherRole[],
  actionName: string
) {
  if (resolved.isAdmin) return
  if (resolved.activeRole && allowedRoles.includes(resolved.activeRole)) return
  if (resolved.availableRoles && resolved.availableRoles.some((r) => allowedRoles.includes(r))) return
  throw new TeacherAuthError(
    `Forbidden: '${actionName}' requires one of [${allowedRoles.join(", ")}] roles. Active role: '${resolved.activeRole || "unknown"}'.`,
    "FORBIDDEN",
    403
  )
}

/**
 * TSEC-03 & TSEC-06: Verifies teacher allocation to a section (homeroom, timetable, or HoD/Admin).
 */
export async function checkTeacherSectionAllocation(
  resolved: ResolvedTeacher,
  sectionId: string
): Promise<boolean> {
  if (resolved.isAdmin) return true
  if (
    resolved.activeRole === "hod" ||
    (!resolved.activeRole && resolved.availableRoles?.includes("hod"))
  ) {
    return true
  }

  const { semester, section } = parseSectionId(sectionId)

  // 1. Check homeroom assignment
  if (resolved.homeroomClass) {
    const homeroomClean = resolved.homeroomClass.toLowerCase().replace(/[^a-z0-9]/g, "")
    const targetClean = sectionId.toLowerCase().replace(/[^a-z0-9]/g, "")
    const sectionLetterClean = section.toLowerCase().trim()
    if (
      homeroomClean.includes(targetClean) ||
      targetClean.includes(homeroomClean) ||
      homeroomClean.endsWith(sectionLetterClean)
    ) {
      return true
    }
  }

  // 2. Check timetable slots for this section
  try {
    const slot = await prisma.timetable_slots.findFirst({
      where: {
        institutionId: resolved.institutionId,
        teacherId: resolved.teacher.id,
        semester,
        section: { equals: section, mode: "insensitive" },
      },
      select: { id: true },
    })
    if (slot) return true
  } catch (err) {
    console.warn("[checkTeacherSectionAllocation] slot check error:", err)
  }

  // 3. Check Section table classTeacherStaffId
  if (isUuid(resolved.institutionId) && isUuid(resolved.teacher.id)) {
    try {
      const secRecord = await prisma.$queryRaw<any[]>`
        SELECT s.id
        FROM "Section" s
        WHERE s."institutionId" = ${resolved.institutionId}::uuid
          AND s."classTeacherStaffId" = ${resolved.teacher.id}::uuid
          AND LOWER(s.name) = LOWER(${section})
        LIMIT 1
      `
      if (secRecord && secRecord.length > 0) return true
    } catch {}
  }

  // 4. Class Teacher fallback when "Section" metadata table is unpopulated
  if (resolved.activeRole === "class_teacher" || resolved.availableRoles?.includes("class_teacher")) {
    try {
      const stExists = await prisma.students.findFirst({
        where: {
          institutionId: resolved.institutionId,
          currentSemester: semester,
          currentSection: { equals: section, mode: "insensitive" },
          status: "ACTIVE",
        },
        select: { id: true },
      })
      if (stExists) return true
    } catch {}
  }

  return false
}

/**
 * TSEC-11 & TSEC-12: Verifies teacher allocation to a subject (timetable slot or HoD/Admin).
 */
export async function checkTeacherSubjectAllocation(
  resolved: ResolvedTeacher,
  subjectId: string
): Promise<boolean> {
  if (resolved.isAdmin) return true
  if (resolved.activeRole === "hod" || resolved.availableRoles?.includes("hod")) return true

  try {
    const slot = await prisma.timetable_slots.findFirst({
      where: {
        institutionId: resolved.institutionId,
        teacherId: resolved.teacher.id,
        subjectId,
      },
      select: { id: true },
    })
    return Boolean(slot)
  } catch (err) {
    console.warn("[checkTeacherSubjectAllocation] DB error:", err)
    return false
  }
}

async function ensureActiveEnrollmentsForStudents(
  txOrDb: any,
  institutionId: string,
  studentIds: string[],
  opts?: { subjectId?: string; semester?: number; section?: string; academicYearId?: string }
): Promise<Map<string, string>> {
  const enrollmentMap = new Map<string, string>()
  if (studentIds.length === 0) return enrollmentMap

  const existing = await txOrDb.enrollments.findMany({
    where: { institutionId, studentId: { in: studentIds } },
    select: { id: true, studentId: true, status: true },
    orderBy: { enrolledDate: "desc" },
  })
  for (const e of existing as any[]) {
    if (e.status === "ACTIVE" || !enrollmentMap.has(e.studentId)) {
      enrollmentMap.set(e.studentId, e.id)
    }
  }

  const missingIds = studentIds.filter((id) => !enrollmentMap.has(id))
  if (missingIds.length === 0) return enrollmentMap

  const [students, subject, currentAY] = await Promise.all([
    txOrDb.students.findMany({
      where: { institutionId, id: { in: missingIds }, status: "ACTIVE" },
      select: { id: true, currentSemester: true, currentSection: true },
    }),
    opts?.subjectId
      ? txOrDb.subjects.findFirst({
          where: { id: opts.subjectId, institutionId },
          select: { courseId: true },
        })
      : Promise.resolve(null),
    opts?.academicYearId
      ? Promise.resolve({ id: opts.academicYearId })
      : getScopedCurrentAcademicYear(institutionId),
  ])

  const courseId = subject?.courseId ?? null
  const academicYearId = opts?.academicYearId || currentAY?.id
  if (!academicYearId || !isUuid(academicYearId) && !students.length) return enrollmentMap

  const toCreate = (students as any[]).map((st) => ({
    id: crypto.randomUUID(),
    institutionId,
    studentId: st.id,
    academicYearId,
    ...(courseId ? { courseId } : {}),
    semester: Number(st.currentSemester ?? opts?.semester ?? 1),
    section: String(st.currentSection || opts?.section || "A"),
    status: "ACTIVE",
  }))

  if (toCreate.length > 0) {
    await txOrDb.enrollments.createMany({
      data: toCreate,
      skipDuplicates: true,
    })
    for (const row of toCreate) {
      enrollmentMap.set(row.studentId, row.id)
    }
  }
  return enrollmentMap
}

function cleanSectionCode(section: string | null | undefined): string {
  const cleaned = String(section || "A")
    .replace(/^section\s*[-_:]?\s*/i, "")
    .trim()
    .toUpperCase()
  return cleaned || "A"
}

function formatSectionIdentifiers(semester: number, section: string): {
  grade: string
  classId: string
  className: string
  sectionId: string
  cleanSection: string
} {
  const cleanSection = cleanSectionCode(section)
  if (semester === 1) {
    return {
      grade: "10",
      classId: "cls-10",
      className: "Class 10",
      sectionId: `sec-10${cleanSection.toLowerCase()}`,
      cleanSection,
    }
  }
  if (semester === 2) {
    return {
      grade: "11",
      classId: "cls-11",
      className: "Class 11",
      sectionId: `sec-11${cleanSection.toLowerCase()}`,
      cleanSection,
    }
  }
  return {
    grade: `${semester}`,
    classId: `cls-sem${semester}`,
    className: `Sem ${semester}`,
    sectionId: `sec-sem${semester}${cleanSection.toLowerCase()}`,
    cleanSection,
  }
}

function parseSectionId(sectionId: string): { semester: number; section: string; grade: string } {
  const lower = String(sectionId || "").toLowerCase().trim()
  let semester = 1
  let grade = "10"
  let section = "A"

  const explicitSemMatch = lower.match(/sem(?:ester)?[-_\s]*(\d+)/i)
  if (explicitSemMatch) {
    semester = Math.max(1, Number(explicitSemMatch[1]))
    grade = semester === 1 ? "10" : semester === 2 ? "11" : String(semester)
  } else if (lower.includes("11") || lower.includes("grade-11") || /\bii\s*puc\b|\b2nd\s*puc\b/i.test(lower)) {
    semester = 2
    grade = "11"
  } else {
    const shortSemMatch = lower.match(/^sec[-_]?(\d+)(?:section\s*)?([a-z])$/)
    if (shortSemMatch && shortSemMatch[1] !== "10" && shortSemMatch[1] !== "11") {
      semester = Math.max(1, Number(shortSemMatch[1]))
      grade = String(semester)
    } else {
      semester = 1
      grade = "10"
    }
  }

  const secSuffixMatch = lower.match(/(?:section\s*|[-_\s0-9])([a-z])$/) || lower.match(/^([a-z])$/)
  if (secSuffixMatch) {
    section = secSuffixMatch[1].toUpperCase()
  } else if (lower.includes("-b") || lower.includes("_b")) {
    section = "B"
  } else if (lower.includes("-c") || lower.includes("_c")) {
    section = "C"
  } else {
    section = "A"
  }

  return { semester, section, grade }
}

async function resolveDbClassNameForSection(
  institutionId: string,
  semester: number,
  section: string,
  fallbackClassName: string
): Promise<string> {
  if (!isUuid(institutionId)) return fallbackClassName
  const cleanSec = cleanSectionCode(section)
  try {
    const rows = await prisma.$queryRaw<Array<{ class_name: string | null; section_name: string | null }>>`
      SELECT c.name AS class_name, s.name AS section_name
      FROM "Section" s
      JOIN "Class" c ON c.id = s."classId"
      WHERE s."institutionId" = ${institutionId}::uuid
        AND s.status = 'ACTIVE'
        AND (c.semester = ${semester} OR c.semester IS NULL)
      ORDER BY c.semester ASC NULLS LAST
    `
    for (const r of rows) {
      if (cleanSectionCode(r.section_name) === cleanSec && r.class_name) {
        return r.class_name
      }
    }
    if (rows[0]?.class_name) return rows[0].class_name
  } catch {}
  return fallbackClassName
}

function isGenericPlaceholderClassName(name: string | null | undefined): boolean {
  const n = String(name || "").trim().toLowerCase()
  return !n || n === "class 10" || n === "class 11" || n === "class" || /^sem\s*\d+$/.test(n)
}

async function resolveDbClassNamesMap(institutionId: string): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  if (!isUuid(institutionId)) return map
  try {
    const rows = await prisma.$queryRaw<Array<{ class_name: string | null; section_name: string | null; semester: number | null }>>`
      SELECT c.name AS class_name, s.name AS section_name, c.semester
      FROM "Section" s
      JOIN "Class" c ON c.id = s."classId"
      WHERE s."institutionId" = ${institutionId}::uuid
        AND s.status = 'ACTIVE'
      ORDER BY c.semester ASC NULLS LAST, c.name ASC
    `
    for (const r of rows) {
      if (!r.class_name) continue
      const secKey = cleanSectionCode(r.section_name)
      const inferredSem =
        r.semester != null
          ? Number(r.semester)
          : /^(2nd|ii\b|second|class\s*11)/i.test(r.class_name)
            ? 2
            : /^(1st|i\b|first|class\s*10)/i.test(r.class_name)
              ? 1
              : null

      if (inferredSem != null) {
        if (!map.has(`${inferredSem}::${secKey}`)) {
          map.set(`${inferredSem}::${secKey}`, r.class_name)
        }
        if (!map.has(`${inferredSem}::*`)) {
          map.set(`${inferredSem}::*`, r.class_name)
        }
      }

      if (r.semester == null) {
        if (!map.has(`any::${secKey}`)) {
          map.set(`any::${secKey}`, r.class_name)
        }
        if (!map.has("any::*")) {
          map.set("any::*", r.class_name)
        }
      }
    }
  } catch {}
  return map
}

function lookupDbClassName(
  map: Map<string, string>,
  semester: number | null | undefined,
  section: string | null | undefined,
  fallback: string
): string {
  const semKey = semester != null ? String(semester) : "any"
  const secKey = cleanSectionCode(section)
  return (
    map.get(`${semKey}::${secKey}`) ||
    map.get(`any::${secKey}`) ||
    map.get(`${semKey}::*`) ||
    map.get("any::*") ||
    fallback
  )
}

/**
 * Resolves HoD recipient user IDs across both Department.hodStaffId (linked to teachers/staff)
 * and teachers.designation containing "HoD" / "Head of Department".
 */
async function resolveHodRecipientUserIds(
  institutionId: string,
  departmentName?: string | null,
  excludeUserId?: string
): Promise<string[]> {
  if (!isUuid(institutionId)) return []
  const deptNorm = String(departmentName || "").trim().toLowerCase()

  const [depts, hodTeachers] = await Promise.all([
    prisma.department
      .findMany({
        where: { institutionId },
        select: { name: true, code: true, hodStaffId: true },
      })
      .catch(() => []),
    prisma.teachers
      .findMany({
        where: {
          institutionId,
          OR: [
            { designation: { contains: "HoD", mode: "insensitive" } },
            { designation: { contains: "Head of Department", mode: "insensitive" } },
          ],
        },
        select: { userId: true, department: true },
      })
      .catch(() => []),
  ])

  const allStaffHodIds = Array.from(
    new Set(
      (depts as any[])
        .map((d) => String(d.hodStaffId || "").trim())
        .filter(Boolean)
    )
  )
  const matchedDeptStaffHodIds = deptNorm
    ? Array.from(
        new Set(
          (depts as any[])
            .filter((d) => {
              const name = String(d.name || "").trim().toLowerCase()
              const code = String(d.code || "").trim().toLowerCase()
              return d.hodStaffId && (name === deptNorm || code === deptNorm)
            })
            .map((d) => String(d.hodStaffId))
        )
      )
    : []

  const staffIdsToResolve =
    matchedDeptStaffHodIds.length > 0 ? matchedDeptStaffHodIds : allStaffHodIds

  const [linkedTeachers, linkedStaff] =
    staffIdsToResolve.length > 0
      ? await Promise.all([
          prisma.teachers
            .findMany({
              where: { institutionId, id: { in: staffIdsToResolve } },
              select: { userId: true },
            })
            .catch(() => []),
          prisma.staff
            .findMany({
              where: { institutionId, id: { in: staffIdsToResolve } },
              select: { userId: true },
            })
            .catch(() => []),
        ])
      : [[], []]

  const deptMatchedTeacherUids = deptNorm
    ? (hodTeachers as any[])
        .filter((h) => String(h.department || "").trim().toLowerCase() === deptNorm)
        .map((h) => String(h.userId || ""))
    : []
  const allDesignationUids = (hodTeachers as any[]).map((h) => String(h.userId || ""))

  const rawIds = [
    ...(linkedTeachers as any[]).map((t) => String(t.userId || "")),
    ...(linkedStaff as any[]).map((s) => String(s.userId || "")),
    ...(deptMatchedTeacherUids.length > 0 ? deptMatchedTeacherUids : allDesignationUids),
  ].filter((uid) => uid.length > 0 && uid !== excludeUserId)

  return Array.from(new Set(rawIds))
}

// ---------------------------------------------------------------------------
// Simulated latency & in-memory session store
// ---------------------------------------------------------------------------
const SIMULATED_DELAY_MS = 0

function delay(ms = SIMULATED_DELAY_MS): Promise<void> {
  return Promise.resolve()
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

async function getScopedCurrentAcademicYear(institutionId: string): Promise<{
  id: string
  name: string
  startDate: Date
  endDate: Date
}> {
  const scoped = activeTeacherScope.getStore()
  if (scoped?.currentAY && scoped.resolved.institutionId === institutionId) {
    return scoped.currentAY
  }

  const cached = ayMetaCache.get(institutionId)
  if (cached && Date.now() - cached.timestamp < 300_000) {
    if (scoped && scoped.resolved.institutionId === institutionId) {
      scoped.currentAY = cached
    }
    return cached
  }

  try {
    const cur =
      (await prisma.academic_years.findFirst({
        where: { institutionId, isCurrent: true },
        orderBy: { startDate: "desc" },
        select: { id: true, name: true, startDate: true, endDate: true },
      })) ??
      (await prisma.academic_years.findFirst({
        where: { institutionId },
        orderBy: { startDate: "desc" },
        select: { id: true, name: true, startDate: true, endDate: true },
      }))
    if (cur) {
      const entry = {
        id: cur.id,
        name: cur.name,
        startDate: cur.startDate,
        endDate: cur.endDate,
        timestamp: Date.now(),
      }
      setBoundedMap(ayMetaCache, institutionId, entry, 500, (v, now) => now - v.timestamp >= 300_000)
      if (scoped && scoped.resolved.institutionId === institutionId) {
        scoped.currentAY = entry
      }
      return entry
    }
  } catch {}

  const fallbackEnd = new Date()
  const fallbackStart = new Date(Date.now() - 180 * 86400 * 1000)
  return {
    id: "active-academic-year",
    name: "Current Academic Year",
    startDate: fallbackStart,
    endDate: fallbackEnd,
  }
}

async function resolveCurrentAcademicYearId(institutionId: string): Promise<string> {
  const ay = await getScopedCurrentAcademicYear(institutionId)
  return ay.id
}

// In-flight promise cache to prevent race conditions in concurrent calls
const teacherSlotsPromiseCache = new Map<string, Promise<any[]>>()

async function getScopedTeacherSlots(teacherId: string, institutionId: string): Promise<any[]> {
  const scoped = activeTeacherScope.getStore()
  const cacheKey = `${teacherId}|${institutionId}`
  
  // Check if already cached in scope
  if (
    scoped?.teacherSlots &&
    scoped.resolved.teacher?.id === teacherId &&
    scoped.resolved.institutionId === institutionId
  ) {
    return scoped.teacherSlots
  }

  const cached = teacherSlotsCache.get(`${institutionId}|${teacherId}`)
  if (cached && Date.now() - cached.timestamp < SERVICE_CACHE_TTL_MS) {
    if (
      scoped &&
      scoped.resolved.teacher?.id === teacherId &&
      scoped.resolved.institutionId === institutionId
    ) {
      scoped.teacherSlots = cached.data
    }
    return cached.data
  }

  // Check if there's an in-flight request for this teacher/institution
  const existingPromise = teacherSlotsPromiseCache.get(cacheKey)
  if (existingPromise) {
    return existingPromise
  }

  // Fetch slots + subject + course in a single roundtrip
  const fetchPromise = (async () => {
    const teacherRecord = await prisma.teachers.findFirst({
      where: { id: teacherId, institutionId },
      select: { userId: true },
    }).catch(() => null)
    const linkedStaff = teacherRecord?.userId
      ? await prisma.staff.findFirst({
          where: { institutionId, userId: teacherRecord.userId },
          select: { id: true },
        }).catch(() => null)
      : null
    const slotWhere = {
      institutionId,
      OR: [{ teacherId }, ...(linkedStaff?.id ? [{ staffId: linkedStaff.id }] : [])],
    }
    const baseSlotIncludes = {
      subject: {
        include: {
          course: { select: { id: true, name: true } },
        },
      },
      sectionRel: {
        select: { id: true, name: true, classId: true, class: { select: { name: true } } },
      },
    }
    const minimalSlotIncludes = {
      subject: {
        include: {
          course: { select: { id: true, name: true } },
        },
      },
    }
    const isSchool = await isSchoolInstitutionId(institutionId)
    let slots: any[]
    if (!isUuid(institutionId)) {
      slots = await prisma.timetable_slots.findMany({
        where: slotWhere,
        include: minimalSlotIncludes,
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      })
    } else if (!isSchool) {
      slots = await prisma.timetable_slots.findMany({
        where: slotWhere,
        include: baseSlotIncludes,
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      }).catch(() =>
        prisma.timetable_slots.findMany({
          where: slotWhere,
          include: minimalSlotIncludes,
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        })
      )
    } else {
      try {
        slots = await prisma.timetable_slots.findMany({
          where: slotWhere,
          include: {
            ...baseSlotIncludes,
            periodConfig: {
              select: { periodNumber: true, name: true, type: true, isBreak: true, startTime: true, endTime: true },
            },
          },
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!/public\.(PeriodConfig|Section|Class)|table .*(PeriodConfig|Section|Class).*does not exist|invalid input syntax for type uuid/i.test(message)) {
          throw error
        }

        // Older development databases may have timetable slots without optional
        // PeriodConfig / Section / Class tables. Retry without those optional joins.
        console.warn("[getScopedTeacherSlots] Optional timetable relation unavailable; loading slots from base fields.")
        try {
          slots = await prisma.timetable_slots.findMany({
            where: slotWhere,
            include: baseSlotIncludes,
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          })
        } catch {
          slots = await prisma.timetable_slots.findMany({
            where: slotWhere,
            include: minimalSlotIncludes,
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          })
        }
      }
    }

    setBoundedMap(
      teacherSlotsCache,
      `${institutionId}|${teacherId}`,
      { data: slots, timestamp: Date.now() },
      1000,
      (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS
    )

    // Cache in scope if available
    if (
      scoped &&
      scoped.resolved.teacher?.id === teacherId &&
      scoped.resolved.institutionId === institutionId
    ) {
      scoped.teacherSlots = slots
    }

    return slots
  })()

  // Store promise to prevent duplicate concurrent requests
  teacherSlotsPromiseCache.set(cacheKey, fetchPromise)
  
  try {
    return await fetchPromise
  } finally {
    // Clean up promise cache after resolution
    teacherSlotsPromiseCache.delete(cacheKey)
  }
}

async function runInTeacherScope<T>(
  slug: string | undefined,
  fn: (resolved: ResolvedTeacher) => Promise<T>
): Promise<T> {
  const existing = activeTeacherScope.getStore()
  if (existing && (!slug || matchesActiveTeacherScope(existing, undefined, undefined, slug))) {
    return fn(existing.resolved)
  }
  const resolved = await resolveActiveTeacher(undefined, undefined, slug)
  return activeTeacherScope.run({ resolved, slug }, () => fn(resolved))
}

function formatSlugName(slug?: string | any): string {
  const str = typeof slug === "string" ? slug : slug?.slug || ""
  if (!str) return "Academic Institution"
  return str
    .split("-")
    .filter(Boolean)
    .map((part: string) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function resolveInstitution(slug?: string | any): Institution {
  const normSlug = typeof slug === "string" ? slug.trim() : slug?.slug || ""
  return {
    id: normSlug || "institution-unresolved",
    name: formatSlugName(normSlug),
    code: normSlug || "INST",
    slug: normSlug || "campus",
    type: "COLLEGE" as any,
    logoUrl: "/logo.png",
  }
}

function resolveGrade(percent: number): string {
  if (percent >= 91) return "A1"
  if (percent >= 81) return "A2"
  if (percent >= 71) return "B1"
  if (percent >= 61) return "B2"
  if (percent >= 51) return "C1"
  if (percent >= 41) return "C2"
  if (percent >= 33) return "D"
  return "E"
}

function getTodayDayOfWeek(): DayOfWeek {
  const days: DayOfWeek[] = [
    "Monday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ]
  return days[new Date().getDay()] ?? "Monday"
}

// ---------------------------------------------------------------------------
// Tenant & Dashboard
// ---------------------------------------------------------------------------
export async function getInstitutionContext(
  slug?: string | any,
  academicYearName?: string
): Promise<TenantContext> {
  const normSlug = typeof slug === "string" ? slug.trim() : slug?.slug || ""

  const dbInst = normSlug
    ? await resolveDbInstitution(normSlug)
    : await prisma.institutions.findFirst()

  const institution: Institution = dbInst
    ? {
        id: dbInst.id,
        name: dbInst.name,
        code: dbInst.code || normSlug || "INST",
        slug: dbInst.slug || normSlug || "campus",
        type: (dbInst.type as any) || "COLLEGE",
        logoUrl: dbInst.logoUrl || "/logo.png",
      }
    : resolveInstitution(normSlug)

  const session = normSlug ? await getTeacherSession(normSlug).catch(() => null) : null
  const dbYears = session?.academicYears?.length
    ? session.academicYears
    : dbInst
      ? await prisma.academic_years.findMany({
          where: { institutionId: dbInst.id },
          orderBy: { startDate: "desc" },
        })
      : []

  const academicYears: AcademicYear[] = dbYears.map((y: any) => ({
    id: y.id,
    institutionId: y.institutionId ?? dbInst?.id ?? "active-institution",
    name: y.name,
    startDate: y.startDate ? new Date(y.startDate).toISOString() : new Date().toISOString(),
    endDate: y.endDate ? new Date(y.endDate).toISOString() : new Date().toISOString(),
    isCurrent: y.isCurrent,
  }))
  const currentAcademicYear =
    academicYears.find((y) => y.name === academicYearName) ??
    academicYears.find((y) => y.isCurrent) ??
    academicYears[0] ?? {
      id: "ay-current",
      institutionId: institution.id,
      name: "Academic Year 2026-27",
      startDate: new Date("2026-06-01").toISOString(),
      endDate: new Date("2027-04-30").toISOString(),
      isCurrent: true,
    }

  return {
    institution,
    academicYears,
    currentAcademicYear,
  }
}

const dashboardCache = new Map<string, { data: TeacherDashboardData; timestamp: number }>()
const inFlightDashboard = new Map<string, Promise<TeacherDashboardData>>()

export async function getTeacherDashboard(
  slug?: string | any,
  academicYearId?: string
): Promise<TeacherDashboardData> {
  const normSlug = typeof slug === "string" ? slug.trim() : (slug?.slug || "")
  const resolved = await resolveActiveTeacher(undefined, undefined, normSlug)
  const activeTeacherId = resolved.teacher.id
  const activeInstId = resolved.institutionId
  const roleKey = resolved.activeRole || "teacher"
  const cacheKey = `${activeInstId}|${activeTeacherId}|${roleKey}|${normSlug}|${academicYearId ?? ""}`
  const now = Date.now()

  const cached = dashboardCache.get(cacheKey)
  if (cached && now - cached.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cached.data)
  }

  if (inFlightDashboard.has(cacheKey)) {
    const res = await inFlightDashboard.get(cacheKey)!
    return clone(res)
  }

  const runInsideScope = async (): Promise<TeacherDashboardData> => {
    try {
      const [currentAY, teacherSlots] = await Promise.all([
        getScopedCurrentAcademicYear(activeInstId),
        getScopedTeacherSlots(activeTeacherId, activeInstId),
      ])
      const activeScope = activeTeacherScope.getStore()
      if (activeScope) {
        activeScope.currentAY = currentAY
        activeScope.teacherSlots = teacherSlots
      }
      const targetYearId = academicYearId ?? currentAY?.id

      // Stage parallel dashboard queries in compact batches so Supabase Session Mode pool_size limits aren't saturated
      const [liveClassAllocations, liveSubjectAllocations, liveTimetable] = await Promise.all([
        getClassAllocations(activeTeacherId, targetYearId),
        getSubjectAllocations(activeTeacherId, targetYearId),
        getWeeklyTimetable(activeTeacherId),
      ])

      const [liveAssignments, liveAttendanceSessions, liveExamDuties, liveStudentLeaves] =
        await Promise.all([
          getAssignments(),
          getAttendanceSessions({ institutionId: activeInstId, take: 50 }),
          getExamDuties(),
          resolved.activeRole !== "teacher"
            ? getStudentLeaveRequests("pending")
            : Promise.resolve([]),
        ])

      const [liveNotifications, liveAnnouncements] = await Promise.all([
        getNotifications().catch((err) => {
          console.warn("[getTeacherDashboard] Notifications fallback:", err instanceof Error ? err.message : err)
          return []
        }),
        getAnnouncements().catch((err) => {
          console.warn("[getTeacherDashboard] Announcements fallback:", err instanceof Error ? err.message : err)
          return []
        }),
      ])

      const liveProfile: TeacherProfile = {
        id: activeTeacherId,
        institutionId: activeInstId,
        employeeCode: resolved.teacher.employeeId || "",
        fullName: resolved.user.fullName || resolved.user.name || "",
        email: resolved.user.email || "",
        phone: resolved.user.phone || "",
        photoUrl: resolved.user.avatarUrl?.trim() || undefined,
        designation: resolved.teacher.designation || "",
        departmentId: "",
        departmentName: resolved.teacher.department || "General",
        qualification: null,
        experienceYears: null,
        joiningDate: null,
        isClassTeacher: Boolean(
          resolved.activeRole === "class_teacher" ||
            resolved.availableRoles?.includes("class_teacher")
        ),
        classTeacherOf: resolved.homeroomClass,
        subjectsHandled: Array.from(
          new Set(liveSubjectAllocations.map((item) => item.subjectName).filter(Boolean))
        ),
        status: resolved.user.isActive === false ? "inactive" : "active",
      }

      const today = getTodayDayOfWeek()
      const todayTimetable = liveTimetable
        .filter((slot) => slot.day === today)
        .sort((a, b) => a.period - b.period)

      const classAllocations = liveClassAllocations.filter(
        (item) => !targetYearId || item.academicYearId === targetYearId
      )
      const subjectAllocations = liveSubjectAllocations.filter(
        (item) => !targetYearId || item.academicYearId === targetYearId
      )

      const totalStudentsCount = classAllocations.reduce(
        (sum, item) => sum + item.studentCount,
        0
      )

      const latestAttendance = liveAttendanceSessions[0]
      const todayAttendancePercent = latestAttendance
        ? Number(
            (
              ((latestAttendance.presentCount + latestAttendance.lateCount) /
                Math.max(1, latestAttendance.totalStudents)) *
              100
            ).toFixed(1)
          )
        : 0

      const pendingStudentLeaves = liveStudentLeaves
      const pendingSubmissionsToGrade = liveAssignments.reduce(
        (sum, item) => sum + Math.max(0, item.submittedCount - item.gradedCount),
        0
      )
      const unreadNotificationsCount = liveNotifications.filter(
        (n) => !n.isRead
      ).length

      const result: TeacherDashboardData = {
        profile: { ...liveProfile, institutionId: activeInstId },
        kpis: {
          assignedClassesCount: classAllocations.length,
          totalStudentsCount,
          todayAttendancePercent,
          pendingApprovalsCount: pendingStudentLeaves.length,
          pendingSubmissionsToGrade,
          unreadNotificationsCount,
        },
        todayTimetable: clone(todayTimetable),
        classAllocations: clone(classAllocations),
        subjectAllocations: clone(subjectAllocations),
        recentAttendance: clone(liveAttendanceSessions.slice(0, 5)),
        pendingStudentLeaves: clone(pendingStudentLeaves),
        upcomingExamDuties: clone(
          liveExamDuties.filter((duty) => duty.status === "assigned")
        ),
        announcements: clone(liveAnnouncements),
        notifications: clone(liveNotifications),
      }

      setBoundedMap(dashboardCache, cacheKey, { data: result, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
      return result
    } finally {
      inFlightDashboard.delete(cacheKey)
    }
  }

  const existingScope = activeTeacherScope.getStore()
  const promise = existingScope
    ? runInsideScope()
    : activeTeacherScope.run({ resolved, slug: normSlug }, runInsideScope)

  inFlightDashboard.set(cacheKey, promise)
  const res = await promise
  return clone(res)
}

export interface TeacherDashboardOverview {
  data: TeacherDashboardData
  slots: TimetableSlot[]
  completed: string[]
  pending: InternalAssessment[]
  entries: LogBookEntry[]
  alerts: StudentRosterItem[]
}

const overviewCache = new Map<string, { data: TeacherDashboardOverview; timestamp: number }>()
const inFlightOverview = new Map<string, Promise<TeacherDashboardOverview>>()

export async function invalidateTeacherDashboardCache(institutionId?: string): Promise<void> {
  if (!institutionId) {
    dashboardCache.clear()
    overviewCache.clear()
    sectionRosterCache.clear()
    teacherSlotsCache.clear()
    classAllocCache.clear()
    timetableCache.clear()
    assessmentsCache.clear()
    assignmentsCache.clear()
    quizzesCache.clear()
    resultsCache.clear()
    menteesCache.clear()
    studentLeavesCache.clear()
    teacherLeavesCache.clear()
    lmsCache.clear()
    deptFacultyCache.clear()
    await invalidateTeacherLayoutCache()
    return
  }
  clearCacheForInst(dashboardCache, institutionId)
  clearCacheForInst(overviewCache, institutionId)
  clearCacheForInst(sectionRosterCache, institutionId)
  clearCacheForInst(teacherSlotsCache, institutionId)
  clearCacheForInst(classAllocCache, institutionId)
  clearCacheForInst(timetableCache, institutionId)
  clearCacheForInst(assessmentsCache, institutionId)
  clearCacheForInst(assignmentsCache, institutionId)
  clearCacheForInst(quizzesCache, institutionId)
  clearCacheForInst(resultsCache, institutionId)
  clearCacheForInst(menteesCache, institutionId)
  clearCacheForInst(studentLeavesCache, institutionId)
  clearCacheForInst(teacherLeavesCache, institutionId)
  clearCacheForInst(lmsCache, institutionId)
  clearCacheForInst(deptFacultyCache, institutionId)
  await invalidateTeacherLayoutCache(institutionId)
}

async function loadSharedSectionAttendancePool(
  institutionId: string,
  pairs: Array<{ semester: number; section: string }>,
  attendanceStartDate: Date
) {
  const pairSet = new Set(pairs.map((p) => `${p.semester}-${p.section}`))
  if (pairs.length === 0) {
    return { pairs: pairSet, students: [], records: [] }
  }

  const scoped = activeTeacherScope.getStore()
  if (scoped?.sectionAttendancePool && scoped.resolved.institutionId === institutionId) {
    return scoped.sectionAttendancePool
  }
  if (scoped?.sectionAttendancePoolPromise && scoped.resolved.institutionId === institutionId) {
    return scoped.sectionAttendancePoolPromise
  }

  const fetchPool = (async () => {
    const students = await prisma.students.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
        OR: pairs.map((p) => ({
          currentSemester: p.semester,
          currentSection: p.section,
        })),
      },
      select: {
        id: true,
        rollNumber: true,
        admissionNumber: true,
        firstName: true,
        lastName: true,
        currentSemester: true,
        currentSection: true,
      },
      orderBy: { rollNumber: "asc" },
    })

    if (students.length === 0) {
      const empty = { pairs: pairSet, students: [], records: [] }
      if (scoped && scoped.resolved.institutionId === institutionId) {
        scoped.sectionAttendancePool = empty
      }
      return empty
    }

    const prismaAttendance =
      (prisma as any).attendance_records ?? (prisma as any).attendanceRecord
    const records = await prismaAttendance.findMany({
      where: {
        institutionId,
        studentId: { in: students.map((s: any) => s.id) },
        date: { gte: attendanceStartDate },
      },
      select: {
        studentId: true,
        status: true,
        date: true,
        subjectId: true,
        periodNumber: true,
      },
    })

    const result = { pairs: pairSet, students, records }
    if (scoped && scoped.resolved.institutionId === institutionId) {
      scoped.sectionAttendancePool = result
    }
    return result
  })()

  if (scoped && scoped.resolved.institutionId === institutionId) {
    scoped.sectionAttendancePoolPromise = fetchPool
  }
  return fetchPool
}

async function computeLowAttendanceAlerts(
  institutionId: string,
  teacherSlots: any[],
  attendanceStartDate: Date
): Promise<StudentRosterItem[]> {
  if (!teacherSlots || teacherSlots.length === 0) return []
  const secPairs = new Map<string, { semester: number; section: string }>()
  for (const s of teacherSlots) {
    const sem = Number(s.semester ?? 1)
    const sec = String(s.section || "A")
    secPairs.set(`${sem}-${sec}`, { semester: sem, section: sec })
  }
  const pairs = Array.from(secPairs.values())
  if (pairs.length === 0) return []

  const { students: dbStudents, records } = await loadSharedSectionAttendancePool(
    institutionId,
    pairs,
    attendanceStartDate
  )
  if (dbStudents.length === 0) return []

  const byStudent = new Map<string, any[]>()
  for (const r of records) {
    let arr = byStudent.get(r.studentId)
    if (!arr) {
      arr = []
      byStudent.set(r.studentId, arr)
    }
    arr.push(r)
  }

  const alerts: StudentRosterItem[] = []
  for (const st of dbStudents) {
    const recs = byStudent.get(st.id) ?? []
    const calc = calculateAttendance(recs)
    if (calc.hasData && calc.percentage !== null && calc.percentage < 75) {
      const grade = st.currentSemester === 1 ? "10" : "11"
      const sec = st.currentSection || "A"
      alerts.push({
        studentId: st.id,
        rollNo: st.rollNumber,
        admissionNo: st.admissionNumber,
        fullName: `${st.firstName} ${st.lastName}`.trim(),
        classId: `cls-${grade}`,
        className: `Class ${grade}`,
        sectionId: `sec-${grade}${sec.toLowerCase()}`,
        section: sec,
        attendancePercent: calc.percentage,
        iaAverage: 0,
        guardianContact: {
          guardianName: "Guardian",
          relation: "Guardian",
          phone: "Not provided",
        },
      })
    }
  }
  return alerts.sort((a, b) => (a.attendancePercent ?? 0) - (b.attendancePercent ?? 0))
}

export async function getTeacherDashboardOverview(
  slug?: string | any,
  academicYearId?: string
): Promise<TeacherDashboardOverview> {
  const normSlug = typeof slug === "string" ? slug.trim() : (slug?.slug || "")
  const resolved = await resolveActiveTeacher(undefined, undefined, normSlug)
  const activeInstId = resolved.institutionId
  const roleKey = resolved.activeRole || "teacher"
  const overviewKey = `${activeInstId}|${resolved.teacher.id}|${roleKey}|${normSlug}|${academicYearId ?? ""}`
  const now = Date.now()

  const cached = overviewCache.get(overviewKey)
  if (cached && now - cached.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cached.data)
  }

  if (inFlightOverview.has(overviewKey)) {
    const res = await inFlightOverview.get(overviewKey)!
    return clone(res)
  }

  const promise = activeTeacherScope.run({ resolved, slug: normSlug }, async (): Promise<TeacherDashboardOverview> => {
    try {
      const todayIso = getReportingDateString()
      const [currentAY, teacherSlots] = await Promise.all([
        getScopedCurrentAcademicYear(activeInstId),
        getScopedTeacherSlots(resolved.teacher.id, activeInstId),
      ])
      const scopeStore = activeTeacherScope.getStore()
      if (scopeStore) {
        scopeStore.currentAY = currentAY
        scopeStore.teacherSlots = teacherSlots
      }

      const [data, assessments] = await Promise.all([
        getTeacherDashboard(normSlug, academicYearId),
        getInternalAssessments({ institutionId: activeInstId }),
      ])
      const [entries, alerts] = await Promise.all([
        getLogBookEntries({ institutionId: activeInstId } as any),
        computeLowAttendanceAlerts(activeInstId, teacherSlots, currentAY.startDate),
      ])

      const slots = data.todayTimetable

      const completed = new Set<string>()
      for (const s of data.recentAttendance) {
        if (
          s.date === todayIso &&
          (s.status === "submitted" || s.status === "locked")
        ) {
          completed.add(`${s.sectionId}-${s.period ?? 1}`)
        }
        if (s.status === "submitted" || s.status === "locked") {
          completed.add(s.sectionId)
        }
      }

      const result: TeacherDashboardOverview = {
        data,
        slots,
        completed: Array.from(completed),
        pending: assessments.filter(
          (a) => a.status === "draft" || a.status === "returned"
        ),
        entries,
        alerts,
      }

      setBoundedMap(overviewCache, overviewKey, { data: result, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
      return result
    } finally {
      inFlightOverview.delete(overviewKey)
    }
  })

  inFlightOverview.set(overviewKey, promise)
  const res = await promise
  return clone(res)
}

export async function getTeacherPortalKpis(
  slug?: string | any
): Promise<{ unreadNotificationsCount: number; pendingApprovalsCount: number }> {
  const normSlug = typeof slug === "string" ? (slug.trim() || "demo-school") : (slug?.slug || "demo-school")

  try {
    const resolved = await resolveActiveTeacher(undefined, undefined, normSlug)
    const roleKey = resolved.activeRole || "teacher"
    const cached = dashboardCache.get(`${resolved.institutionId}|${resolved.teacher.id}|${roleKey}|${normSlug}|`)
    if (cached && Date.now() - cached.timestamp < 30_000) {
      return {
        unreadNotificationsCount: cached.data.kpis.unreadNotificationsCount,
        pendingApprovalsCount: cached.data.kpis.pendingApprovalsCount,
      }
    }

    const [notificationsCount, leavesCount] = await Promise.all([
      getTeacherUnreadNotificationCount(
        resolved.user.id,
        resolved.institutionId,
        resolved.activeRole
      ),
      prisma.approval_requests.count({
        where: {
          institutionId: resolved.institutionId,
          requestType: "STUDENT_LEAVE",
          status: "PENDING",
        },
      }).catch(() => 0),
    ])
    return {
      unreadNotificationsCount: notificationsCount,
      pendingApprovalsCount: leavesCount,
    }
  } catch {
    return {
      unreadNotificationsCount: 0,
      pendingApprovalsCount: 0,
    }
  }
}

export async function getTeacherUnreadNotificationCount(
  userId: string,
  institutionId: string,
  activeRole: "teacher" | "class_teacher" | "hod" = "teacher"
) {
  try {
    const isSchool = await isSchoolInstitutionId(institutionId)
    const unreadRows = await prisma.notificationRecipient.findMany({
      where: {
        userId,
        isRead: false,
        notification: {
          institutionId,
          audienceRole: { notIn: ["PARENT", "STUDENT"] },
        },
      },
      select: {
        id: true,
        notification: {
          select: {
            category: true,
            audienceRole: true,
            title: true,
            message: true,
          },
        },
      },
      take: 200,
    })
    return unreadRows.filter((row: any) =>
      doesNotificationMatchTeacherRole(activeRole, row.notification, { isSchool })
    ).length
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------
// Profile & Allocations (Live Database with Multi-Tenant Filtering)
// ---------------------------------------------------------------------------
async function getTeacherAcademicResponsibilities(
  teacherId: string,
  institutionId: string,
  staffId?: string
): Promise<TeacherAcademicResponsibility[]> {
  const slotQueryWhere = {
    institutionId,
    status: "ACTIVE" as const,
    OR: [{ teacherId }, ...(staffId ? [{ staffId }] : [])],
  }
  const baseRespSlotInclude = {
    subject: { select: { name: true } },
    sectionRel: {
      include: {
        class: {
          include: { academicYear: { select: { id: true, name: true } } },
        },
        _count: {
          select: { students: { where: { status: "ACTIVE" } } },
        },
      },
    },
    academicYear: { select: { id: true, name: true } },
  }
  const minimalRespSlotInclude = {
    subject: { select: { name: true, course: { select: { name: true } } } },
    academicYear: { select: { id: true, name: true } },
  }
  const isSchool = await isSchoolInstitutionId(institutionId)
  const [slots, classTeacherSections] = await Promise.all([
    !isUuid(institutionId)
      ? prisma.timetable_slots.findMany({
          where: slotQueryWhere,
          include: minimalRespSlotInclude,
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        }).catch(() => [])
      : !isSchool
        ? prisma.timetable_slots.findMany({
            where: slotQueryWhere,
            include: baseRespSlotInclude,
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          }).catch(() =>
            prisma.timetable_slots.findMany({
              where: slotQueryWhere,
              include: minimalRespSlotInclude,
              orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
            }).catch(() => [])
          )
        : prisma.timetable_slots.findMany({
          where: slotQueryWhere,
          include: {
            ...baseRespSlotInclude,
            periodConfig: {
              select: { periodNumber: true, startTime: true, endTime: true },
            },
          },
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        }).catch(() =>
          prisma.timetable_slots.findMany({
            where: slotQueryWhere,
            include: baseRespSlotInclude,
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          }).catch(() =>
            prisma.timetable_slots.findMany({
              where: slotQueryWhere,
              include: minimalRespSlotInclude,
              orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
            }).catch(() => [])
          )
        ),
    staffId && isUuid(institutionId) && isUuid(staffId)
      ? prisma.section.findMany({
          where: {
            institutionId,
            classTeacherStaffId: staffId,
            status: "ACTIVE",
            class: { academicYear: { isCurrent: true } },
          },
          include: {
            class: {
              include: { academicYear: { select: { id: true, name: true } } },
            },
            _count: {
              select: { students: { where: { status: "ACTIVE" } } },
            },
          },
          orderBy: { name: "asc" },
        }).catch(() => [])
      : Promise.resolve([]),
  ])

  type ResponsibilityDraft = TeacherAcademicResponsibility & {
    sectionId: string | null
    academicYearId: string | null
  }
  const rows = new Map<string, ResponsibilityDraft>()
  const ensureRow = (input: {
    sectionId?: string | null
    academicYearId?: string | null
    academicYear?: string | null
    className?: string | null
    section?: string | null
    semester?: number | null
    studentCount?: number | null
    isClassTeacher?: boolean
  }) => {
    const sectionId = input.sectionId || null
    const academicYearId = input.academicYearId || null
    const key = `${academicYearId || "no-year"}|${sectionId || `${input.className || "no-class"}|${input.section || "no-section"}`}`
    let row = rows.get(key)
    if (!row) {
      row = {
        id: key,
        academicYear: input.academicYear || null,
        className: input.className || null,
        section: input.section || null,
        semester: input.semester ?? null,
        subjects: [],
        studentCount: input.studentCount ?? null,
        isClassTeacher: Boolean(input.isClassTeacher),
        timetable: [],
        sectionId,
        academicYearId,
      }
      rows.set(key, row)
    } else {
      row.studentCount ??= input.studentCount ?? null
      row.isClassTeacher ||= Boolean(input.isClassTeacher)
      row.className ??= input.className || null
      row.section ??= input.section || null
      row.semester ??= input.semester ?? null
      row.academicYear ??= input.academicYear || null
    }
    return row
  }

  for (const section of classTeacherSections as any[]) {
    ensureRow({
      sectionId: section.id,
      academicYearId: section.class?.academicYearId,
      academicYear: section.class?.academicYear?.name,
      className: section.class?.name,
      section: section.name,
      semester: section.class?.semester,
      studentCount: section._count?.students ?? null,
      isClassTeacher: true,
    })
  }

  for (const slot of slots as any[]) {
    const section = slot.sectionRel
    const classRecord = section?.class
    const fallbackIdent = formatSectionIdentifiers(
      Number(classRecord?.semester ?? slot.semester ?? 1),
      String(section?.name || slot.section || "A")
    )
    const row = ensureRow({
      sectionId: slot.sectionId,
      academicYearId: slot.academicYearId || classRecord?.academicYearId,
      academicYear: slot.academicYear?.name || classRecord?.academicYear?.name,
      className: classRecord?.name || fallbackIdent.className,
      section: section?.name || slot.section || fallbackIdent.cleanSection,
      semester: classRecord?.semester ?? slot.semester,
      studentCount: section?._count?.students ?? null,
      isClassTeacher: Boolean(staffId && section?.classTeacherStaffId === staffId),
    })
    const subjectName = slot.subject?.name
    if (subjectName && !row.subjects.includes(subjectName)) {
      row.subjects.push(subjectName)
    }
    const day = String(slot.dayOfWeek || "")
      .toLowerCase()
      .replace(/^./, (letter) => letter.toUpperCase())
    const timetableEntry = {
      day,
      period: slot.periodConfig?.periodNumber ?? null,
      startTime: slot.startTime || slot.periodConfig?.startTime || null,
      endTime: slot.endTime || slot.periodConfig?.endTime || null,
      room: slot.roomNumber || section?.roomNumber || null,
    }
    if (!row.timetable.some((entry) =>
      entry.day === timetableEntry.day &&
      entry.period === timetableEntry.period &&
      entry.startTime === timetableEntry.startTime &&
      entry.endTime === timetableEntry.endTime &&
      entry.room === timetableEntry.room
    )) {
      row.timetable.push(timetableEntry)
    }
  }

  return Array.from(rows.values())
    .map(({ sectionId: _sectionId, academicYearId: _academicYearId, ...row }) => ({
      ...row,
      subjects: row.subjects.sort((a, b) => a.localeCompare(b)),
      timetable: row.timetable.sort((a, b) =>
        `${a.day}-${a.period ?? 0}-${a.startTime ?? ""}`.localeCompare(
          `${b.day}-${b.period ?? 0}-${b.startTime ?? ""}`
        )
      ),
    }))
    .sort((a, b) =>
      `${a.academicYear ?? ""}-${a.className ?? ""}-${a.section ?? ""}`.localeCompare(
        `${b.academicYear ?? ""}-${b.className ?? ""}-${b.section ?? ""}`
      )
    )
}

const PROFILE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ALLOWED_TEACHER_BLOOD_GROUPS = new Set([
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
])

const ALLOWED_TEACHER_DOCUMENT_TYPES = new Set([
  "CV / Resume",
  "Education Certificate",
  "Experience Certificate",
  "Identity Proof",
  "Address Proof",
  "Professional Certificate",
])

async function ensureLinkedStaffRecord(
  teacher: {
    id: string
    employeeId?: string | null
    department?: string | null
    designation?: string | null
  },
  user: {
    id: string
    email?: string | null
    fullName?: string | null
    name?: string | null
    phone?: string | null
    isActive?: boolean | null
  },
  institutionId: string
): Promise<{ id: string }> {
  const orConditions: Array<Record<string, string>> = [{ userId: user.id }]
  if (teacher.employeeId) {
    orConditions.push({ staffEmployeeId: teacher.employeeId })
  }
  if (user.email) {
    orConditions.push({ email: user.email })
  }

  const existing = await prisma.staff.findFirst({
    where: { institutionId, OR: orConditions },
    select: { id: true, userId: true },
  })
  if (existing) {
    if (!existing.userId) {
      await prisma.staff
        .updateMany({
          where: { id: existing.id, institutionId, userId: null },
          data: { userId: user.id, updatedAt: new Date() },
        })
        .catch(() => {})
    }
    return { id: existing.id }
  }

  const displayName =
    (user.fullName || user.name || user.email || "Faculty Member").trim() ||
    "Faculty Member"
  const parts = displayName.split(/\s+/).filter(Boolean)
  const firstName = parts[0] || "Faculty"
  const lastName = parts.slice(1).join(" ") || "Member"

  let departmentId: string | null = null
  if (PROFILE_UUID_REGEX.test(institutionId) && teacher.department) {
    const dept = await prisma.department
      .findFirst({
        where: {
          institutionId,
          OR: [
            { name: { equals: teacher.department, mode: "insensitive" } },
            { code: { equals: teacher.department, mode: "insensitive" } },
          ],
        },
        select: { id: true },
      })
      .catch(() => null)
    departmentId = dept?.id ?? null
  }

  try {
    const inserted = (await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "Staff" (
        "institutionId",
        "userId",
        "staffEmployeeId",
        "firstName",
        "lastName",
        "fullName",
        "email",
        "phone",
        "departmentId",
        "designation",
        "employmentType",
        "status",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${institutionId},
        ${user.id},
        ${teacher.employeeId?.trim() || `EMP-${teacher.id.slice(0, 8)}`},
        ${firstName},
        ${lastName},
        ${displayName},
        ${user.email?.trim() || `${teacher.id}@institution.local`},
        ${user.phone?.trim() || ""},
        ${departmentId},
        ${teacher.designation?.trim() || "Faculty Member"},
        'FULL_TIME'::"StaffEmploymentType",
        ${user.isActive === false ? "INACTIVE" : "ACTIVE"}::"StaffStatus",
        NOW(),
        NOW()
      )
      RETURNING "id"::text AS "id"
    `) as Array<{ id: string }>
    if (inserted[0]?.id) {
      return { id: inserted[0].id }
    }
    throw new Error("Could not create linked staff profile.")
  } catch (createErr) {
    const raced = await prisma.staff
      .findFirst({
        where: { institutionId, OR: orConditions },
        select: { id: true },
      })
      .catch(() => null)
    if (raced) return raced
    throw createErr
  }
}

export async function getTeacherProfile(
  teacherId?: string
): Promise<TeacherProfile> {
  const { teacher, user, institutionId } = await resolveActiveTeacher(teacherId)
  const staffWhere = {
    institutionId,
    OR: [
      { userId: user.id },
      ...(user.email ? [{ email: user.email }] : []),
      ...(teacher.employeeId ? [{ staffEmployeeId: teacher.employeeId }] : []),
    ],
  }
  let staff: any = null
  let extendedProfileFieldsAvailable = false
  try {
    staff = await prisma.staff.findFirst({
      where: staffWhere,
      select: {
        id: true, institutionId: true, userId: true, staffEmployeeId: true,
        firstName: true, lastName: true, fullName: true, email: true, phone: true,
        departmentId: true, designation: true, employmentType: true, qualification: true,
        joiningDate: true, gender: true, status: true,
        dateOfBirth: true, bloodGroup: true, nationality: true, maritalStatus: true,
        personalEmail: true, experienceYears: true, previousInstitution: true,
        reportingManager: true, staffCategory: true, presentAddress: true,
        permanentAddress: true, emergencyContactName: true,
        emergencyContactRelationship: true, emergencyContactPhone: true,
        emergencyContactEmail: true,
      },
    })
    extendedProfileFieldsAvailable = true
  } catch (err) {
    console.warn("[getTeacherProfile] Extended staff fields are unavailable; reading legacy fields only:", err)
    try {
      staff = await prisma.staff.findFirst({
        where: staffWhere,
        select: {
          id: true, institutionId: true, userId: true, staffEmployeeId: true,
          firstName: true, lastName: true, fullName: true, email: true, phone: true,
          departmentId: true, designation: true, employmentType: true, qualification: true,
          joiningDate: true, gender: true, status: true,
        },
      })
    } catch (legacyError) {
      console.warn("[getTeacherProfile] Legacy staff profile query failed:", legacyError)
    }
  }
  let resolvedDepartmentName: string | null = null
  if (
    staff?.departmentId &&
    PROFILE_UUID_REGEX.test(String(staff.departmentId)) &&
    PROFILE_UUID_REGEX.test(institutionId)
  ) {
    const deptRow = await prisma.department
      .findFirst({
        where: { id: String(staff.departmentId), institutionId },
        select: { name: true },
      })
      .catch(() => null)
    resolvedDepartmentName = deptRow?.name ?? null
  }
  const academicResponsibilities = await getTeacherAcademicResponsibilities(
    teacher.id,
    institutionId,
    staff?.id
  ).catch((err: unknown) => {
    console.warn("[getTeacherProfile] Academic responsibility query error:", err)
    return []
  })
  const subjectsHandled = Array.from(
    new Set(academicResponsibilities.flatMap((item) => item.subjects))
  )
  const departmentName = resolvedDepartmentName || teacher.department || null
  const assignedSectionLabel = academicResponsibilities
    .filter((item) => item.isClassTeacher)
    .map((item) => `${item.className || "Class"} - ${item.section || "Section"}`)
    .join(", ")
  const employmentStatus = staff?.status
    ? String(staff.status).toLowerCase()
    : null
  const status =
    employmentStatus === "active" ||
    employmentStatus === "on_leave" ||
    employmentStatus === "inactive"
      ? employmentStatus
      : user.isActive === false
        ? "inactive"
        : "active"

  const [qualificationRows, documentRows, correctionRows] = staff?.id
    ? await Promise.all([
        prisma.teacherQualification.findMany({
          where: { institutionId, staffId: staff.id },
          select: { id: true, degree: true, specialization: true, collegeOrUniversity: true, passingYear: true, grade: true, certificateUrl: true, previousRole: true, subjectsTaught: true, achievements: true },
          orderBy: { createdAt: "desc" },
        }).catch((err: unknown) => { console.warn("[getTeacherProfile] Qualifications are unavailable:", err); return [] }),
        prisma.teacherDocument.findMany({
          where: { institutionId, staffId: staff.id },
          select: { id: true, documentType: true, title: true, fileName: true, fileUrl: true, status: true, verificationNote: true, uploadedAt: true, reviewedAt: true },
          orderBy: { createdAt: "desc" },
        }).catch((err: unknown) => { console.warn("[getTeacherProfile] Teacher documents are unavailable:", err); return [] }),
        prisma.teacherProfileCorrectionRequest.findMany({
          where: { institutionId, staffId: staff.id, requestedByUserId: user.id },
          select: { id: true, fieldName: true, currentValue: true, requestedValue: true, reason: true, status: true, reviewNote: true, createdAt: true, reviewedAt: true },
          orderBy: { createdAt: "desc" },
        }).catch((err: unknown) => { console.warn("[getTeacherProfile] Correction requests are unavailable:", err); return [] }),
      ])
    : [[], [], []]

  return {
    id: teacher.id,
    institutionId: teacher.institutionId,
    employeeCode: staff?.staffEmployeeId || teacher.employeeId || "",
    fullName: staff?.fullName || user.fullName || "",
    email: staff?.email || user.email || "",
    phone: staff?.phone || user.phone || "",
    photoUrl: user.avatarUrl?.trim() || undefined,
    designation: staff?.designation || teacher.designation || "",
    departmentId: staff?.departmentId || "",
    departmentName: departmentName || "Not recorded",
    qualification: staff?.qualification || null,
    experienceYears: staff?.experienceYears ?? null,
    joiningDate: staff?.joiningDate
      ? new Date(staff.joiningDate).toISOString().split("T")[0]
      : null,
    employmentType: staff?.employmentType ? String(staff.employmentType) : null,
    employmentStatus: staff?.status ? String(staff.status) : null,
    gender: staff?.gender ? String(staff.gender) : null,
    dateOfBirth: staff?.dateOfBirth ? new Date(staff.dateOfBirth).toISOString().slice(0, 10) : null,
    bloodGroup: staff?.bloodGroup ?? null,
    nationality: staff?.nationality ?? null,
    maritalStatus: staff?.maritalStatus ?? null,
    personalEmail: staff?.personalEmail ?? null,
    previousInstitution: staff?.previousInstitution ?? null,
    reportingManager: staff?.reportingManager ?? null,
    staffCategory: staff?.staffCategory ?? null,
    presentAddress: staff?.presentAddress ?? null,
    permanentAddress: staff?.permanentAddress ?? null,
    emergencyContactName: staff?.emergencyContactName ?? null,
    emergencyContactRelationship: staff?.emergencyContactRelationship ?? null,
    emergencyContactPhone: staff?.emergencyContactPhone ?? null,
    emergencyContactEmail: staff?.emergencyContactEmail ?? null,
    extendedProfileFieldsAvailable,
    qualifications: qualificationRows,
    documents: documentRows.map((item: any) => ({
      ...item,
      status: String(item.status || "PENDING").toLowerCase() as "pending" | "approved" | "rejected",
      uploadedAt: item.uploadedAt ? new Date(item.uploadedAt).toISOString() : null,
      reviewedAt: item.reviewedAt ? new Date(item.reviewedAt).toISOString() : null,
    })),
    correctionRequests: correctionRows.map((item: any) => ({
      ...item,
      createdAt: new Date(item.createdAt).toISOString(),
      reviewedAt: item.reviewedAt ? new Date(item.reviewedAt).toISOString() : null,
    })),
    isClassTeacher: academicResponsibilities.some((item) => item.isClassTeacher),
    classTeacherOf: assignedSectionLabel || undefined,
    subjectsHandled,
    academicResponsibilities,
    status,
  }
}

export async function updateTeacherProfile(
  patch: Partial<
    Pick<
      TeacherProfile,
      | "dateOfBirth"
      | "gender"
      | "bloodGroup"
      | "nationality"
      | "maritalStatus"
      | "phone"
      | "personalEmail"
      | "presentAddress"
      | "permanentAddress"
      | "emergencyContactName"
      | "emergencyContactRelationship"
      | "emergencyContactPhone"
      | "emergencyContactEmail"
    >
  > &
    Record<string, unknown>,
  teacherId?: string
): Promise<TeacherProfile> {
  const { teacher, user, institutionId } = await resolveActiveTeacher(teacherId)
  const editableFields = new Set([
    "dateOfBirth",
    "gender",
    "bloodGroup",
    "nationality",
    "maritalStatus",
    "phone",
    "personalEmail",
    "presentAddress",
    "permanentAddress",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
    "emergencyContactEmail",
  ])
  if (Object.keys(patch).some((key) => !editableFields.has(key))) {
    throw new Error("One or more profile fields are read-only.")
  }
  if (!Object.keys(patch).length) {
    throw new Error("No editable profile fields were provided.")
  }
  for (const [key, value] of Object.entries(patch)) {
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== "string" ||
        value.length > (key.toLowerCase().includes("address") ? 500 : 254))
    ) {
      throw new Error(`Invalid ${key} value.`)
    }
  }
  if (
    patch.phone !== undefined &&
    typeof patch.phone === "string" &&
    (!patch.phone.trim() || patch.phone.trim().length > 32)
  ) {
    throw new Error("A contact phone number of 1 to 32 characters is required.")
  }
  for (const key of ["personalEmail", "emergencyContactEmail"] as const) {
    const raw = patch[key]
    const value = typeof raw === "string" ? raw.trim() : ""
    if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      throw new Error(
        `Enter a valid ${key === "personalEmail" ? "personal" : "emergency contact"} email.`
      )
    }
  }

  let parsedDob: Date | null | undefined = undefined
  if (patch.dateOfBirth !== undefined) {
    const rawDob = typeof patch.dateOfBirth === "string" ? patch.dateOfBirth.trim() : ""
    if (!rawDob) {
      parsedDob = null
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDob)) {
        throw new Error("Date of birth must use YYYY-MM-DD format.")
      }
      const dt = new Date(`${rawDob}T00:00:00.000Z`)
      if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== rawDob || dt > new Date()) {
        throw new Error("Enter a valid past date of birth.")
      }
      parsedDob = dt
    }
  }

  let parsedGender: "MALE" | "FEMALE" | "OTHER" | null | undefined = undefined
  if (patch.gender !== undefined) {
    const rawGender = typeof patch.gender === "string" ? patch.gender.trim().toUpperCase() : ""
    if (!rawGender) {
      parsedGender = null
    } else if (rawGender === "MALE" || rawGender === "FEMALE" || rawGender === "OTHER") {
      parsedGender = rawGender
    } else {
      throw new Error("Gender must be MALE, FEMALE, or OTHER.")
    }
  }

  let parsedBloodGroup: string | null | undefined = undefined
  if (patch.bloodGroup !== undefined) {
    const rawBg = typeof patch.bloodGroup === "string" ? patch.bloodGroup.trim().toUpperCase() : ""
    if (!rawBg) {
      parsedBloodGroup = null
    } else if (!ALLOWED_TEACHER_BLOOD_GROUPS.has(rawBg)) {
      throw new Error("Enter a valid blood group (A+, A-, B+, B-, AB+, AB-, O+, O-).")
    } else {
      parsedBloodGroup = rawBg
    }
  }

  const profile = await getTeacherProfile(teacher.id)
  const stringStaffKeys = [
    "nationality",
    "maritalStatus",
    "phone",
    "personalEmail",
    "presentAddress",
    "permanentAddress",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
    "emergencyContactEmail",
  ] as const

  const staffData: Record<string, string | Date | null> = {}
  for (const key of stringStaffKeys) {
    if (patch[key] !== undefined) {
      const val = typeof patch[key] === "string" ? patch[key].trim() : ""
      staffData[key] = val || null
    }
  }
  if (parsedDob !== undefined) staffData.dateOfBirth = parsedDob
  if (parsedGender !== undefined) staffData.gender = parsedGender
  if (parsedBloodGroup !== undefined) staffData.bloodGroup = parsedBloodGroup

  const needsExtendedStaff = Object.keys(staffData).some((key) => key !== "phone")
  if (needsExtendedStaff && !profile.extendedProfileFieldsAvailable) {
    throw new Error("Personal and contact profile fields require the teacher profile migration on this development database.")
  }

  const staff =
    Object.keys(staffData).length > 0 && profile.extendedProfileFieldsAvailable
      ? await ensureLinkedStaffRecord(teacher, user, institutionId)
      : null

  await prisma.$transaction(async (tx: any) => {
    if (typeof patch.phone === "string") {
      await tx.users.updateMany({
        where: { id: teacher.userId, institutionId },
        data: { phone: patch.phone.trim(), updatedAt: new Date() },
      })
    }
    if (staff?.id && Object.keys(staffData).length) {
      await tx.staff.updateMany({
        where: { id: staff.id, institutionId },
        data: { ...staffData, updatedAt: new Date() },
      })
    }
  })
  invalidateTeacherSessionCache(institutionId)
  return getTeacherProfile(teacher.id)
}

const TEACHER_PROFILE_CORRECTION_FIELDS = new Set([
  "fullName", "employeeCode", "designation", "departmentName", "employmentType",
  "joiningDate", "employmentStatus", "email", "gender", "dateOfBirth", "bloodGroup",
  "nationality", "maritalStatus", "experienceYears", "previousInstitution",
  "reportingManager", "staffCategory", "qualification",
])

export async function requestTeacherProfileCorrection(
  fieldName: string,
  requestedValue: string,
  reason: string
): Promise<TeacherProfile> {
  const resolved = await resolveActiveTeacher()
  if (!TEACHER_PROFILE_CORRECTION_FIELDS.has(fieldName)) throw new Error("This profile field cannot be submitted for correction.")
  const cleanValue = requestedValue.trim()
  const cleanReason = reason.trim()
  if (!cleanValue || cleanValue.length > 500 || cleanReason.length < 5 || cleanReason.length > 2000) {
    throw new Error("Provide a requested value of up to 500 characters and a reason of 5 to 2000 characters.")
  }
  const profile = await getTeacherProfile(resolved.teacher.id)
  if (!profile.extendedProfileFieldsAvailable) {
    throw new Error("Correction requests require the teacher profile migration on this development database.")
  }
  const staff = await ensureLinkedStaffRecord(
    resolved.teacher,
    resolved.user,
    resolved.institutionId
  )
  await prisma.teacherProfileCorrectionRequest.create({
    data: {
      institutionId: resolved.institutionId,
      staffId: staff.id,
      requestedByUserId: resolved.user.id,
      fieldName,
      currentValue: String((profile as any)[fieldName] ?? "") || null,
      requestedValue: cleanValue,
      reason: cleanReason,
      status: "PENDING",
    },
  })
  return getTeacherProfile(resolved.teacher.id)
}

export async function uploadTeacherDocument(
  input: UploadTeacherDocumentInput
): Promise<TeacherProfile> {
  const resolved = await resolveActiveTeacher()
  const docType = input.documentType.trim()
  const title = input.title.trim()
  const fileName = input.fileName.trim()
  const fileUrl = input.fileUrl.trim()

  if (!ALLOWED_TEACHER_DOCUMENT_TYPES.has(docType)) {
    throw new Error("Unsupported document category selected.")
  }
  if (title.length < 2 || title.length > 160) {
    throw new Error("Document title must be between 2 and 160 characters.")
  }
  if (!fileName || fileName.length > 200) {
    throw new Error("A valid document filename is required.")
  }
  if (!fileUrl.startsWith("/api/shared/files?") && !/^https:\/\//i.test(fileUrl)) {
    throw new Error("Invalid uploaded document reference URL.")
  }

  const profile = await getTeacherProfile(resolved.teacher.id)
  if (!profile.extendedProfileFieldsAvailable) {
    throw new Error("Document uploads require the teacher profile migration on this development database.")
  }
  const staff = await ensureLinkedStaffRecord(
    resolved.teacher,
    resolved.user,
    resolved.institutionId
  )
  await prisma.teacherDocument.create({
    data: {
      institutionId: resolved.institutionId,
      staffId: staff.id,
      documentType: docType,
      title,
      fileName,
      fileUrl,
      status: "PENDING",
      uploadedAt: new Date(),
    },
  })
  return getTeacherProfile(resolved.teacher.id)
}

export async function getClassAllocations(
  teacherId?: string,
  academicYearId?: string
): Promise<ClassAllocation[]> {
  const resolved = await resolveActiveTeacher(teacherId)
  const { teacher, institutionId } = resolved
  const allocKey = `${institutionId}|${teacher.id}|${academicYearId || ""}`

  const cachedAlloc = classAllocCache.get(allocKey)
  if (cachedAlloc && Date.now() - cachedAlloc.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedAlloc.data)
  }
  const existingFlight = inFlightClassAlloc.get(allocKey)
  if (existingFlight) {
    return clone(await existingFlight)
  }

  const computePromise = (async (): Promise<ClassAllocation[]> => {
  try {
  let currentAY: { id: string; startDate: Date } | null = null
  let slots: any[] = []
  try {
    const [ayRes, slotsRes] = await Promise.all([
      getScopedCurrentAcademicYear(institutionId),
      getScopedTeacherSlots(teacher.id, institutionId),
    ])
    currentAY = ayRes
    slots = slotsRes
  } catch (err) {
    console.warn("[getClassAllocations] DB query error:", err)
  }
  const resolvedAcademicYearId = academicYearId ?? currentAY?.id ?? "active-academic-year"
  const attendanceStartDate = currentAY?.startDate ?? new Date(Date.now() - 180 * 86400 * 1000)

  // Group by distinct (semester, section)
  const classMap = new Map<
    string,
    {
      courseId: string
      semester: number
      section: string
      roomNo: string
      dbClassName?: string
      dbSectionId?: string
    }
  >()

  for (const s of slots) {
    const secName = cleanSectionCode(s.sectionRel?.name || s.section || "A")
    const key = `${s.semester}-${secName}`
    if (!classMap.has(key)) {
      classMap.set(key, {
        courseId: s.courseId,
        semester: s.semester,
        section: secName,
        roomNo: s.roomNumber,
        dbClassName: s.sectionRel?.class?.name || undefined,
        dbSectionId: s.sectionRel?.id || undefined,
      })
    }
  }

  // Fallback for Class Teachers / HoDs whose timetable slots are not yet mapped
  if (
    classMap.size === 0 &&
    (resolved.isAdmin ||
      resolved.activeRole === "class_teacher" ||
      resolved.activeRole === "hod" ||
      resolved.availableRoles?.includes("class_teacher") ||
      resolved.availableRoles?.includes("hod"))
  ) {
    try {
      const studentGroups = await prisma.students.groupBy({
        by: ["currentSemester", "currentSection"],
        where: { institutionId, status: "ACTIVE" },
        orderBy: [{ currentSemester: "asc" }, { currentSection: "asc" }],
      })
      for (const grp of studentGroups as any[]) {
        const sem = Number(grp.currentSemester ?? 1)
        const sec = String(grp.currentSection || "A").toUpperCase()
        const key = `${sem}-${sec}`
        if (!classMap.has(key)) {
          classMap.set(key, {
            courseId: `cls-${sem}`,
            semester: sem,
            section: sec,
            roomNo: "Room 101",
          })
        }
      }
    } catch {}
  }

  // If no slots or student cohorts exist, return empty allocations
  if (classMap.size === 0) {
    return []
  }

  const classItems = Array.from(classMap.values())
  const classMetricsMap = new Map<string, { count: number; averageAttendancePercent: number | null }>()
  for (const item of classItems) {
    classMetricsMap.set(`${item.semester}-${item.section}`, {
      count: 0,
      averageAttendancePercent: null,
    })
  }

  try {
    const { students: allEnrolledStudents, records: allRecords } =
      await loadSharedSectionAttendancePool(
        institutionId,
        classItems.map((item) => ({
          semester: item.semester,
          section: item.section,
        })),
        attendanceStartDate
      )

    const studentsByClassKey = new Map<string, string[]>()
    for (const s of allEnrolledStudents) {
      const key = `${s.currentSemester}-${s.currentSection}`
      const list = studentsByClassKey.get(key) || []
      list.push(s.id)
      studentsByClassKey.set(key, list)
    }

    const recordsByStudentId = new Map<string, any[]>()
    for (const rec of allRecords) {
      const list = recordsByStudentId.get(rec.studentId) || []
      list.push(rec)
      recordsByStudentId.set(rec.studentId, list)
    }

    for (const item of classItems) {
      const key = `${item.semester}-${item.section}`
      const studentIds = studentsByClassKey.get(key) || []
      const classRecords: any[] = []
      for (const sid of studentIds) {
        const recs = recordsByStudentId.get(sid)
        if (recs) classRecords.push(...recs)
      }
      const calc = classRecords.length > 0 ? calculateAttendance(classRecords) : null
      classMetricsMap.set(key, {
        count: studentIds.length,
        averageAttendancePercent: calc && calc.hasData ? calc.percentage : null,
      })
    }
  } catch (err) {
    console.warn("[getClassAllocations] attendance query error:", err)
  }

  const classMetrics = classItems.map(
    (item) => classMetricsMap.get(`${item.semester}-${item.section}`) || { count: 0, averageAttendancePercent: null }
  )

  let homeroomSectionIds = new Set<string>()
  if (isUuid(institutionId) && isUuid(resolved.user.id)) {
    try {
      const staffRec = await prisma.staff.findFirst({
        where: { institutionId, userId: resolved.user.id },
        select: { id: true },
      })
      if (staffRec?.id) {
        const ctSecs = await prisma.section.findMany({
          where: { institutionId, classTeacherStaffId: staffRec.id, status: "ACTIVE" },
          select: { id: true },
        })
        homeroomSectionIds = new Set(ctSecs.map((c: { id: string }) => c.id))
      }
    } catch {}
  }

  const parsedHomeroom = resolved.homeroomClass
    ? parseSectionId(resolved.homeroomClass)
    : null

  const results: ClassAllocation[] = classItems.map((item, index) => {
    const { grade, classId, className, sectionId, cleanSection } = formatSectionIdentifiers(
      item.semester,
      item.section
    )
    const metric = classMetrics[index] ?? { count: 0, averageAttendancePercent: null }
    const isClassTeacher = Boolean(
      (item.dbSectionId && homeroomSectionIds.has(item.dbSectionId)) ||
      (parsedHomeroom &&
        parsedHomeroom.semester === item.semester &&
        parsedHomeroom.section.toUpperCase() === cleanSection.toUpperCase()) ||
      (item.semester === 1 && cleanSection === "A" && teacher.designation?.toLowerCase().includes("class teacher")) ||
      (teacher.designation?.toLowerCase().includes("class teacher") && teacher.designation?.includes(`${grade}-${cleanSection}`))
    )

    return {
      id: `ca-${grade}${cleanSection.toLowerCase()}`,
      institutionId,
      academicYearId: resolvedAcademicYearId,
      teacherId: teacher.id,
      classId,
      className: item.dbClassName || className,
      sectionId,
      section: cleanSection,
      role: isClassTeacher ? "class_teacher" : "subject_teacher",
      studentCount: metric.count,
      roomNo: item.roomNo,
      averageAttendancePercent: metric.averageAttendancePercent,
    }
  })

  setBoundedMap(classAllocCache, allocKey, { data: results, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return results
  } finally {
    inFlightClassAlloc.delete(allocKey)
  }
  })()

  inFlightClassAlloc.set(allocKey, computePromise)
  return clone(await computePromise)
}

export async function getSubjectAllocations(
  teacherId?: string,
  academicYearId?: string
): Promise<SubjectAllocation[]> {
  const resolved = await resolveActiveTeacher(teacherId)
  const { teacher, institutionId } = resolved

  let currentAY: { id: string } | null = null
  let slots: any[] = []
  try {
    const [ayRes, slotsRes] = await Promise.all([
      academicYearId ? Promise.resolve(null) : getScopedCurrentAcademicYear(institutionId),
      getScopedTeacherSlots(teacher.id, institutionId),
    ])
    currentAY = ayRes
    slots = slotsRes
  } catch (err) {
    console.warn("[getSubjectAllocations] DB query error:", err)
  }
  const resolvedAcademicYearId = academicYearId ?? currentAY?.id ?? "active-academic-year"

  // Map distinct (subjectId, semester, section)
  const allocMap = new Map<
    string,
    {
      subjectId: string
      subjectCode: string
      subjectName: string
      isElective: boolean
      semester: number
      section: string
      dbClassName?: string
      count: number
      slots: Array<{ startTime?: string | null; endTime?: string | null }>
    }
  >()

  for (const s of slots) {
    const sub = s.subject ?? s.subjects
    if (!sub) continue
    const cleanSec = cleanSectionCode(s.sectionRel?.name || s.section || "A")
    const dbClassName = s.sectionRel?.class?.name || sub.course?.name || undefined
    const key = `${s.subjectId}-${s.semester}-${cleanSec}`
    const existing = allocMap.get(key)
    if (existing) {
      existing.count += 1
      if (!existing.dbClassName && dbClassName) existing.dbClassName = dbClassName
      existing.slots.push({ startTime: s.startTime, endTime: s.endTime })
    } else {
      allocMap.set(key, {
        subjectId: s.subjectId,
        subjectCode: sub.code,
        subjectName: sub.name,
        isElective: sub.isElective,
        semester: s.semester,
        section: cleanSec,
        dbClassName,
        count: 1,
        slots: [{ startTime: s.startTime, endTime: s.endTime }],
      })
    }
  }

  // Fallback for Class Teachers / HoDs when timetable slots are empty
  if (
    allocMap.size === 0 &&
    (resolved.isAdmin ||
      resolved.activeRole === "class_teacher" ||
      resolved.activeRole === "hod" ||
      resolved.availableRoles?.includes("class_teacher") ||
      resolved.availableRoles?.includes("hod"))
  ) {
    try {
      const subjects = await prisma.subjects.findMany({
        where: { institutionId },
        orderBy: { code: "asc" },
        take: 25,
      })
      for (const sub of subjects as any[]) {
        const key = `${sub.id}-${sub.semester ?? 1}-A`
        if (!allocMap.has(key)) {
          allocMap.set(key, {
            subjectId: sub.id,
            subjectCode: sub.code,
            subjectName: sub.name,
            isElective: Boolean(sub.isElective),
            semester: sub.semester ?? 1,
            section: "A",
            count: 0,
            slots: [],
          })
        }
      }
    } catch {}
  }

  const results: SubjectAllocation[] = []

  for (const item of allocMap.values()) {
    const { grade, classId, className, sectionId, cleanSection } = formatSectionIdentifiers(
      item.semester,
      item.section
    )
    const allocId = `sa-${grade}${cleanSection.toLowerCase()}-${item.subjectCode.toLowerCase()}`

    results.push({
      id: allocId,
      institutionId,
      academicYearId: resolvedAcademicYearId,
      teacherId: teacher.id,
      classId,
      className: item.dbClassName || className,
      sectionId,
      section: cleanSection,
      subjectId: item.subjectId,
      subjectCode: item.subjectCode,
      subjectName: item.subjectName,
      weeklyHours: item.slots.length > 0 ? computeWeeklyTeachingHours(item.slots) : 0,
      weeklyPeriods: item.count,
      syllabusCompletionPercent: 0,
      isElective: item.isElective,
      isLab: false,
    })
  }

  return results
}

// ---------------------------------------------------------------------------
// Timetable & Student Roster (Live Database with Multi-Tenant Filtering)
// ---------------------------------------------------------------------------
function getDayNamesInDateRange(fromDate?: string, toDate?: string): Set<TimetableDay> | null {
  if (!fromDate || !toDate) return null
  const start = new Date(`${fromDate.slice(0, 10)}T00:00:00Z`)
  const end = new Date(`${toDate.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null
  const names: TimetableDay[] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
  const covered = new Set<TimetableDay>()
  const cursor = new Date(start)
  for (let i = 0; i < 7 && cursor <= end; i++) {
    covered.add(names[cursor.getUTCDay()])
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return covered
}

function getReportingDayAndMinutes(now = new Date()): { day: TimetableDay; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FEE_REPORTING_TIMEZONE,
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now)
  const weekday = parts.find((p) => p.type === "weekday")?.value as TimetableDay | undefined
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0")
  return {
    day: weekday || "Monday",
    minutes: hour * 60 + minute,
  }
}

export async function getWeeklyTimetable(
  teacherId?: string,
  day?: TimetableDay
): Promise<TimetableSlot[]> {
  const { teacher, institutionId } = await resolveActiveTeacher(teacherId)
  const ttKey = `${institutionId}|${teacher.id}|${typeof day === "string" ? day : ""}`
  const cachedTT = timetableCache.get(ttKey)
  if (cachedTT && Date.now() - cachedTT.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedTT.data)
  }

  let currentAY: { id: string } | null = null
  let currentYearSlots: any[] = []
  let dbSlots: any[] = []
  let configuredPeriods: Array<{ periodNumber: number; startTime: string; endTime: string }> = []
  let activeSubstitutions: any[] = []
  try {
    const todayIso = getReportingDateString()
    const isSchool = await isSchoolInstitutionId(institutionId)
    const [ayRes, slotsRes, subRes, dbSubs] = await Promise.all([
      getScopedCurrentAcademicYear(institutionId),
      getScopedTeacherSlots(teacher.id, institutionId),
      prisma.approval_requests.findMany({
        where: {
          institutionId,
          requestType: "TIMETABLE_SUBSTITUTION",
          status: "ACTIVE",
        },
        select: { requestedDataJson: true },
        take: 100,
      }).catch(() => []),
      isSchool && typeof (prisma as any).timetableSubstitution?.findMany === "function"
        ? (prisma as any).timetableSubstitution.findMany({
            where: {
              institutionId,
              status: { not: "CANCELLED" },
              OR: [
                { originalTeacherId: teacher.id },
                { substituteTeacherId: teacher.id },
              ],
            },
            include: {
              originalTeacher: { select: { id: true, user: { select: { name: true } } } },
              substituteTeacher: { select: { id: true, user: { select: { name: true } } } },
            },
            orderBy: { date: "desc" },
            take: 100,
          }).catch(() => [])
        : Promise.resolve([]),
    ])
    currentAY = ayRes
    if (isSchool && isUuid(institutionId) && currentAY?.id && isUuid(currentAY.id)) {
      configuredPeriods = await prisma.periodConfig.findMany({
        where: { institutionId, academicYearId: currentAY.id, isActive: true },
        select: { periodNumber: true, startTime: true, endTime: true },
        orderBy: { periodNumber: "asc" },
      }).catch(() => [])
    }
    currentYearSlots = currentAY?.id && currentAY.id !== "active-academic-year"
      ? slotsRes.filter((s: any) => !s.academicYearId || s.academicYearId === currentAY?.id)
      : slotsRes
    dbSlots = typeof day === "string" && day
      ? currentYearSlots.filter((s: any) => String(s.dayOfWeek || "").toUpperCase() === day.toUpperCase())
      : currentYearSlots
    const legacySubs = (subRes || [])
      .map((r: any) => {
        try {
          return JSON.parse(r.requestedDataJson)
        } catch {
          return null
        }
      })
      .filter(
        (sub: any) =>
          sub &&
          (!sub.fromDate || sub.fromDate <= todayIso) &&
          (!sub.toDate || sub.toDate >= todayIso)
      )
    const normalizedDbSubs = (dbSubs || [])
      .map((sub: any) => {
        const subDate = sub.date ? new Date(sub.date).toISOString().slice(0, 10) : todayIso
        return {
          slotId: sub.timetableSlotId,
          absentTeacherId: sub.originalTeacherId,
          absentTeacherName: sub.originalTeacher?.user?.name || "Faculty",
          substituteTeacherId: sub.substituteTeacherId,
          substituteTeacherName: sub.substituteTeacher?.user?.name || "Substitute Faculty",
          fromDate: subDate,
          toDate: subDate,
        }
      })
      .filter((sub: any) => sub.toDate >= todayIso || sub.fromDate === todayIso)
    activeSubstitutions = [...normalizedDbSubs, ...legacySubs]
  } catch (err) {
    console.warn("[getWeeklyTimetable] DB query error:", err)
  }
  const academicYearId = currentAY?.id ?? "active-academic-year"

  // Build consistent period numbering across all days by matching PeriodConfig time
  // windows first, or otherwise ordering distinct (startTime, endTime) slots chronologically.
  const periodNumberByTimeKey = new Map<string, number>()
  for (const p of configuredPeriods) {
    const key = `${String(p.startTime || "").trim()}__${String(p.endTime || "").trim()}`
    if (p.startTime && p.endTime && !periodNumberByTimeKey.has(key)) {
      periodNumberByTimeKey.set(key, p.periodNumber)
    }
  }
  const unmappedTimeWindows = Array.from(
    new Set(
      currentYearSlots
        .filter((s: any) => s.periodConfig?.periodNumber == null)
        .map((s: any) => `${String(s.startTime || "").trim()}__${String(s.endTime || "").trim()}`)
        .filter((key) => !periodNumberByTimeKey.has(key))
    )
  ).sort((a, b) => {
    const [aStart, aEnd] = a.split("__")
    const [bStart, bEnd] = b.split("__")
    const diff = (parseTimeToMinutes(aStart) ?? 9999) - (parseTimeToMinutes(bStart) ?? 9999)
    if (diff !== 0) return diff
    return (parseTimeToMinutes(aEnd) ?? 9999) - (parseTimeToMinutes(bEnd) ?? 9999)
  })
  const usedNumbers = new Set(periodNumberByTimeKey.values())
  let nextSlotNumber = 1
  for (const key of unmappedTimeWindows) {
    while (usedNumbers.has(nextSlotNumber)) nextSlotNumber += 1
    periodNumberByTimeKey.set(key, nextSlotNumber)
    usedNumbers.add(nextSlotNumber)
  }

  const dayMap: Record<string, TimetableDay> = {
    MONDAY: "Monday",
    TUESDAY: "Tuesday",
    WEDNESDAY: "Wednesday",
    THURSDAY: "Thursday",
    FRIDAY: "Friday",
    SATURDAY: "Saturday",
    SUNDAY: "Sunday",
  }

  const slots: TimetableSlot[] = dbSlots.map((s: any) => {
    const rawDay = String(s.dayOfWeek || "MONDAY").toUpperCase()
    const dayName: TimetableDay = dayMap[rawDay] ?? (s.dayOfWeek as TimetableDay) ?? "Monday"
    const timeKey = `${String(s.startTime || s.periodConfig?.startTime || "").trim()}__${String(s.endTime || s.periodConfig?.endTime || "").trim()}`
    const period = Number(s.periodConfig?.periodNumber ?? periodNumberByTimeKey.get(timeKey) ?? 1)

    const classId = s.sectionRel?.classId || s.courseId || ""
    const className = s.sectionRel?.class?.name || s.subject?.course?.name || "Class not recorded"
    const sectionId = s.sectionRel?.id || s.sectionId || ""

    const matchedSub = activeSubstitutions.find((sub: any) => {
      if (sub.absentTeacherId !== teacher.id && sub.substituteTeacherId !== teacher.id) {
        return false
      }
      if (sub.slotId && sub.slotId !== s.id) return false
      if (sub.day && String(sub.day).toLowerCase() !== dayName.toLowerCase()) return false
      if (sub.period != null && Number(sub.period) !== period) return false
      const coveredDays = getDayNamesInDateRange(sub.fromDate, sub.toDate)
      if (coveredDays && !coveredDays.has(dayName)) return false
      return true
    })
    const isCovering = matchedSub?.substituteTeacherId === teacher.id
    const isAbsent = matchedSub?.absentTeacherId === teacher.id

    return {
      id: s.id,
      institutionId,
      academicYearId,
      teacherId: teacher.id,
      day: dayName,
      period,
      periodNumberRecorded: s.periodConfig?.periodNumber != null || periodNumberByTimeKey.has(timeKey),
      startTime: s.startTime || s.periodConfig?.startTime || "",
      endTime: s.endTime || s.periodConfig?.endTime || "",
      subjectId: s.subjectId ?? s.subject?.id ?? undefined,
      subjectCode: s.subject?.code ?? s.subjects?.code ?? undefined,
      subject: s.subject?.name ?? s.subjects?.name ?? "Subject not recorded",
      classId,
      className,
      sectionId,
      section: s.sectionRel?.name || s.section || "Section not recorded",
      room: s.roomNumber || "",
      isSubstituted: Boolean(matchedSub),
      status: String(s.status || "ACTIVE").toLowerCase() as TimetableSlot["status"],
      isBreak: Boolean(s.periodConfig?.isBreak || String(s.periodConfig?.type || "").toUpperCase() === "BREAK"),
      periodName: s.periodConfig?.name || undefined,
      periodType: s.periodConfig?.type ? String(s.periodConfig.type).toLowerCase() as TimetableSlot["periodType"] : undefined,
      substitutedFor: isCovering
        ? `${matchedSub.absentTeacherName || "Faculty"} (On Leave)`
        : isAbsent
          ? `Covered by ${matchedSub.substituteTeacherName || "Substitute"}`
          : undefined,
      isLab: (s.roomNumber || "").toLowerCase().includes("lab"),
      notes: matchedSub?.handoverNotes || undefined,
    }
  })

  setBoundedMap(timetableCache, ttKey, { data: slots, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return slots
}

export async function getTimetable(
  day?: TimetableDay,
  teacherId?: string
): Promise<TimetableSlot[]> {
  return getWeeklyTimetable(teacherId, day)
}

const sectionRosterCache = new Map<string, { data: StudentRosterItem[]; timestamp: number }>()
const inFlightSectionRoster = new Map<string, Promise<StudentRosterItem[]>>()

export async function getSectionStudents(
  sectionId?: string,
  searchQuery?: string,
  institutionId?: string,
  options?: { includeGuardians?: boolean }
): Promise<StudentRosterItem[]> {
  const resolved = await resolveActiveTeacher(undefined, institutionId)
  const activeTenantId = resolved.institutionId

  let targetSectionId = sectionId || ""
  const activeScope = activeTeacherScope.getStore()
  if (!targetSectionId) {
    if (
      activeScope?.resolvedSectionId &&
      activeScope.resolved.institutionId === activeTenantId &&
      activeScope.resolved.teacher?.id === resolved.teacher?.id
    ) {
      targetSectionId = activeScope.resolvedSectionId
    } else if (resolved.homeroomClass) {
      const parsedHome = parseSectionId(resolved.homeroomClass)
      targetSectionId = formatSectionIdentifiers(parsedHome.semester, parsedHome.section).sectionId
    } else if (isUuid(activeTenantId) && isUuid(resolved.teacher.id)) {
      try {
        const secRecord: any = await prisma.$queryRaw`
          SELECT s.id, s.name
          FROM "Section" s
          WHERE s."institutionId" = ${activeTenantId}::uuid
            AND s."classTeacherStaffId" = ${resolved.teacher.id}::uuid
          LIMIT 1
        `
        if (secRecord && secRecord.length > 0) {
          targetSectionId = `sec-10${(secRecord[0].name || "A").toLowerCase()}`
        }
      } catch {}
    }

    if (!targetSectionId) {
      try {
        const slots = await getScopedTeacherSlots(resolved.teacher.id, activeTenantId)
        if (slots && slots.length > 0) {
          targetSectionId = formatSectionIdentifiers(
            Number(slots[0].semester ?? 1),
            String(slots[0].section || "A")
          ).sectionId
        }
      } catch {}
    }

    if (
      !targetSectionId &&
      (resolved.isAdmin ||
        resolved.activeRole === "class_teacher" ||
        resolved.activeRole === "hod" ||
        resolved.availableRoles?.includes("class_teacher") ||
        resolved.availableRoles?.includes("hod"))
    ) {
      try {
        const firstStudent = await prisma.students.findFirst({
          where: { institutionId: activeTenantId, status: "ACTIVE" },
          orderBy: [{ currentSemester: "asc" }, { currentSection: "asc" }],
          select: { currentSemester: true, currentSection: true },
        })
        if (firstStudent) {
          targetSectionId = formatSectionIdentifiers(
            Number(firstStudent.currentSemester ?? 1),
            String(firstStudent.currentSection || "A")
          ).sectionId
        }
      } catch {}
    }

    if (!targetSectionId) {
      return []
    }
    if (activeScope && activeScope.resolved.institutionId === activeTenantId) {
      activeScope.resolvedSectionId = targetSectionId
    }
  }

  const isCacheable = !searchQuery?.trim()
  const cacheKey = `${activeTenantId}|${targetSectionId}|guardians:${Boolean(options?.includeGuardians)}`
  const now = Date.now()

  if (isCacheable) {
    const scopedRoster = activeScope?.sectionRosters?.get(cacheKey)
    if (scopedRoster && activeScope?.resolved.institutionId === activeTenantId) {
      return scopedRoster
    }
    const cached = sectionRosterCache.get(cacheKey)
    if (cached && now - cached.timestamp < 60_000) {
      return clone(cached.data)
    }
  }

  // TSEC-03: Verify teacher assignment to requested section
  const isAllocated = await checkTeacherSectionAllocation(resolved, targetSectionId)
  if (!isAllocated) {
    console.warn(`[getSectionStudents] Teacher ${resolved.teacher.id} unauthorized for section ${targetSectionId}`)
    return []
  }

  if (isCacheable) {
    if (inFlightSectionRoster.has(cacheKey)) {
      const res = await inFlightSectionRoster.get(cacheKey)!
      return clone(res)
    }
  }

  const fetchPromise = (async (): Promise<StudentRosterItem[]> => {
    try {
      const { semester, section } = parseSectionId(targetSectionId)
      const q = searchQuery?.trim().toLowerCase()
      // TSEC-21: Least privilege - guardian account data is strictly opt-in
      const shouldIncludeGuardians = options?.includeGuardians === true

      // Query live students with multi-tenant institutionId constraint (or reuse shared section pool when unsearched)
      let dbStudents: any[] = []
      let pooledAttendanceRecords: any[] | null = null
      const pool =
        !q && !shouldIncludeGuardians && activeScope?.resolved.institutionId === activeTenantId
          ? activeScope.sectionAttendancePool ??
            (activeScope.sectionAttendancePoolPromise
              ? await activeScope.sectionAttendancePoolPromise.catch(() => null)
              : null)
          : null

      if (pool?.pairs?.has(`${semester}-${section}`)) {
        dbStudents = pool.students.filter(
          (s) => Number(s.currentSemester) === semester && String(s.currentSection || "") === section
        )
        const secIds = new Set(dbStudents.map((s) => s.id))
        pooledAttendanceRecords = pool.records.filter((r) => secIds.has(r.studentId))
      } else {
        try {
          dbStudents = await prisma.students.findMany({
            where: {
              institutionId: activeTenantId,
              currentSemester: semester,
              currentSection: section,
              status: "ACTIVE",
              ...(q
                ? {
                    OR: [
                      { firstName: { contains: q, mode: "insensitive" } },
                      { lastName: { contains: q, mode: "insensitive" } },
                      { rollNumber: { contains: q, mode: "insensitive" } },
                      { admissionNumber: { contains: q, mode: "insensitive" } },
                    ],
                  }
                : {}),
            },
            select: {
              id: true,
              rollNumber: true,
              admissionNumber: true,
              firstName: true,
              lastName: true,
              emergencyContact: true,
              ...(shouldIncludeGuardians
                ? {
                    guardianLinks: {
                      select: {
                        isPrimary: true,
                        relationship: true,
                        guardianAccount: {
                          select: {
                            fullName: true,
                            phone: true,
                          },
                        },
                      },
                    },
                  }
                : {}),
            },
            orderBy: { rollNumber: "asc" },
          })
        } catch (err) {
          console.warn("[getSectionStudents] DB query error:", err)
        }
      }

      let studentAttendanceRecords: any[] = []
      let studentIaRecords: any[] = []
      const standingByStudent = new Map<string, { standing: StandingTag; remark?: string }>()
      const manualDefaulterByStudent = new Map<
        string,
        { status: "defaulter" | "shortage"; reason?: string; updatedBy?: string }
      >()
      if (dbStudents.length > 0) {
        try {
          const studentIds = dbStudents.map((s: any) => s.id)
          const currentAY = pooledAttendanceRecords ? null : await getScopedCurrentAcademicYear(activeTenantId)
          const prismaAttendance =
            (prisma as any).attendance_records ?? (prisma as any).attendanceRecord
          const [attRecs, iaRecs, standingReqs] = await Promise.all([
            pooledAttendanceRecords
              ? Promise.resolve(pooledAttendanceRecords)
              : prismaAttendance.findMany({
                  where: {
                    studentId: { in: studentIds },
                    institutionId: activeTenantId,
                    date: { gte: currentAY!.startDate },
                  },
                  select: {
                    studentId: true,
                    status: true,
                    date: true,
                    subjectId: true,
                    periodNumber: true,
                  },
                }),
            prisma.assessment_records.findMany({
              where: {
                studentId: { in: studentIds },
                institutionId: activeTenantId,
              },
              select: {
                studentId: true,
                marksObtained: true,
                maxMarks: true,
                remarks: true,
              },
              take: 2000,
            }),
            prisma.approval_requests.findMany({
              where: {
                institutionId: activeTenantId,
                requestType: { in: ["SECTION_STANDING", "ATTENDANCE_DEFAULTER"] },
                status: "ACTIVE",
              },
              select: { requestType: true, requestedDataJson: true },
              take: 500,
            }),
          ])
          studentAttendanceRecords = attRecs
          studentIaRecords = iaRecs
          for (const sr of standingReqs as any[]) {
            try {
              const meta = sr.requestedDataJson ? JSON.parse(sr.requestedDataJson) : null
              if (sr.requestType === "ATTENDANCE_DEFAULTER" && meta?.studentId && meta?.manualStatus) {
                const stLower = String(meta.manualStatus).toLowerCase()
                if (stLower === "defaulter" || stLower === "shortage") {
                  manualDefaulterByStudent.set(meta.studentId, {
                    status: stLower,
                    reason: meta.reason || undefined,
                    updatedBy: meta.updatedBy || undefined,
                  })
                }
              } else if (meta?.studentId && meta?.standing) {
                standingByStudent.set(meta.studentId, {
                  standing: meta.standing,
                  remark: meta.remark || undefined,
                })
              }
            } catch {}
          }
        } catch (err) {
          console.warn("[getSectionStudents] attendance/ia query error:", err)
        }
      }

      const attendanceByStudent = new Map<string, any[]>()
      for (const rec of studentAttendanceRecords) {
        if (!attendanceByStudent.has(rec.studentId)) {
          attendanceByStudent.set(rec.studentId, [])
        }
        attendanceByStudent.get(rec.studentId)!.push(rec)
      }

      const iaByStudent = new Map<string, { scored: number; max: number }>()
      for (const rec of studentIaRecords) {
        if (rec.remarks === "ABSENT" || !(rec.maxMarks > 0)) continue
        const agg = iaByStudent.get(rec.studentId) ?? { scored: 0, max: 0 }
        agg.scored += Number(rec.marksObtained || 0)
        agg.max += Number(rec.maxMarks || 0)
        iaByStudent.set(rec.studentId, agg)
      }

      const { classId, className: fallbackClassName, sectionId: normalizedSectionId } = formatSectionIdentifiers(
        semester,
        section
      )
      const className = await resolveDbClassNameForSection(
        activeTenantId,
        semester,
        section,
        fallbackClassName
      )

      const roster: StudentRosterItem[] = dbStudents.map((st: any) => {
        const guardianLinks = st.guardianLinks ?? st.guardian_links
        const primaryGlink =
          guardianLinks?.find((gl: any) => gl.isPrimary) ?? guardianLinks?.[0]
        const guardianAccount = primaryGlink?.guardianAccount ?? primaryGlink?.guardian_accounts

        let relation: "Father" | "Mother" | "Guardian" = "Guardian"
        if (primaryGlink?.relationship === "Father" || primaryGlink?.relationship === "Mother") {
          relation = primaryGlink.relationship
        }

        // TSEC-04 & TSEC-21: Return authentic masked phone or real phone when authorized
        const rawPhone = guardianAccount?.phone ?? st.emergencyContact
        const maskedPhone = rawPhone
          ? rawPhone.length > 5
            ? `${rawPhone.slice(0, 3)}****${rawPhone.slice(-2)}`
            : rawPhone
          : "Not provided"

        const guardianContact: GuardianContact = {
          guardianName: guardianAccount?.fullName ?? "Guardian",
          relation,
          phone: shouldIncludeGuardians && (resolved.activeRole === "class_teacher" || resolved.isAdmin)
            ? (rawPhone || "Not provided")
            : maskedPhone,
        }

        const recordsForStudent = attendanceByStudent.get(st.id) ?? []
        const calc = calculateAttendance(recordsForStudent)
        const attendancePercent = calc.hasData ? calc.percentage : null
        const iaAgg = iaByStudent.get(st.id)
        const iaAverage =
          iaAgg && iaAgg.max > 0 ? Math.round((iaAgg.scored / iaAgg.max) * 100) : 0
        const standingInfo = standingByStudent.get(st.id)
        const manualDefaulter = manualDefaulterByStudent.get(st.id)

        return {
          studentId: st.id,
          rollNo: st.rollNumber,
          admissionNo: st.admissionNumber,
          fullName: `${st.firstName} ${st.lastName}`.trim(),
          photoUrl: undefined,
          classId,
          className,
          sectionId: normalizedSectionId,
          section,
          attendancePercent,
          iaAverage,
          guardianContact,
          // TSEC-04: Do not fabricate synthetic house assignments
          houseOrGroup: (st as any).house || undefined,
          standingTag: standingInfo?.standing,
          standingRemark: standingInfo?.remark,
          manualDefaulterStatus: manualDefaulter?.status,
          manualDefaulterReason: manualDefaulter?.reason,
          manualDefaulterUpdatedBy: manualDefaulter?.updatedBy,
        }
      })

      if (isCacheable) {
        setBoundedMap(sectionRosterCache, cacheKey, { data: roster, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= 60_000)
        if (activeScope && activeScope.resolved.institutionId === activeTenantId) {
          if (!activeScope.sectionRosters) {
            activeScope.sectionRosters = new Map()
          }
          activeScope.sectionRosters.set(cacheKey, roster)
        }
      }
      return roster
    } finally {
      if (isCacheable) {
        inFlightSectionRoster.delete(cacheKey)
      }
    }
  })()

  if (isCacheable) {
    inFlightSectionRoster.set(cacheKey, fetchPromise)
  }
  return fetchPromise
}

// ---------------------------------------------------------------------------
// Attendance Sessions & Submission
// ---------------------------------------------------------------------------
export async function getAttendanceSessions(filters?: {
  sectionId?: string
  date?: string
  institutionId?: string
  take?: number
}): Promise<AttendanceSession[]> {
  const resolved = await resolveActiveTeacher(undefined, filters?.institutionId)
  const activeTenantId = resolved.institutionId
  const activeTeacher = resolved.teacher
  const activeUser = resolved.user

  // TSEC-05 & TSEC-22: Scope attendance records to teacher's assigned subjects unless CT/HoD/Admin
  let allowedSubjectIds: string[] | undefined = undefined
  if (
    !resolved.isAdmin &&
    resolved.activeRole !== "hod" &&
    resolved.activeRole !== "class_teacher" &&
    !resolved.availableRoles?.includes("hod") &&
    !resolved.availableRoles?.includes("class_teacher")
  ) {
    try {
      const slots = await getScopedTeacherSlots(activeTeacher.id, activeTenantId)
      const ids = Array.from(new Set(slots.map((s: any) => s.subjectId).filter(Boolean) as string[]))
      if (ids.length > 0) allowedSubjectIds = ids
    } catch (err) {
      console.warn("[getAttendanceSessions] Timetable slot check error:", err)
    }
  }

  // 1. Fetch live attendance records from database bounded by current academic year
  const filterDate = filters?.date
    ? new Date(`${filters.date}T00:00:00.000Z`)
    : undefined
  const filterDateEnd = filterDate
    ? new Date(filterDate.getTime() + 86400000)
    : undefined

  const currentAY = await getScopedCurrentAcademicYear(activeTenantId)
  const termStartDate = currentAY?.startDate ?? new Date(Date.now() - 180 * 86400 * 1000)

  let dbRecords: any[] = []
  try {
    dbRecords = await prisma.attendance_records.findMany({
      where: {
        institutionId: activeTenantId,
        ...(filterDate && filterDateEnd
          ? { date: { gte: filterDate, lt: filterDateEnd } }
          : { date: { gte: termStartDate } }),
        ...(allowedSubjectIds ? { subjectId: { in: allowedSubjectIds } } : {}),
      },
      take: filters?.take ?? 2500,
      select: {
        id: true,
        studentId: true,
        subjectId: true,
        date: true,
        periodNumber: true,
        status: true,
        remarks: true,
        recordedAt: true,
        student: {
          select: {
            firstName: true,
            lastName: true,
            rollNumber: true,
            currentSemester: true,
            currentSection: true,
          },
        },
        subject: {
          select: {
            name: true,
          },
        },
      },
      orderBy: { date: "desc" },
    })
  } catch (err) {
    console.warn("[getAttendanceSessions] DB query error:", err)
  }

  const todayStr = new Date().toISOString().split("T")[0]
  const activeAYId = currentAY?.id ?? "active-academic-year"

  // Group database attendance records into session cards by date, section, subject, and period
  const sessionGroups = new Map<string, typeof dbRecords>()
  for (const rec of dbRecords) {
    const st = rec.student ?? rec.students
    const dateStr = rec.date ? new Date(rec.date).toISOString().split("T")[0] : todayStr
    const { sectionId } = formatSectionIdentifiers(
      Number(st?.currentSemester ?? 1),
      String(st?.currentSection ?? "A")
    )
    const periodNum = Math.max(1, Number(rec.periodNumber ?? 1))
    const key = `${dateStr}-${sectionId}-${rec.subjectId}-p${periodNum}`
    if (!sessionGroups.has(key)) {
      sessionGroups.set(key, [])
    }
    sessionGroups.get(key)!.push(rec)
  }

  const liveSessions: AttendanceSession[] = []

  for (const records of sessionGroups.values()) {
    const first = records[0]
    const fSt = first.student ?? first.students
    const fSub = first.subject ?? first.subjects
    const dateStr = first.date ? new Date(first.date).toISOString().split("T")[0] : todayStr
    const periodNum = Math.max(1, Number(first.periodNumber ?? 1))
    const { classId, className, sectionId } = formatSectionIdentifiers(
      Number(fSt?.currentSemester ?? 1),
      String(fSt?.currentSection ?? "A")
    )
    const sessionId = `att-${sectionId}-${dateStr.replace(/-/g, "")}-${first.subjectId}-p${periodNum}`

    const presentCount = records.filter((r: any) => {
      const st = r.status.toUpperCase()
      return st === "PRESENT" || st === "ON_DUTY"
    }).length
    const absentCount = records.filter((r: any) => r.status.toUpperCase() === "ABSENT").length
    const lateCount = records.filter((r: any) => r.status.toUpperCase() === "LATE").length
    const onDutyCount = 0

    const mappedRecords: AttendanceRecord[] = records.map((r: any) => {
      const st = r.student ?? r.students
      const rawStatus = String(r.status || "PRESENT").toUpperCase()
      const mappedStatus: AttendanceStatus =
        rawStatus === "ABSENT"
          ? "absent"
          : rawStatus === "LATE"
            ? "late"
            : rawStatus === "EXCUSED" || rawStatus === "ON_LEAVE" || rawStatus === "MEDICAL"
              ? "excused"
              : "present"
      return {
        id: r.id,
        sessionId,
        studentId: r.studentId,
        rollNo: st?.rollNumber ?? "01",
        studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
        status: mappedStatus,
        remarks: r.remarks ?? undefined,
        markedAt: r.recordedAt ? new Date(r.recordedAt).toISOString() : new Date().toISOString(),
      }
    })

    liveSessions.push({
      id: sessionId,
      institutionId: activeTenantId,
      academicYearId: activeAYId,
      teacherId: activeTeacher?.id || "faculty",
      classId,
      className,
      sectionId,
      section: fSt?.currentSection ?? "A",
      subjectId: first.subjectId,
      subjectName: fSub?.name ?? "Subject",
      date: dateStr,
      period: periodNum,
      totalStudents: records.length,
      presentCount,
      absentCount,
      lateCount,
      onDutyCount,
      status: "submitted",
      editWindowOpen: true,
      editWindowClosesAt: `${dateStr}T17:00:00+05:30`,
      records: mappedRecords,
      auditHistory: [
        {
          id: `aud-${sessionId}-1`,
          timestamp: first.recordedAt.toISOString(),
          actorId: activeTeacher?.id || "faculty",
          actorName: activeUser?.fullName || "Faculty Member",
          action: "submitted",
          summary: `Submitted attendance: ${presentCount} present, ${absentCount} absent, ${lateCount} late.`,
        },
      ],
    })
  }

  const all = liveSessions.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  )

  return all.filter((session) => {
    if (filters?.sectionId && session.sectionId !== filters.sectionId) {
      return false
    }
    if (filters?.date && session.date !== filters.date) {
      return false
    }
    return true
  })
}

export async function getAttendanceSession(
  sessionId: string
): Promise<AttendanceSession | null> {
  const sessions = await getAttendanceSessions()
  const found = sessions.find((s) => s.id === sessionId)
  return found ?? null
}

export async function submitAttendance(
  input: SubmitAttendanceInput
): Promise<AttendanceSession> {
  const resolved = await resolveActiveTeacher()
  const { teacher, user, institutionId } = resolved
  const activeTenantId = institutionId
  const nowIso = new Date().toISOString()

  // TSEC-06: Strict validation of date format
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || isNaN(new Date(input.date).getTime())) {
    throw new TeacherAuthError("Invalid date format. Expected YYYY-MM-DD.", "BAD_REQUEST", 400)
  }
  const sessionDate = new Date(`${input.date}T00:00:00.000Z`)

  // TSEC-06: Validate attendance records input
  if (!Array.isArray(input.records) || input.records.length === 0) {
    throw new TeacherAuthError("No student attendance records provided.", "BAD_REQUEST", 400)
  }

  const ALLOWED_STATUSES = new Set(["present", "absent", "late", "excused"])
  for (const r of input.records) {
    if (!r.studentId) {
      throw new TeacherAuthError("Missing student ID in attendance record.", "BAD_REQUEST", 400)
    }
    if (!ALLOWED_STATUSES.has(r.status.toLowerCase())) {
      throw new TeacherAuthError(
        `Invalid attendance status: '${r.status}'. Allowed: ${Array.from(ALLOWED_STATUSES).join(", ")}`,
        "BAD_REQUEST",
        400
      )
    }
  }

  // Duplicate student check
  const studentIds = input.records.map((r) => r.studentId)
  if (new Set(studentIds).size !== studentIds.length) {
    throw new TeacherAuthError("Duplicate student IDs found in attendance submission.", "BAD_REQUEST", 400)
  }

  // TSEC-06 & TSEC-09: Validate section, subject, enrollment, and existing session status concurrently
  const resolvedPeriod = Math.max(1, Number(input.period ?? 1))
  const sessionDayStart = sessionDate
  const sessionDayEnd = new Date(sessionDayStart.getTime() + 86400000)
  const { semester, section } = parseSectionId(input.sectionId)
  const expectedSessionId =
    input.sessionId ??
    `att-${input.sectionId}-${input.date.replace(/-/g, "")}-p${resolvedPeriod}`
  const [
    isSectionAlloc,
    isSubjAlloc,
    validStudents,
    resolvedSubjectObj,
    prefetchedEnrollments,
  ] = await Promise.all([
    checkTeacherSectionAllocation(resolved, input.sectionId),
    input.subjectId
      ? checkTeacherSubjectAllocation(resolved, input.subjectId)
      : Promise.resolve(true),
    prisma.students.findMany({
      where: {
        institutionId: activeTenantId,
        id: { in: studentIds },
        currentSemester: semester,
        currentSection: { equals: section, mode: "insensitive" },
        status: "ACTIVE",
      },
      select: { id: true },
    }),
    input.subjectId
      ? prisma.subjects.findFirst({
          where: { id: input.subjectId, institutionId: activeTenantId },
          select: { id: true },
        })
      : prisma.timetable_slots.findFirst({
          where: {
            institutionId: activeTenantId,
            teacherId: teacher.id,
            semester,
            section: { equals: section, mode: "insensitive" },
            ...(input.period ? { periodConfig: { periodNumber: resolvedPeriod } } : {}),
          },
          select: { subjectId: true },
        }),
    prisma.enrollments.findMany({
      where: {
        institutionId: activeTenantId,
        studentId: { in: studentIds },
      },
      select: { id: true, studentId: true },
      orderBy: { enrolledDate: "desc" },
    }),
  ])

  if (!isSectionAlloc) {
    throw new TeacherAuthError(`Forbidden: You are not assigned to class section ${input.sectionId}.`, "FORBIDDEN", 403)
  }

  if (input.subjectId && !isSubjAlloc) {
    throw new TeacherAuthError(`Forbidden: You are not assigned to teach subject ${input.subjectId}.`, "FORBIDDEN", 403)
  }

  const validStudentIdSet = new Set(validStudents.map((s: any) => s.id))
  const invalidStudentIds = studentIds.filter((id) => !validStudentIdSet.has(id))
  if (invalidStudentIds.length > 0) {
    throw new TeacherAuthError(
      `Invalid submission: ${invalidStudentIds.length} student(s) are not actively enrolled in section ${section} (Semester ${semester}).`,
      "BAD_REQUEST",
      400
    )
  }

  let resolvedSubjectId: string | undefined = undefined
  if (input.subjectId) {
    if (!resolvedSubjectObj) {
      throw new TeacherAuthError(`Subject '${input.subjectId}' not found in this institution.`, "BAD_REQUEST", 400)
    }
    resolvedSubjectId = input.subjectId
  } else {
    if ((resolvedSubjectObj as any)?.subjectId) {
      resolvedSubjectId = (resolvedSubjectObj as any).subjectId
    } else {
      throw new TeacherAuthError("Subject ID is required for recording attendance.", "BAD_REQUEST", 400)
    }
  }

  const subjectScopedSessionId = `att-${input.sectionId}-${input.date.replace(/-/g, "")}-${resolvedSubjectId}-p${resolvedPeriod}`
  // Lightweight existence check (no 200-row full scan)
  const [existingRecord, existingAudit] = await Promise.all([
    prisma.attendance_records.findFirst({
      where: {
        institutionId: activeTenantId,
        date: { gte: sessionDayStart, lt: sessionDayEnd },
        subjectId: resolvedSubjectId,
        periodNumber: resolvedPeriod,
        studentId: { in: studentIds },
        status: { not: "EXCUSED" },
      },
      select: { id: true },
    }),
    prisma.audit_logs.findFirst({
      where: {
        institutionId: activeTenantId,
        entityType: "ATTENDANCE_SESSION",
        entityId: {
          in: [
            expectedSessionId,
            subjectScopedSessionId,
            `att-${input.sectionId}-${input.date.replace(/-/g, "")}-p${resolvedPeriod}`,
          ],
        },
      },
      orderBy: { createdAt: "desc" },
      select: { newValuesJson: true },
    }),
  ])

  let priorStatus: "draft" | "submitted" | "locked" | null = null
  if (existingAudit?.newValuesJson) {
    try {
      const parsed = JSON.parse(existingAudit.newValuesJson)
      if (parsed?.status === "locked" || parsed?.status === "draft" || parsed?.status === "submitted") {
        priorStatus = parsed.status
      }
    } catch {}
  } else if (existingRecord && input.sessionId) {
    // Only treat as an already-submitted slot when the caller passed an existing sessionId
    // or an audit record exists for that slot; prevents false locks on New Unsaved Session.
    priorStatus = "submitted"
  }

  if (priorStatus === "locked") {
    throw new TeacherAuthError("This attendance session is locked or its edit window has expired.", "FORBIDDEN", 403)
  }
  if (
    priorStatus === "submitted" &&
    input.status === "submitted" &&
    input.sessionId &&
    !input.correctionReason?.trim()
  ) {
    throw new TeacherAuthError("This slot is already submitted. Provide a reason for correction to update it.", "BAD_REQUEST", 400)
  }

  const existing = priorStatus
    ? {
        id: expectedSessionId,
        status: priorStatus,
        editWindowOpen: true,
        editWindowClosesAt: `${input.date}T17:00:00+05:30`,
        auditHistory: [] as AttendanceAuditEntry[],
      }
    : null

  const sessionId =
    existing?.id ??
    input.sessionId ??
    subjectScopedSessionId

  // 2. Accurately calculate tallies
  const presentCount = input.records.filter((r) => r.status === "present").length
  const absentCount = input.records.filter((r) => r.status === "absent").length
  const lateCount = input.records.filter((r) => r.status === "late").length
  const onDutyCount = 0

  const recordIdMap = new Map<string, string>()
  const records: AttendanceRecord[] = input.records.map((rec) => {
    const recId = crypto.randomUUID()
    recordIdMap.set(rec.studentId, recId)
    return {
      id: recId,
      sessionId,
      studentId: rec.studentId,
      rollNo: rec.rollNo,
      studentName: rec.studentName,
      status: rec.status,
      remarks: rec.remarks,
      markedAt: nowIso,
    }
  })

  const isCorrection = existing?.status === "submitted"
  const auditEntry: AttendanceAuditEntry = {
    id: crypto.randomUUID(),
    timestamp: nowIso,
    actorId: teacher.id,
    actorName: user.fullName,
    action: isCorrection
      ? ("updated" as const)
      : input.status === "submitted"
        ? ("submitted" as const)
        : ("updated" as const),
    summary: `${isCorrection ? "Corrected" : input.status === "submitted" ? "Submitted" : "Saved draft"}: ${presentCount} present, ${absentCount} absent, ${lateCount} late.`,
    reason: input.correctionReason?.trim() || undefined,
  }

  const enrollmentMap = new Map<string, string>()
  for (const e of prefetchedEnrollments as any[]) {
    if (!enrollmentMap.has(e.studentId)) {
      enrollmentMap.set(e.studentId, e.id)
    }
  }
  const missingStudentIds = studentIds.filter((id) => !enrollmentMap.has(id))
  if (missingStudentIds.length > 0) {
    const provisioned = await ensureActiveEnrollmentsForStudents(
      prisma,
      activeTenantId,
      missingStudentIds,
      { subjectId: resolvedSubjectId, semester, section }
    )
    for (const [sid, eid] of provisioned.entries()) {
      enrollmentMap.set(sid, eid)
    }
  }
  const missingEnrollment = input.records.find((r) => !enrollmentMap.has(r.studentId))
  if (missingEnrollment) {
    throw new TeacherAuthError(
      `Student ${missingEnrollment.studentName || missingEnrollment.studentId} has no active enrollment record in this institution.`,
      "BAD_REQUEST",
      400
    )
  }

  // 3. Batch delete + insert + audit log inside a minimal transaction
  await prisma.$transaction(async (tx: any) => {
    const dbRecordsToCreate = input.records.map((r) => ({
      id: recordIdMap.get(r.studentId) ?? crypto.randomUUID(),
      institutionId: activeTenantId,
      studentId: r.studentId,
      enrollmentId: enrollmentMap.get(r.studentId)!,
      subjectId: resolvedSubjectId,
      date: sessionDate,
      periodNumber: resolvedPeriod,
      status: r.status.toUpperCase(),
      remarks: r.remarks ?? null,
      recordedAt: new Date(),
    }))

    await Promise.all([
      // Delete prior entries for these students on this date, subject, AND period only (multi-period safe)
      tx.attendance_records.deleteMany({
        where: {
          institutionId: activeTenantId,
          studentId: { in: studentIds },
          date: { gte: sessionDayStart, lt: sessionDayEnd },
          subjectId: resolvedSubjectId,
          periodNumber: resolvedPeriod,
        },
      }),
      tx.audit_logs.create({
        data: {
          id: crypto.randomUUID(),
          institutionId: activeTenantId,
          actorUserId: user.id,
          action: isCorrection ? "UPDATE_ATTENDANCE" : "SUBMIT_ATTENDANCE",
          entityType: "ATTENDANCE_SESSION",
          entityId: sessionId,
          newValuesJson: JSON.stringify({
            sectionId: input.sectionId,
            date: input.date,
            period: resolvedPeriod,
            subjectId: resolvedSubjectId,
            presentCount,
            absentCount,
            lateCount,
            onDutyCount,
            status: input.status,
            correctionReason: input.correctionReason,
          }),
        },
      }),
    ])

    await tx.attendance_records.createMany({
      data: dbRecordsToCreate,
    })
  }, { maxWait: 15000, timeout: 30000 })

  // 4. Update in-memory session store
  const updatedSession: AttendanceSession = {
    id: sessionId,
    institutionId: activeTenantId,
    academicYearId: input.academicYearId || (await resolveCurrentAcademicYearId(activeTenantId)),
    teacherId: teacher.id,
    classId: input.classId,
    className: input.className,
    sectionId: input.sectionId,
    section: input.section,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    date: input.date,
    period: resolvedPeriod,
    totalStudents: records.length,
    presentCount,
    absentCount,
    lateCount,
    onDutyCount,
    status: input.status,
    editWindowOpen: existing?.editWindowOpen ?? true,
    editWindowClosesAt:
      existing?.editWindowClosesAt ?? `${input.date}T17:00:00+05:30`,
    records,
    auditHistory: [...(existing?.auditHistory ?? []), auditEntry],
  }

  await invalidateTeacherDashboardCache(activeTenantId)
  return clone(updatedSession)
}

// ---------------------------------------------------------------------------
// Internal Assessments & Marks Entry (Live Database with Multi-Tenant Filtering)
// ---------------------------------------------------------------------------
export async function getInternalAssessments(filters?: {
  sectionId?: string
  subjectId?: string
  institutionId?: string
}): Promise<InternalAssessment[]> {
  const resolved = await resolveActiveTeacher(undefined, filters?.institutionId)
  const activeTenantId = resolved.institutionId
  const activeTeacher = resolved.teacher
  const iaCacheKey = `${activeTenantId}|${activeTeacher.id}|${resolved.activeRole || "teacher"}|${filters?.sectionId || ""}|${filters?.subjectId || ""}`

  const cachedIA = assessmentsCache.get(iaCacheKey)
  if (cachedIA && Date.now() - cachedIA.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedIA.data)
  }
  const existingIAFlight = inFlightAssessments.get(iaCacheKey)
  if (existingIAFlight) {
    return clone(await existingIAFlight)
  }

  const computeIA = (async (): Promise<InternalAssessment[]> => {
  try {

  // TSEC-02 & TSEC-22: Scope assessments to teacher's assigned subjects unless CT/HoD/Admin
  let allowedSubjectIds: string[] | undefined = undefined
  if (
    !resolved.isAdmin &&
    resolved.activeRole !== "hod" &&
    resolved.activeRole !== "class_teacher" &&
    !resolved.availableRoles?.includes("hod") &&
    !resolved.availableRoles?.includes("class_teacher")
  ) {
    try {
      const slots = await getScopedTeacherSlots(activeTeacher.id, activeTenantId)
      const ids = Array.from(new Set(slots.map((s: any) => s.subjectId).filter(Boolean) as string[]))
      if (ids.length > 0) allowedSubjectIds = ids
    } catch (err) {
      console.warn("[getInternalAssessments] Timetable slot check error:", err)
    }

    if (filters?.subjectId && allowedSubjectIds && !allowedSubjectIds.includes(filters.subjectId)) {
      return []
    }
  }

  // Fetch live assessment records and approval requests with multi-tenant filtering
  let dbAssessmentRecords: any[] = []
  let dbApprovalRequests: any[] = []
  try {
    const [assRes, aprRes] = await Promise.all([
      prisma.assessment_records.findMany({
        where: {
          institutionId: activeTenantId,
          ...(filters?.subjectId
            ? { subjectId: filters.subjectId }
            : allowedSubjectIds
              ? { subjectId: { in: allowedSubjectIds } }
              : {}),
        },
        select: {
          studentId: true,
          subjectId: true,
          assessmentName: true,
          maxMarks: true,
          marksObtained: true,
          weightage: true,
          remarks: true,
          conductedDate: true,
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              rollNumber: true,
              currentSemester: true,
              currentSection: true,
            },
          },
          subject: {
            select: {
              id: true,
              name: true,
              courseId: true,
              course: { select: { name: true } },
            },
          },
        },
        orderBy: { conductedDate: "desc" },
        take: 2000,
      }),
      prisma.approval_requests.findMany({
        where: {
          institutionId: activeTenantId,
          requestType: "INTERNAL_ASSESSMENT",
        },
        select: {
          id: true,
          status: true,
          userId: true,
          adminRemarks: true,
          title: true,
          requestedDataJson: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ])
    dbAssessmentRecords = assRes
    dbApprovalRequests = aprRes
  } catch (err) {
    console.warn("[getInternalAssessments] DB query error:", err)
  }

  const approvalMap = new Map<string, any>()
  const approvalBySection = new Map<string, any>()
  const approvalSectionKey = (subjectId: string, title: string, sectionId: string) =>
    `${subjectId}:::${title.toLowerCase().trim()}:::${sectionId}`
  for (const apr of dbApprovalRequests) {
    const setLatest = (key: string, value: any) => {
      if (!approvalMap.has(key)) approvalMap.set(key, value)
    }
    setLatest(apr.id.replace("apr-ia-", ""), apr)
    if (apr.requestedDataJson) {
      try {
        const parsed = JSON.parse(apr.requestedDataJson)
        if (parsed?.assessmentId) setLatest(String(parsed.assessmentId), apr)
      } catch {}
    }
    if (apr.title) {
      const lowerTitle = apr.title.toLowerCase().trim()
      setLatest(lowerTitle, apr)
      const stripped = lowerTitle.replace(/^ia(\s*(approval|published))?:\s*/i, "").trim()
      if (stripped) setLatest(stripped, apr)
    }
    try {
      const parsed = JSON.parse(apr.requestedDataJson || "{}")
      if (parsed.assessmentId) setLatest(parsed.assessmentId, apr)
      if (parsed.canonicalId) setLatest(parsed.canonicalId, apr)
      if (parsed.title && parsed.subjectId) {
        setLatest(`${parsed.subjectId}:::${String(parsed.title).toLowerCase().trim()}`, apr)
      }
      if (parsed.title && parsed.subjectId && parsed.sectionId) {
        const sectionKey = approvalSectionKey(String(parsed.subjectId), String(parsed.title), String(parsed.sectionId))
        if (!approvalBySection.has(sectionKey)) approvalBySection.set(sectionKey, apr)
      }
    } catch {}
  }

  // Build live assessments from database records
  if (dbAssessmentRecords.length > 0) {
    const groups = new Map<string, typeof dbAssessmentRecords>()
    for (const r of dbAssessmentRecords) {
      const student = r.student ?? r.students
      const sectionKey = `${student?.currentSemester ?? "unknown"}-${String(student?.currentSection ?? "unknown").toLowerCase()}`
      const key = `${r.assessmentName}:::${r.subjectId}:::${sectionKey}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(r)
    }

    const todayStr = new Date().toISOString().slice(0, 10)
    const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)

    const liveAssessments: InternalAssessment[] = Array.from(groups.entries()).map(
      ([, records]) => {
        const first = records[0]
        const sub = first.subject ?? first.subjects
        const course = sub?.course ?? sub?.courses
        const firstSt = first.student ?? first.students
        const grade = (firstSt?.currentSemester ?? 1) === 1 ? "10" : "11"
        const section = firstSt?.currentSection || (filters?.sectionId ? parseSectionId(filters.sectionId).section : "A")
        const inferredSectionId = filters?.sectionId || (firstSt?.currentSection ? `sec-${grade}${firstSt.currentSection.toLowerCase()}` : `sec-${grade}a`)

        const matchingApr =
          approvalBySection.get(approvalSectionKey(first.subjectId, first.assessmentName, inferredSectionId)) ||
          approvalMap.get(`${first.subjectId}:::${first.assessmentName.toLowerCase().trim()}`) ||
          approvalMap.get(`ia-${first.subjectId}-${encodeURIComponent(first.assessmentName).replace(/%/g, "_")}`) ||
          approvalMap.get(first.assessmentName.toLowerCase().trim()) ||
          approvalMap.get(`ia: ${first.assessmentName.toLowerCase().trim()}`)

        let parsedMeta: any = {}
        if (matchingApr?.requestedDataJson) {
          try {
            parsedMeta = JSON.parse(matchingApr.requestedDataJson)
          } catch {}
        }
        const sectionId = parsedMeta?.sectionId || inferredSectionId
        const id = parsedMeta?.assessmentId || parsedMeta?.canonicalId || `ia-${first.subjectId}-${encodeURIComponent(first.assessmentName).replace(/%/g, "_")}-${encodeURIComponent(sectionId)}`

        /* IA marks are published directly by teachers without HoD approval/rejection */
        let status: ApprovalStatus = "draft"
        const correctionNote: string | undefined = undefined
        if (matchingApr) {
          const aprStatus = String(matchingApr.status || "").toUpperCase()
          if (aprStatus === "LOCKED") {
            status = "locked"
          } else if (aprStatus === "APPROVED" || aprStatus === "PUBLISHED") {
            status = "approved"
          } else if (aprStatus === "RETURNED" || aprStatus === "REJECTED") {
            status = records.length > 0 ? "approved" : "draft"
          } else if (aprStatus === "PENDING" || aprStatus === "SUBMITTED") {
            status = "submitted"
          }
        }

        const componentName = parsedMeta?.componentName || "Theory / Written Test"
        const passingMarks = Number(parsedMeta?.passingMarks ?? Math.round(first.maxMarks * 0.4))
        const hasExplicitEnteredList = Array.isArray(parsedMeta?.enteredStudentIds)
        const enteredSet = hasExplicitEnteredList
          ? new Set<string>(parsedMeta.enteredStudentIds.map((item: unknown) => String(item)))
          : null
        const recheckSet = Array.isArray(parsedMeta?.recheckStudentIds)
          ? new Set<string>(parsedMeta.recheckStudentIds.map((item: unknown) => String(item)))
          : new Set<string>()
        const recheckNotesMap: Record<string, string> =
          parsedMeta?.recheckNotes && typeof parsedMeta.recheckNotes === "object"
            ? parsedMeta.recheckNotes
            : {}

        const marks = records.map((r: any, idx: number) => {
          const st = r.student ?? r.students
          const isAbsent = r.remarks === "ABSENT"
          const isUnentered = enteredSet
            ? !enteredSet.has(r.studentId) && !isAbsent
            : status === "draft" && r.marksObtained === 0 && r.remarks === null
          return {
            id: `${id}-m-${idx + 1}`,
            assessmentId: id,
            studentId: r.studentId,
            rollNo: st?.rollNumber ?? "01",
            studentName: st ? `${st.firstName} ${st.lastName}`.trim() : "Student",
            componentName,
            maxMarks: r.maxMarks,
            obtainedMarks: isAbsent || isUnentered ? null : r.marksObtained,
            isAbsent,
            remarks: r.remarks ?? undefined,
            recheckFlagged: recheckSet.has(r.studentId),
            recheckReason: recheckNotesMap[r.studentId] ?? undefined,
            status,
          }
        })

        const marksEntered = marks.filter(
          (m) => Boolean(m.isAbsent) || m.obtainedMarks !== null
        ).length

        const isPublishedStatus = status === "approved" || status === "locked"

        return {
          id,
          institutionId: activeTenantId,
          academicYearId: activeAYId,
          teacherId: activeTeacher?.id || "faculty",
          classId: sub?.courseId || `cls-${grade}`,
          className: course?.name || `Class ${grade}`,
          sectionId: parsedMeta?.sectionId || sectionId,
          section,
          subjectId: first.subjectId,
          subjectName: sub?.name || "Subject",
          title: first.assessmentName,
          componentName,
          maxMarks: first.maxMarks,
          passingMarks,
          weightagePercent: first.weightage || 20,
          conductedDate: first.conductedDate ? new Date(first.conductedDate).toISOString().slice(0, 10) : todayStr,
          mode: parsedMeta?.mode || "OFFLINE",
          venue: parsedMeta?.venue || undefined,
          syllabus: parsedMeta?.syllabus || undefined,
          scheduledTime: parsedMeta?.scheduledTime || undefined,
          status,
          correctionNote,
          correctionRequested: false,
          correctionRequestNote: undefined,
          publishedToStudents: isPublishedStatus,
          totalStudents: records.length,
          marksEnteredCount: marksEntered,
          recheckCount: recheckSet.size,
          marks,
        }
      }
    )

    // Also include IA definitions whose section currently has 0 assessment_records
    const matchedIds = new Set(liveAssessments.map((a) => a.id))
    const matchedKeys = new Set(
      liveAssessments.map((a) => `${a.subjectId}:::${a.title.toLowerCase().trim()}:::${a.sectionId}`)
    )
    for (const apr of dbApprovalRequests) {
      let parsedMeta: any = {}
      try {
        parsedMeta = apr.requestedDataJson ? JSON.parse(apr.requestedDataJson) : {}
      } catch {}
      const aprAssessmentId = String(parsedMeta?.assessmentId || parsedMeta?.canonicalId || apr.id.replace("apr-ia-", ""))
      const subjId = String(parsedMeta?.subjectId || "")
      const secId = String(parsedMeta?.sectionId || filters?.sectionId || "sec-10a")
      const metaTitle = String(parsedMeta?.title || apr.title?.replace(/^IA(\s*(Approval|Published|Correction))?:\s*/i, "") || "")
      if (!subjId || !metaTitle) continue
      if (filters?.subjectId && subjId !== filters.subjectId) continue
      if (allowedSubjectIds && !allowedSubjectIds.includes(subjId)) continue
      const secKey = `${subjId}:::${metaTitle.toLowerCase().trim()}:::${secId}`
      if (matchedIds.has(aprAssessmentId) || matchedKeys.has(secKey)) continue
      matchedIds.add(aprAssessmentId)
      matchedKeys.add(secKey)

      const aprStatus = String(apr.status || "").toUpperCase()
      let status: ApprovalStatus = "draft"
      if (aprStatus === "LOCKED") status = "locked"
      else if (aprStatus === "APPROVED" || aprStatus === "PUBLISHED") status = "approved"
      else if (aprStatus === "RETURNED" || aprStatus === "REJECTED") status = "draft"
      else if (aprStatus === "PENDING" || aprStatus === "SUBMITTED") status = "submitted"

      const parsedSec = parseSectionId(secId)
      const secIdent = formatSectionIdentifiers(parsedSec.semester, parsedSec.section)
      liveAssessments.push({
        id: aprAssessmentId,
        institutionId: activeTenantId,
        academicYearId: activeAYId,
        teacherId: activeTeacher?.id || "faculty",
        classId: parsedMeta?.classId || secIdent.classId,
        className: parsedMeta?.className || secIdent.className,
        sectionId: secId,
        section: parsedMeta?.section || secIdent.cleanSection,
        subjectId: subjId,
        subjectName: parsedMeta?.subjectName || "Subject",
        title: metaTitle,
        componentName: parsedMeta?.componentName || "IA Component",
        maxMarks: Number(parsedMeta?.maxMarks ?? 40),
        passingMarks: Number(parsedMeta?.passingMarks ?? 14),
        weightagePercent: Number(parsedMeta?.weightagePercent ?? 20),
        conductedDate: String(parsedMeta?.conductedDate || todayStr),
        mode: parsedMeta?.mode || "OFFLINE",
        venue: parsedMeta?.venue || undefined,
        syllabus: parsedMeta?.syllabus || undefined,
        scheduledTime: parsedMeta?.scheduledTime || undefined,
        status,
        correctionNote: undefined,
        correctionRequested: false,
        correctionRequestNote: undefined,
        publishedToStudents: status === "approved" || status === "locked",
        totalStudents: 0,
        marksEnteredCount: 0,
        recheckCount: Array.isArray(parsedMeta?.recheckStudentIds) ? parsedMeta.recheckStudentIds.length : 0,
        marks: [],
      })
    }

    const filteredByScope = await Promise.all(liveAssessments.map(async (ia) => {
      if (resolved.isAdmin || resolved.activeRole === "hod") return ia
      const approval = approvalMap.get(ia.id)
      if (approval?.userId === resolved.user.id) return ia
      const [sectionAllowed, subjectAllowed] = await Promise.all([
        checkTeacherSectionAllocation(resolved, ia.sectionId),
        checkTeacherSubjectAllocation(resolved, ia.subjectId),
      ])
      return sectionAllowed && subjectAllowed ? ia : null
    }))
    const filteredIA = filteredByScope.filter((ia): ia is InternalAssessment => ia !== null).filter((ia) => {
      if (filters?.sectionId && ia.sectionId !== filters.sectionId) return false
      if (filters?.subjectId && ia.subjectId !== filters.subjectId) return false
      return true
    })
    setBoundedMap(assessmentsCache, iaCacheKey, { data: filteredIA, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
    return filteredIA
  }

  // When 0 assessment_records exist, still surface IA approval_requests (e.g. 0-enrollment sections)
  if (dbApprovalRequests.length > 0) {
    const todayStr = new Date().toISOString().slice(0, 10)
    const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)
    const synthesized: InternalAssessment[] = []
    const seenIds = new Set<string>()
    for (const apr of dbApprovalRequests) {
      let parsedMeta: any = {}
      try {
        parsedMeta = apr.requestedDataJson ? JSON.parse(apr.requestedDataJson) : {}
      } catch {}
      const aprAssessmentId = String(parsedMeta?.assessmentId || parsedMeta?.canonicalId || apr.id.replace("apr-ia-", ""))
      const subjId = String(parsedMeta?.subjectId || "")
      const secId = String(parsedMeta?.sectionId || filters?.sectionId || "sec-10a")
      const metaTitle = String(parsedMeta?.title || apr.title?.replace(/^IA(\s*(Approval|Published|Correction))?:\s*/i, "") || "")
      if (!subjId || !metaTitle || seenIds.has(aprAssessmentId)) continue
      if (filters?.subjectId && subjId !== filters.subjectId) continue
      if (filters?.sectionId && secId !== filters.sectionId) continue
      if (allowedSubjectIds && !allowedSubjectIds.includes(subjId)) continue
      seenIds.add(aprAssessmentId)

      const aprStatus = String(apr.status || "").toUpperCase()
      let status: ApprovalStatus = "draft"
      if (aprStatus === "LOCKED") status = "locked"
      else if (aprStatus === "APPROVED" || aprStatus === "PUBLISHED") status = "approved"
      else if (aprStatus === "RETURNED" || aprStatus === "REJECTED") status = "returned"
      else if (aprStatus === "PENDING" || aprStatus === "SUBMITTED") status = "submitted"

      const parsedSec = parseSectionId(secId)
      const secIdent = formatSectionIdentifiers(parsedSec.semester, parsedSec.section)
      synthesized.push({
        id: aprAssessmentId,
        institutionId: activeTenantId,
        academicYearId: activeAYId,
        teacherId: activeTeacher?.id || "faculty",
        classId: parsedMeta?.classId || secIdent.classId,
        className: parsedMeta?.className || secIdent.className,
        sectionId: secId,
        section: parsedMeta?.section || secIdent.cleanSection,
        subjectId: subjId,
        subjectName: parsedMeta?.subjectName || "Subject",
        title: metaTitle,
        componentName: parsedMeta?.componentName || "IA Component",
        maxMarks: Number(parsedMeta?.maxMarks ?? 40),
        passingMarks: Number(parsedMeta?.passingMarks ?? 14),
        weightagePercent: Number(parsedMeta?.weightagePercent ?? 20),
        conductedDate: String(parsedMeta?.conductedDate || todayStr),
        mode: parsedMeta?.mode || "OFFLINE",
        venue: parsedMeta?.venue || undefined,
        syllabus: parsedMeta?.syllabus || undefined,
        scheduledTime: parsedMeta?.scheduledTime || undefined,
        status,
        correctionNote: status === "returned" ? (apr.adminRemarks ?? undefined) : undefined,
        correctionRequested: Boolean(parsedMeta?.correctionRequested),
        correctionRequestNote: parsedMeta?.correctionRequestNote || undefined,
        publishedToStudents: status === "approved" || status === "locked",
        totalStudents: 0,
        marksEnteredCount: 0,
        recheckCount: Array.isArray(parsedMeta?.recheckStudentIds) ? parsedMeta.recheckStudentIds.length : 0,
        marks: [],
      })
    }
    const scopedSyn = await Promise.all(synthesized.map(async (ia) => {
      if (resolved.isAdmin || resolved.activeRole === "hod") return ia
      const approval = approvalMap.get(ia.id)
      if (approval?.userId === resolved.user.id) return ia
      const [sectionAllowed, subjectAllowed] = await Promise.all([
        checkTeacherSectionAllocation(resolved, ia.sectionId),
        checkTeacherSubjectAllocation(resolved, ia.subjectId),
      ])
      return sectionAllowed && subjectAllowed ? ia : null
    }))
    const filteredSyn = scopedSyn.filter((ia): ia is InternalAssessment => ia !== null)
    setBoundedMap(assessmentsCache, iaCacheKey, { data: filteredSyn, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
    return filteredSyn
  }

  setBoundedMap(assessmentsCache, iaCacheKey, { data: [], timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return []
  } finally {
    inFlightAssessments.delete(iaCacheKey)
  }
  })()

  inFlightAssessments.set(iaCacheKey, computeIA)
  return clone(await computeIA)
}

async function findIAApprovalRequest(
  client: any,
  institutionId: string,
  assessmentId: string,
  title: string,
  context?: { subjectId?: string; sectionId?: string }
) {
  const baseWhere = { institutionId, requestType: "INTERNAL_ASSESSMENT" }
  const canonical = await client.approval_requests.findFirst({ where: { ...baseWhere, id: `apr-ia-${assessmentId}` } })
  if (canonical) return canonical
  const byAssessmentId = await client.approval_requests.findFirst({
    where: { ...baseWhere, requestedDataJson: { contains: assessmentId } },
    orderBy: { createdAt: "desc" },
  })
  if (byAssessmentId) return byAssessmentId

  // Older workflow rows sometimes predate assessmentId metadata. Reuse one only
  // when its stored section/subject identifies this assessment unambiguously.
  const legacy = await client.approval_requests.findMany({
    where: {
      ...baseWhere,
      OR: [
        { title: { equals: `IA: ${title}`, mode: "insensitive" } },
        { title: { equals: `IA Approval: ${title}`, mode: "insensitive" } },
        { title: { equals: `IA Correction: ${title}`, mode: "insensitive" } },
        { title: { equals: `IA Published: ${title}`, mode: "insensitive" } },
      ],
    },
    orderBy: { createdAt: "desc" },
  })
  if (legacy.length === 1) return legacy[0]
  return legacy.find((row: any) => {
    try {
      const data = JSON.parse(row.requestedDataJson || "{}")
      return (!context?.subjectId || data.subjectId === context.subjectId) &&
        (!context?.sectionId || data.sectionId === context.sectionId) &&
        Boolean(data.subjectId && data.sectionId)
    } catch { return false }
  }) ?? null
}

export async function saveIAMarks(
  input: SaveIAMarksInput
): Promise<InternalAssessment> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const uuidSubjectMatch = input.assessmentId.match(
    /^ia-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/i
  )
  const liveAssessments = await getInternalAssessments({
    institutionId: activeTenantId,
    ...(uuidSubjectMatch ? { subjectId: uuidSubjectMatch[1] } : {}),
  })
  const assessment = liveAssessments.find((ia) => ia.id === input.assessmentId)
  if (!assessment) {
    throw new TeacherAuthError(`Internal assessment "${input.assessmentId}" not found.`, "NOT_FOUND", 404)
  }
  const nextStatus: ApprovalStatus =
    input.nextStatus === "published"
      ? "approved"
      : (input.nextStatus ?? assessment.status)
  const isPublishingDirect =
    input.nextStatus === "published" ||
    input.nextStatus === "approved" ||
    input.nextStatus === "submitted"

  if (!input.nextStatus || !["draft", "submitted", "approved", "published"].includes(input.nextStatus)) {
    throw new TeacherAuthError("Marks may only be saved as draft or published.", "BAD_REQUEST", 400)
  }

  // TSEC-16: Verify caller is allocated to teach the subject for this assessment
  const isAllocated = await checkTeacherSubjectAllocation(resolved, assessment.subjectId)
  if (!isAllocated) {
    throw new TeacherAuthError("Forbidden: You are not assigned to teach the subject for this assessment.", "FORBIDDEN", 403)
  }

  // Option B: Teachers can edit/recheck published ("approved") IA marks directly without HoD approval.
  // Only permanently locked sheets are read-only.
  if (assessment.status === "locked") {
    throw new TeacherAuthError("Cannot modify internal assessment marks that are permanently locked.", "FORBIDDEN", 403)
  }

  // Validate obtained marks against maximum marks
  for (const mark of input.marks) {
    if (mark.obtainedMarks !== null && mark.obtainedMarks !== undefined && !mark.isAbsent) {
      if (!Number.isFinite(mark.obtainedMarks) || mark.obtainedMarks < 0 || mark.obtainedMarks > assessment.maxMarks) {
        throw new TeacherAuthError(
          `Validation error: Obtained marks (${mark.obtainedMarks}) cannot exceed maximum marks (${assessment.maxMarks}) or be negative.`,
          "BAD_REQUEST",
          400
        )
      }
    }
  }

  const sectionRoster = await getSectionStudents(assessment.sectionId)
  const allowedStudentIds = new Set(sectionRoster.map((student) => student.studentId))
  if (input.marks.some((mark) => !allowedStudentIds.has(mark.studentId)) || new Set(input.marks.map((mark) => mark.studentId)).size !== input.marks.length) {
    throw new TeacherAuthError("Marks contain a student outside this assessment section.", "FORBIDDEN", 403)
  }
  const requiredPublishCount =
    assessment.marks.length > 0
      ? Math.min(allowedStudentIds.size, assessment.marks.length)
      : allowedStudentIds.size
  if (
    isPublishingDirect &&
    (input.marks.length < requiredPublishCount ||
      input.marks.some(
        (mark) =>
          !mark.isAbsent &&
          (mark.obtainedMarks === null || mark.obtainedMarks === undefined)
      ))
  ) {
    throw new TeacherAuthError("Enter marks for every student or mark them absent before publishing.", "BAD_REQUEST", 400)
  }

  const markUpdates = new Map(input.marks.map((m) => [m.studentId, m]))
  const effectiveNextStatus: ApprovalStatus = isPublishingDirect ? "approved" : nextStatus

  // 1. Transaction: batch upsert assessment_records & approval request
  await prisma.$transaction(async (tx: any) => {
    const subjectId = assessment.subjectId
    const studentIds = input.marks.map((m) => m.studentId)
    const [enrollments, validSubj, existingRecords] = await Promise.all([
      tx.enrollments.findMany({
        where: {
          institutionId: activeTenantId,
          studentId: { in: studentIds },
          status: "ACTIVE",
        },
      }),
      tx.subjects.findFirst({
        where: { id: subjectId, institutionId: activeTenantId },
        select: { id: true },
      }),
      tx.assessment_records.findMany({
        where: {
          institutionId: activeTenantId,
          studentId: { in: studentIds },
          subjectId,
          assessmentName: assessment.title,
        },
      }),
    ])

    if (!validSubj) {
      throw new TeacherAuthError(`Subject '${subjectId}' not found in this institution.`, "BAD_REQUEST", 400)
    }

    const enrollmentMap = await ensureActiveEnrollmentsForStudents(
      tx,
      activeTenantId,
      studentIds,
      { subjectId }
    )

    const existingRecordMap = new Map<string, any>(
      existingRecords.map((r: any) => [r.studentId, r])
    )

    const toCreate: any[] = []
    const toUpdate: Array<{ id: string; marksObtained: number; remarks: string | null }> = []
    const conductedDate = new Date(assessment.conductedDate)

    for (const mark of input.marks) {
      const isAbsent = Boolean(mark.isAbsent)
      const obtained = isAbsent ? 0 : (mark.obtainedMarks ?? 0)
      const remarks = isAbsent ? "ABSENT" : (mark.remarks ?? null)
      const enrId = enrollmentMap.get(mark.studentId)
      const existingRecord: any = existingRecordMap.get(mark.studentId)

      if (existingRecord) {
        toUpdate.push({
          id: existingRecord.id,
          marksObtained: obtained,
          remarks,
        })
      } else {
        if (!enrId) continue
        toCreate.push({
          id: crypto.randomUUID(),
          institutionId: activeTenantId,
          studentId: mark.studentId,
          enrollmentId: enrId,
          subjectId,
          assessmentName: assessment.title,
          maxMarks: assessment.maxMarks,
          marksObtained: obtained,
          weightage: assessment.weightagePercent,
          remarks,
          conductedDate,
        })
      }
    }

    if (toCreate.length > 0) {
      await tx.assessment_records.createMany({ data: toCreate })
    }
    if (toUpdate.length > 0) {
      for (let i = 0; i < toUpdate.length; i += 10) {
        const batch = toUpdate.slice(i, i + 10)
        await Promise.all(
          batch.map((u) =>
            tx.assessment_records.update({
              where: { id: u.id },
              data: {
                marksObtained: u.marksObtained,
                remarks: u.remarks,
                weightage: assessment.weightagePercent,
              },
            })
          )
        )
      }
    }

    const existingApproval = await findIAApprovalRequest(tx, activeTenantId, input.assessmentId, assessment.title, { subjectId: assessment.subjectId, sectionId: assessment.sectionId })
    const enteredStudentIds = input.marks
      .filter((m) => !m.isAbsent && m.obtainedMarks !== null && m.obtainedMarks !== undefined)
      .map((m) => m.studentId)
    const workflowStatus = isPublishingDirect
      ? "PUBLISHED"
      : assessment.status === "returned"
        ? "RETURNED"
        : "DRAFT"
    let priorMeta: any = {}
    try { priorMeta = existingApproval?.requestedDataJson ? JSON.parse(existingApproval.requestedDataJson) : {} } catch {}

    const prevRecheckIds = new Set<string>(
      Array.isArray(priorMeta?.recheckStudentIds) ? priorMeta.recheckStudentIds.map(String) : []
    )
    const prevRecheckNotes: Record<string, string> =
      priorMeta?.recheckNotes && typeof priorMeta.recheckNotes === "object" ? { ...priorMeta.recheckNotes } : {}
    for (const m of input.marks) {
      if (m.recheckFlagged !== undefined) {
        if (m.recheckFlagged) {
          prevRecheckIds.add(m.studentId)
          if (m.recheckReason?.trim()) {
            prevRecheckNotes[m.studentId] = m.recheckReason.trim()
          }
        } else {
          prevRecheckIds.delete(m.studentId)
          delete prevRecheckNotes[m.studentId]
        }
      }
    }
    const recheckStudentIds = Array.from(prevRecheckIds)

    const requestedDataJson = JSON.stringify({
      ...priorMeta,
      assessmentId: input.assessmentId,
      canonicalId: input.assessmentId,
      subjectId: assessment.subjectId,
      title: assessment.title,
      classId: assessment.classId,
      className: assessment.className,
      section: assessment.section,
      sectionId: assessment.sectionId,
      subjectName: assessment.subjectName,
      componentName: assessment.componentName,
      maxMarks: assessment.maxMarks,
      passingMarks: assessment.passingMarks,
      weightagePercent: assessment.weightagePercent,
      conductedDate: assessment.conductedDate,
      mode: assessment.mode,
      venue: assessment.venue,
      syllabus: assessment.syllabus,
      scheduledTime: assessment.scheduledTime,
      status: effectiveNextStatus,
      publishedToStudents: isPublishingDirect,
      correctionRequested: recheckStudentIds.length > 0,
      recheckStudentIds,
      recheckNotes: prevRecheckNotes,
      enteredStudentIds,
      marksCount: input.marks.length,
      updatedAt: new Date().toISOString(),
    })
    if (existingApproval) {
      await tx.approval_requests.update({
        where: { id: existingApproval.id },
        data: { status: workflowStatus, requestedDataJson },
      })
    } else {
      await tx.approval_requests.create({
        data: {
          id: `apr-ia-${input.assessmentId}`,
          institutionId: activeTenantId,
          userId: user.id,
          requestType: "INTERNAL_ASSESSMENT",
          title: isPublishingDirect ? `IA Published: ${assessment.title}` : `IA: ${assessment.title}`,
          status: workflowStatus,
          requestedDataJson,
        },
      })
    }

    const eventContext = {
      assessmentId: assessment.id,
      title: assessment.title,
      className: assessment.className,
      section: assessment.section,
      subjectName: assessment.subjectName,
      status: effectiveNextStatus,
      marksCount: input.marks.length,
    }
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(), institutionId: activeTenantId, userId: user.id,
        actorUserId: user.id,
        action: isPublishingDirect ? "PUBLISH_INTERNAL_ASSESSMENT" : "EVALUATE_INTERNAL_ASSESSMENT_DRAFT",
        entityType: "INTERNAL_ASSESSMENT", entityId: assessment.id,
        newValuesJson: JSON.stringify({
          ...eventContext,
          summary: isPublishingDirect
            ? `${input.marks.length} student marks published directly to students`
            : `${input.marks.length} student marks saved as draft`,
        }),
      },
    })
  }, { maxWait: 15000, timeout: 30000 })

  if (isPublishingDirect) {
    const assessedStudentIds = input.marks.map((m) => m.studentId).filter(Boolean)
    if (assessedStudentIds.length > 0) {
      await notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: assessedStudentIds,
        title: `Internal Assessment Published: ${assessment.title}`,
        message: `Marks for "${assessment.title}" (${assessment.subjectName}) have been published. View your Internal Assessment section for details.`,
        category: "ACADEMIC",
      }).catch((err) => console.warn("[saveIAMarks:notifyStudents]", err))
    }
  }

  clearCacheForInst(assessmentsCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)

  // 2. Synchronize in-memory marks
  const updatedMarks = assessment.marks.map((mark) => {
    const update = markUpdates.get(mark.studentId)
    if (!update) {
      return { ...mark, status: effectiveNextStatus }
    }
    return {
      ...mark,
      obtainedMarks: update.isAbsent ? null : update.obtainedMarks,
      isAbsent: update.isAbsent ?? false,
      remarks: update.isAbsent ? "ABSENT" : (update.remarks ?? mark.remarks),
      recheckFlagged: update.recheckFlagged ?? mark.recheckFlagged,
      recheckReason: update.recheckReason ?? mark.recheckReason,
      status: effectiveNextStatus,
    }
  })

  const marksEnteredCount = updatedMarks.filter(
    (m) => Boolean(m.isAbsent) || m.obtainedMarks !== null
  ).length

  const updatedAssessment: InternalAssessment = {
    ...assessment,
    status: effectiveNextStatus,
    publishedToStudents: isPublishingDirect,
    marksEnteredCount,
    marks: updatedMarks,
  }

  return clone(updatedAssessment)
}

export async function createInternalAssessment(
  input: CreateInternalAssessmentInput
): Promise<InternalAssessment> {
  const resolved = await resolveActiveTeacher()
  const { teacher, user, institutionId } = resolved
  const activeTenantId = institutionId

  if (!input.title.trim() || !input.componentName.trim() || !Number.isFinite(input.maxMarks) || input.maxMarks <= 0 || input.maxMarks > 200 || !Number.isFinite(input.passingMarks) || input.passingMarks < 0 || input.passingMarks > input.maxMarks || !Number.isFinite(input.weightagePercent) || input.weightagePercent < 0 || input.weightagePercent > 100) {
    throw new TeacherAuthError("Assessment title, component, and valid marks and weightage are required.", "BAD_REQUEST", 400)
  }
  const [isSectionAlloc, isSubjAlloc, dbSub, currentAY] = await Promise.all([
    checkTeacherSectionAllocation(resolved, input.sectionId),
    checkTeacherSubjectAllocation(resolved, input.subjectId),
    prisma.subjects.findFirst({
      where: { id: input.subjectId, institutionId: activeTenantId },
    }),
    getScopedCurrentAcademicYear(activeTenantId),
  ])
  if (!isSectionAlloc || !isSubjAlloc) {
    throw new TeacherAuthError("You are not assigned to this class section and subject.", "FORBIDDEN", 403)
  }
  if (!dbSub) throw new TeacherAuthError("Subject not found in this institution.", "BAD_REQUEST", 400)
  const validSubjectId = dbSub.id
  const roster = await getSectionStudents(input.sectionId)
  const id = `ia-${validSubjectId}-${encodeURIComponent(input.title).replace(/%/g, "_")}-${encodeURIComponent(input.sectionId)}`
  const existingAssessment = await prisma.approval_requests.findFirst({
    where: { id: `apr-ia-${id}`, institutionId: activeTenantId, requestType: "INTERNAL_ASSESSMENT" },
    select: { id: true },
  })
  if (existingAssessment) throw new TeacherAuthError("An assessment with this title already exists for the subject.", "BAD_REQUEST", 400)

  await prisma.$transaction(async (tx: any) => {
    const studentIds = roster.map((s) => s.studentId)
    const enrollmentMap = await ensureActiveEnrollmentsForStudents(
      tx,
      activeTenantId,
      studentIds,
      { subjectId: validSubjectId, academicYearId: currentAY?.id }
    )

    const enrolledRoster = roster.filter((st) => enrollmentMap.has(st.studentId))

    if (enrolledRoster.length > 0) {
      await tx.assessment_records.createMany({
        data: enrolledRoster.map((st) => ({
          id: crypto.randomUUID(),
          institutionId: activeTenantId,
          studentId: st.studentId,
          enrollmentId: enrollmentMap.get(st.studentId)!,
          subjectId: validSubjectId,
          assessmentName: input.title,
          maxMarks: input.maxMarks,
          marksObtained: 0,
          weightage: input.weightagePercent,
          remarks: null,
          conductedDate: new Date(input.conductedDate),
        })),
      })
    }

    await tx.approval_requests.upsert({
      where: { id: `apr-ia-${id}` },
      update: {
        status: "DRAFT",
        requestedDataJson: JSON.stringify({
          assessmentId: id,
          canonicalId: id,
          title: input.title,
          subjectId: validSubjectId,
          subjectName: dbSub.name,
          classId: input.classId,
          className: input.className,
          section: input.section,
          sectionId: input.sectionId,
          componentName: input.componentName,
          passingMarks: input.passingMarks,
          maxMarks: input.maxMarks,
          weightagePercent: input.weightagePercent,
          conductedDate: input.conductedDate,
          mode: input.mode || "OFFLINE",
          venue: input.venue || undefined,
          syllabus: input.syllabus || undefined,
          scheduledTime: input.scheduledTime || undefined,
          enteredStudentIds: [],
          studentCount: enrolledRoster.length,
        }),
      },
      create: {
        id: `apr-ia-${id}`,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "INTERNAL_ASSESSMENT",
        title: `IA: ${input.title}`,
        status: "DRAFT",
        requestedDataJson: JSON.stringify({
          assessmentId: id,
          canonicalId: id,
          title: input.title,
          subjectId: validSubjectId,
          subjectName: dbSub.name,
          classId: input.classId,
          className: input.className,
          section: input.section,
          sectionId: input.sectionId,
          componentName: input.componentName,
          passingMarks: input.passingMarks,
          maxMarks: input.maxMarks,
          weightagePercent: input.weightagePercent,
          conductedDate: input.conductedDate,
          mode: input.mode || "OFFLINE",
          venue: input.venue || undefined,
          syllabus: input.syllabus || undefined,
          scheduledTime: input.scheduledTime || undefined,
          enteredStudentIds: [],
          studentCount: enrolledRoster.length,
        }),
      },
    })
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(), institutionId: activeTenantId, userId: user.id,
        actorUserId: user.id, action: "CREATE_INTERNAL_ASSESSMENT", entityType: "INTERNAL_ASSESSMENT", entityId: id,
        newValuesJson: JSON.stringify({
          assessmentId: id, title: input.title, className: input.className,
          section: input.section, subjectName: dbSub.name, componentName: input.componentName,
          maxMarks: input.maxMarks, status: "draft", summary: "Assessment component defined",
        }),
      },
    })
  }, { maxWait: 15000, timeout: 30000 })

  if (roster.length > 0 && (input.mode === "OFFLINE" || input.venue || input.syllabus)) {
    try {
      const detailsParts = [
        `Date: ${input.conductedDate}`,
        input.scheduledTime ? `Time: ${input.scheduledTime}` : null,
        input.venue ? `Venue: ${input.venue}` : null,
        `Max Marks: ${input.maxMarks}`,
        input.syllabus ? `Syllabus: ${input.syllabus}` : null,
      ].filter(Boolean)
      await notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: roster.map((s) => s.studentId),
        title: `Internal Assessment Scheduled: ${input.title}`,
        message: `${input.subjectName} (${input.mode || "OFFLINE"} IA) — ${detailsParts.join(" · ")}`,
        category: "ACADEMIC",
      })
    } catch {}
  }

  await invalidateTeacherDashboardCache()

  const created: InternalAssessment = {
    id,
    institutionId: activeTenantId,
    academicYearId: currentAY?.id ?? "active-academic-year",
    teacherId: teacher.id,
    classId: input.classId,
    className: input.className,
    sectionId: input.sectionId,
    section: input.section,
    subjectId: validSubjectId,
    subjectName: input.subjectName,
    title: input.title,
    componentName: input.componentName,
    maxMarks: input.maxMarks,
    passingMarks: input.passingMarks,
    weightagePercent: input.weightagePercent,
    conductedDate: input.conductedDate,
    mode: input.mode || "OFFLINE",
    venue: input.venue,
    syllabus: input.syllabus,
    scheduledTime: input.scheduledTime,
    status: "draft",
    marks: roster.map((student, idx) => ({
      id: `${id}-m-${idx + 1}`,
      assessmentId: id,
      studentId: student.studentId,
      rollNo: student.rollNo,
      studentName: student.fullName,
      componentName: input.componentName,
      maxMarks: input.maxMarks,
      obtainedMarks: null,
      isAbsent: false,
      status: "draft",
    })),
  }

  const targetStudentIds = roster.map((s) => s.studentId).filter(Boolean)
  if (targetStudentIds.length > 0) {
    runInBackground("createInternalAssessment:notify", () =>
      notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: targetStudentIds,
        title: `New Internal Assessment: ${input.title}`,
        message: `Internal assessment "${input.title}" for ${input.subjectName} (Max Marks: ${input.maxMarks}, Date: ${input.conductedDate}) has been scheduled.`,
        category: "ACADEMIC",
      })
    )
  }

  clearCacheForInst(assessmentsCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)
  return clone(created)
}

export async function updateInternalAssessment(
  assessmentId: string,
  input: UpdateInternalAssessmentInput
): Promise<InternalAssessment> {
  const resolved = await resolveActiveTeacher()
  const { user, institutionId } = resolved
  const activeTenantId = institutionId

  if (
    !input.title.trim() ||
    !input.componentName.trim() ||
    !Number.isFinite(input.maxMarks) ||
    input.maxMarks < 5 ||
    input.maxMarks > 200 ||
    !Number.isFinite(input.passingMarks) ||
    input.passingMarks < 1 ||
    input.passingMarks > input.maxMarks ||
    !Number.isFinite(input.weightagePercent) ||
    input.weightagePercent < 1 ||
    input.weightagePercent > 100
  ) {
    throw new TeacherAuthError("Provide valid IA title, component name, marks, and weightage.", "BAD_REQUEST", 400)
  }

  const liveAssessments = await getInternalAssessments({ institutionId: activeTenantId })
  const current = liveAssessments.find((ia) => ia.id === assessmentId)
  if (!current) {
    throw new TeacherAuthError(`Internal assessment "${assessmentId}" not found.`, "NOT_FOUND", 404)
  }
  if (!["draft", "returned"].includes(current.status)) {
    throw new TeacherAuthError("Only draft or returned IA components can be edited.", "BAD_REQUEST", 400)
  }
  if (!(await checkTeacherSubjectAllocation(resolved, current.subjectId)) || !(await checkTeacherSectionAllocation(resolved, current.sectionId))) {
    throw new TeacherAuthError("You are not assigned to this assessment subject and section.", "FORBIDDEN", 403)
  }

  const cleanTitle = input.title.trim()
  const cleanComponent = input.componentName.trim()
  const conductedDateObj = new Date(input.conductedDate)
  if (Number.isNaN(conductedDateObj.getTime())) {
    throw new TeacherAuthError("A valid conducted date is required.", "BAD_REQUEST", 400)
  }

  await prisma.$transaction(async (tx: any) => {
    const studentIds = current.marks.map((m) => m.studentId)
    if (studentIds.length > 0) {
      await tx.assessment_records.updateMany({
        where: {
          institutionId: activeTenantId,
          subjectId: current.subjectId,
          assessmentName: current.title,
          studentId: { in: studentIds },
        },
        data: {
          assessmentName: cleanTitle,
          maxMarks: input.maxMarks,
          weightage: input.weightagePercent,
          conductedDate: conductedDateObj,
        },
      })
    }

    const existingApproval = await findIAApprovalRequest(tx, activeTenantId, assessmentId, current.title, {
      subjectId: current.subjectId,
      sectionId: current.sectionId,
    })
    let priorMeta: any = {}
    try {
      priorMeta = existingApproval?.requestedDataJson ? JSON.parse(existingApproval.requestedDataJson) : {}
    } catch {}
    const nextMeta = JSON.stringify({
      ...priorMeta,
      assessmentId,
      canonicalId: assessmentId,
      subjectId: current.subjectId,
      subjectName: current.subjectName,
      classId: current.classId,
      className: current.className,
      section: current.section,
      sectionId: current.sectionId,
      title: cleanTitle,
      componentName: cleanComponent,
      maxMarks: input.maxMarks,
      passingMarks: input.passingMarks,
      weightagePercent: input.weightagePercent,
      conductedDate: input.conductedDate,
      mode: input.mode || current.mode || "OFFLINE",
      venue: input.venue?.trim() || undefined,
      syllabus: input.syllabus?.trim() || undefined,
      scheduledTime: input.scheduledTime?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    })
    if (existingApproval) {
      await tx.approval_requests.update({
        where: { id: existingApproval.id },
        data: { title: `IA: ${cleanTitle}`, requestedDataJson: nextMeta },
      })
    } else {
      await tx.approval_requests.create({
        data: {
          id: `apr-ia-${assessmentId}`,
          institutionId: activeTenantId,
          userId: user.id,
          requestType: "INTERNAL_ASSESSMENT",
          title: `IA: ${cleanTitle}`,
          status: current.status === "returned" ? "RETURNED" : "DRAFT",
          requestedDataJson: nextMeta,
        },
      })
    }

    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action: "EDIT_INTERNAL_ASSESSMENT",
        entityType: "INTERNAL_ASSESSMENT",
        entityId: assessmentId,
        oldValuesJson: JSON.stringify({
          title: current.title,
          componentName: current.componentName,
          maxMarks: current.maxMarks,
          passingMarks: current.passingMarks,
        }),
        newValuesJson: JSON.stringify({
          assessmentId,
          title: cleanTitle,
          className: current.className,
          section: current.section,
          subjectName: current.subjectName,
          componentName: cleanComponent,
          maxMarks: input.maxMarks,
          summary: "IA component details updated",
        }),
      },
    })
  })

  clearCacheForInst(assessmentsCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)

  const refreshed = await getInternalAssessments({ institutionId: activeTenantId })
  const updated = refreshed.find((ia) => ia.id === assessmentId || (ia.title === cleanTitle && ia.sectionId === current.sectionId && ia.subjectId === current.subjectId))
  if (!updated) throw new Error("IA component updated but could not be reloaded.")
  return clone(updated)
}

export async function publishInternalAssessment(
  assessmentId: string
): Promise<InternalAssessment> {
  const resolved = await resolveActiveTeacher()
  const { user, institutionId } = resolved
  const activeTenantId = institutionId

  const liveAssessments = await getInternalAssessments({ institutionId: activeTenantId })
  const current = liveAssessments.find((ia) => ia.id === assessmentId)
  if (!current) {
    throw new TeacherAuthError(`Internal assessment "${assessmentId}" not found.`, "NOT_FOUND", 404)
  }
  if (current.status === "locked") {
    throw new TeacherAuthError("This assessment is permanently locked.", "FORBIDDEN", 403)
  }
  if (!(await checkTeacherSubjectAllocation(resolved, current.subjectId)) || !(await checkTeacherSectionAllocation(resolved, current.sectionId))) {
    throw new TeacherAuthError("You are not assigned to this assessment subject and section.", "FORBIDDEN", 403)
  }

  // Persist publication and audit log inside transaction (Option B: direct publish, still editable by teacher)
  await prisma.$transaction(async (tx: any) => {
    const existing = await findIAApprovalRequest(tx, activeTenantId, assessmentId, current.title, { subjectId: current.subjectId, sectionId: current.sectionId })
    let priorMeta: any = {}
    try {
      priorMeta = existing?.requestedDataJson ? JSON.parse(existing.requestedDataJson) : {}
    } catch {}
    const publicationData = {
      status: "PUBLISHED",
      adminRemarks: "Published directly to students by faculty.",
      reviewedAt: new Date(),
      requestedDataJson: JSON.stringify({
        ...priorMeta,
        assessmentId,
        canonicalId: assessmentId,
        subjectId: current.subjectId,
        subjectName: current.subjectName,
        classId: current.classId,
        className: current.className,
        section: current.section,
        title: current.title,
        sectionId: current.sectionId,
        componentName: current.componentName,
        maxMarks: current.maxMarks,
        passingMarks: current.passingMarks,
        weightagePercent: current.weightagePercent,
        conductedDate: current.conductedDate,
        mode: current.mode,
        venue: current.venue,
        syllabus: current.syllabus,
        scheduledTime: current.scheduledTime,
        status: "approved",
        publishedToStudents: true,
        publishedAt: new Date().toISOString(),
      }),
    }
    if (existing) {
      await tx.approval_requests.update({ where: { id: existing.id }, data: publicationData })
    } else {
      await tx.approval_requests.create({
        data: {
          id: `apr-ia-${assessmentId}`,
          institutionId: activeTenantId,
          userId: user.id,
          requestType: "INTERNAL_ASSESSMENT",
          title: `IA Published: ${current.title}`,
          ...publicationData,
        },
      })
    }

    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action: "PUBLISH_INTERNAL_ASSESSMENT",
        entityType: "INTERNAL_ASSESSMENT",
        entityId: assessmentId,
        newValuesJson: JSON.stringify({
          assessmentId,
          title: current.title,
          className: current.className,
          section: current.section,
          subjectName: current.subjectName,
          status: "approved",
          publishedToStudents: true,
          summary: "Assessment published directly to students by teacher",
        }),
      },
    })
  }, { timeout: 20000 })

  const updated: InternalAssessment = {
    ...current,
    status: "approved",
    publishedToStudents: true,
    marks: current.marks.map((m) => ({ ...m, status: "approved" })),
  }

  const assessedStudentIds = current.marks.map((m) => m.studentId).filter(Boolean)
  if (assessedStudentIds.length > 0) {
    await notifyStudentAndParents({
      institutionId: activeTenantId,
      studentIds: assessedStudentIds,
      title: `Internal Assessment Published: ${current.title}`,
      message: `Marks for "${current.title}" (${current.subjectName}) have been published. View your Internal Assessment section for details.`,
      category: "ACADEMIC",
    }).catch((err) => console.warn("[publishInternalAssessment:notify]", err))
  }

  clearCacheForInst(assessmentsCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)
  return clone(updated)
}

export async function requestIACorrection(
  assessmentId: string,
  correctionNote: string
): Promise<InternalAssessment> {
  const resolved = await resolveActiveTeacher()
  const { user, institutionId } = resolved
  const activeTenantId = institutionId

  const cleanNote = correctionNote.trim()
  if (!cleanNote || cleanNote.length > 2000) {
    throw new TeacherAuthError("Provide a correction reason of 1 to 2000 characters.", "BAD_REQUEST", 400)
  }

  const liveAssessments = await getInternalAssessments({ institutionId: activeTenantId })
  const current = liveAssessments.find((ia) => ia.id === assessmentId)
  if (!current) {
    throw new Error(`Internal assessment "${assessmentId}" not found.`)
  }
  if (!["approved", "locked"].includes(current.status)) {
    throw new TeacherAuthError("Correction requests are available only after approval or publication.", "BAD_REQUEST", 400)
  }
  if (!(await checkTeacherSubjectAllocation(resolved, current.subjectId)) || !(await checkTeacherSectionAllocation(resolved, current.sectionId))) {
    throw new TeacherAuthError("You are not assigned to this assessment subject and section.", "FORBIDDEN", 403)
  }

  // Record pending correction request for HoD review instead of bypassing HoD approval
  await prisma.$transaction(async (tx: any) => {
    const existing = await findIAApprovalRequest(tx, activeTenantId, assessmentId, current.title, { subjectId: current.subjectId, sectionId: current.sectionId })
    let priorMeta: any = {}
    try {
      priorMeta = existing?.requestedDataJson ? JSON.parse(existing.requestedDataJson) : {}
    } catch {}
    const payload = JSON.stringify({
      ...priorMeta,
      assessmentId,
      canonicalId: assessmentId,
      subjectId: current.subjectId,
      subjectName: current.subjectName,
      classId: current.classId,
      className: current.className,
      section: current.section,
      title: current.title,
      sectionId: current.sectionId,
      componentName: current.componentName,
      maxMarks: current.maxMarks,
      passingMarks: current.passingMarks,
      weightagePercent: current.weightagePercent,
      conductedDate: current.conductedDate,
      status: current.status,
      correctionRequested: true,
      correctionRequestNote: cleanNote,
      correctionRequestedBy: user.fullName || "Faculty",
      correctionRequestedAt: new Date().toISOString(),
    })
    const workflowWrite = existing
      ? tx.approval_requests.update({
          where: { id: existing.id },
          data: { adminRemarks: cleanNote, requestedDataJson: payload },
        })
      : tx.approval_requests.create({
          data: {
            id: `apr-ia-${assessmentId}`,
            institutionId: activeTenantId,
            userId: user.id,
            requestType: "INTERNAL_ASSESSMENT",
            title: `IA Correction Request: ${current.title}`,
            status: current.status === "locked" ? "LOCKED" : "APPROVED",
            adminRemarks: cleanNote,
            requestedDataJson: payload,
          },
        })
    await Promise.all([
      workflowWrite,
      tx.audit_logs.create({
        data: {
          id: crypto.randomUUID(),
          institutionId: activeTenantId,
          userId: user.id,
          actorUserId: user.id,
          action: "REQUEST_CORRECTION_INTERNAL_ASSESSMENT",
          entityType: "INTERNAL_ASSESSMENT",
          entityId: assessmentId,
          newValuesJson: JSON.stringify({
            assessmentId,
            title: current.title,
            className: current.className,
            section: current.section,
            subjectName: current.subjectName,
            status: current.status,
            correctionNote: cleanNote,
            summary: "Correction request submitted for HoD review",
          }),
        },
      }),
    ])
  })

  runInBackground("requestIACorrection:notifyHod", async () => {
    const hods = await prisma.teachers.findMany({
      where: {
        institutionId: activeTenantId,
        OR: [
          { designation: { contains: "HoD", mode: "insensitive" } },
          { designation: { contains: "Head of Department", mode: "insensitive" } },
        ],
      },
      select: { userId: true },
    })
    const hodUserIds = Array.from(new Set(hods.map((h: any) => h.userId).filter(Boolean) as string[]))
    if (hodUserIds.length > 0) {
      await sendNotification({
        institutionId: activeTenantId,
        title: `IA Correction Requested: ${current.title}`,
        message: `${user.fullName || "Faculty"} requested to re-open "${current.title}" (${current.className}-${current.section}): ${cleanNote}`,
        category: "ACADEMIC",
        audienceRole: "HOD",
        recipientUserIds: hodUserIds,
      })
    }
  })

  const updated: InternalAssessment = {
    ...current,
    correctionRequested: true,
    correctionRequestNote: cleanNote,
  }
  clearCacheForInst(assessmentsCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)
  return clone(updated)
}

// ---------------------------------------------------------------------------
// Helpers for LMS, Assignments and Quizzes
// ---------------------------------------------------------------------------
function parseUnitNumber(unitStr?: string): number | null {
  if (!unitStr) return null
  const match = unitStr.match(/\d+/)
  return match ? parseInt(match[0], 10) : null
}

function formatUnitLabel(unitNumber?: number | null): string {
  return unitNumber ? `Unit ${unitNumber}` : "Unit 1"
}

function formatFileSizeLabel(bytes?: number | null): string | undefined {
  if (!bytes || bytes <= 0) return undefined
  const mb = bytes / (1024 * 1024)
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${mb.toFixed(1)} MB`
}

function parseFileSizeLabel(label?: string): number | null {
  if (!label) return null
  const cleaned = label.trim().toUpperCase()
  const val = parseFloat(cleaned)
  if (Number.isNaN(val)) return null
  if (cleaned.includes("KB")) return Math.round(val * 1024)
  if (cleaned.includes("MB")) return Math.round(val * 1024 * 1024)
  if (cleaned.includes("GB")) return Math.round(val * 1024 * 1024 * 1024)
  return Math.round(val)
}

function mapMaterialType(raw?: string | null): LearningMaterialType {
  const lower = (raw || "pdf").toLowerCase().trim()
  if (lower.includes("video") || lower.includes("mp4") || lower.includes("youtube")) return "video"
  if (lower.includes("link") || lower.startsWith("http")) return "link"
  if (lower.includes("note") || lower.includes("txt") || lower.includes("doc")) return "note"
  return "pdf"
}

// ---------------------------------------------------------------------------
// Assignments & Submissions
// ---------------------------------------------------------------------------
async function getAssignmentMetaRecord(assignmentId: string, institutionId: string) {
  const exact = await prisma.approval_requests.findFirst({
    where: { id: `asg-meta-${assignmentId}`, institutionId, requestType: "ASSIGNMENT_META" },
    select: { userId: true, requestedDataJson: true },
  })
  if (exact) return exact
  return prisma.approval_requests.findFirst({
    where: {
      institutionId,
      requestType: "ASSIGNMENT_META",
      requestedDataJson: { contains: assignmentId },
    },
    select: { userId: true, requestedDataJson: true },
  })
}

async function teacherCanAccessAssignment(
  resolved: ResolvedTeacher,
  assignmentId: string,
  subjectId: string,
  ownerOnly = false
): Promise<boolean> {
  const metaRecord = await getAssignmentMetaRecord(assignmentId, resolved.institutionId).catch(() => null)
  if (metaRecord?.userId === resolved.user.id) return true
  if (ownerOnly) return resolved.isAdmin || resolved.activeRole === "hod"
  if (resolved.isAdmin || resolved.activeRole === "hod") return true
  let meta: any = {}
  try { meta = metaRecord?.requestedDataJson ? JSON.parse(metaRecord.requestedDataJson) : {} } catch {}
  let targetSectionId = typeof meta.sectionId === "string" ? meta.sectionId : null
  if (!targetSectionId) {
    const sampleSub = await prisma.assignment_submissions
      .findFirst({
        where: { assignmentId, institutionId: resolved.institutionId },
        select: { student: { select: { currentSemester: true, currentSection: true } } },
      })
      .catch(() => null)
    const st = (sampleSub as any)?.student
    if (st) {
      targetSectionId = formatSectionIdentifiers(
        Number(st.currentSemester ?? 1),
        String(st.currentSection || "A")
      ).sectionId
    }
  }
  const [sectionAllowed, subjectAllowed] = await Promise.all([
    targetSectionId
      ? checkTeacherSectionAllocation(resolved, targetSectionId)
      : Promise.resolve(true),
    checkTeacherSubjectAllocation(resolved, subjectId),
  ])
  return sectionAllowed && subjectAllowed
}

export async function getAssignments(sectionId?: string): Promise<Assignment[]> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { teacher } = resolved
  const asgCacheKey = `${activeTenantId}|${teacher.id}|${resolved.activeRole || "teacher"}|${sectionId || ""}`

  const cachedAsg = assignmentsCache.get(asgCacheKey)
  if (cachedAsg && Date.now() - cachedAsg.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedAsg.data)
  }
  const existingAsgFlight = inFlightAssignments.get(asgCacheKey)
  if (existingAsgFlight) {
    return clone(await existingAsgFlight)
  }

  const computeAsg = (async (): Promise<Assignment[]> => {
  try {

  // TSEC-10 & TSEC-22: Scope assignments to teacher's assigned subjects unless CT/HoD/Admin
  let allowedSubjectIds: string[] | undefined = undefined
  if (
    !resolved.isAdmin &&
    resolved.activeRole !== "hod" &&
    resolved.activeRole !== "class_teacher" &&
    !resolved.availableRoles?.includes("hod") &&
    !resolved.availableRoles?.includes("class_teacher")
  ) {
    try {
      const slots = await getScopedTeacherSlots(teacher.id, activeTenantId)
      const ids = Array.from(new Set(slots.map((s: any) => s.subjectId).filter(Boolean) as string[]))
      if (ids.length > 0) allowedSubjectIds = ids
    } catch (err) {
      console.warn("[getAssignments] Timetable slot check error:", err)
    }
  }

  // Multi-tenant query for live assignments with subjects and submissions
  let isSchool = false
  let dbAssignments: any[] = []
  let dbAssignmentMetas: any[] = []
  const studentCountsBySection = new Map<string, number>()
  try {
    const [schoolFlag, asgRes, stGroups, metaRes] = await Promise.all([
      isSchoolInstitutionId(activeTenantId),
      prisma.assignments.findMany({
        where: {
          institutionId: activeTenantId,
          ...(allowedSubjectIds ? { subjectId: { in: allowedSubjectIds } } : {}),
        },
        select: {
          id: true,
          institutionId: true,
          subjectId: true,
          title: true,
          description: true,
          dueDate: true,
          totalPoints: true,
          attachmentUrl: true,
          createdAt: true,
          subject: {
            select: {
              name: true,
              courseId: true,
              course: { select: { name: true } },
            },
          },
          submissions: {
            select: {
              status: true,
              score: true,
              student: {
                select: { currentSection: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.students.groupBy({
        by: ["currentSection"],
        where: { institutionId: activeTenantId, status: "ACTIVE" },
        _count: { _all: true },
      }),
      prisma.approval_requests.findMany({
        where: { institutionId: activeTenantId, requestType: "ASSIGNMENT_META" },
        select: { id: true, userId: true, requestedDataJson: true },
        take: 200,
      }),
    ])
    isSchool = schoolFlag
    dbAssignments = asgRes
    dbAssignmentMetas = metaRes
    for (const grp of stGroups as any[]) {
      const secKey = String(grp.currentSection || "").toUpperCase()
      if (secKey) {
        studentCountsBySection.set(secKey, (studentCountsBySection.get(secKey) || 0) + (grp._count?._all ?? 0))
      }
    }
  } catch (err) {
    console.warn("[getAssignments] DB query error:", err)
  }

  const metaMap = new Map<string, any>()
  const metaOwnerMap = new Map<string, string | null>()
  for (const m of dbAssignmentMetas) {
    try {
      const parsed = JSON.parse(m.requestedDataJson)
      if (parsed?.assignmentId) {
        metaMap.set(parsed.assignmentId, parsed)
        metaOwnerMap.set(parsed.assignmentId, m.userId ?? null)
      }
    } catch {}
  }

  const liveAssignments: Assignment[] = dbAssignments.map((dbAsg: any) => {
    const rawSubmissions = dbAsg.submissions || dbAsg.assignment_submissions || []
    const submittedCount = rawSubmissions.filter(
      (s: any) => s.status.toUpperCase() !== "PENDING"
    ).length
    const gradedCount = rawSubmissions.filter(
      (s: any) => s.status.toUpperCase() === "GRADED" || s.score !== null
    ).length

    const meta = metaMap.get(dbAsg.id)
    const firstSubStudent = rawSubmissions[0]?.student ?? rawSubmissions[0]?.students
    const firstSubSection = firstSubStudent?.currentSection
    const inferredSection = meta?.section || firstSubSection || "A"
    const inferredSectionId = meta?.sectionId || `sec-10${inferredSection.toLowerCase()}`
    const matchingStudentsCount = studentCountsBySection.get(inferredSection.toUpperCase()) ?? 0

    const metaStatus = meta?.status
    const status: Assignment["status"] =
      metaStatus === "closed"
        ? "closed"
        : metaStatus === "draft"
          ? "draft"
          : "published"
    const sub = dbAsg.subject ?? dbAsg.subjects
    const course = sub?.course ?? sub?.courses

    return {
      id: dbAsg.id,
      institutionId: dbAsg.institutionId,
      academicYearId: dbAsg.academicYearId || "active-academic-year",
      teacherId: teacher.id,
      classId: sub?.courseId ?? "cls-10",
      className: meta?.className || course?.name || "Class 10",
      sectionId: inferredSectionId,
      section: inferredSection,
      subjectId: dbAsg.subjectId,
      subjectName: sub?.name ?? "Subject",
      title: dbAsg.title,
      description: dbAsg.description,
      unit: meta?.unit || "General",
      dueDate: dbAsg.dueDate ? new Date(dbAsg.dueDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
      maxMarks: Math.round(dbAsg.totalPoints || 50),
      allowLateSubmission: meta?.allowLateSubmission ?? true,
      ...(isSchool
        ? { allowResubmission: Boolean(dbAsg.allowResubmission ?? meta?.allowResubmission ?? false) }
        : {}),
      attachmentUrl: dbAsg.attachmentUrl ?? undefined,
      attachmentName: dbAsg.attachmentUrl
        ? decodeURIComponent(dbAsg.attachmentUrl.split("/").pop() || "").replace(/^\d+_/, "")
        : undefined,
      status,
      canEdit: (metaOwnerMap.get(dbAsg.id) === resolved.user.id || resolved.isAdmin || resolved.activeRole === "hod") && status !== "closed",
      totalStudents: matchingStudentsCount,
      submittedCount,
      gradedCount,
      createdAt: dbAsg.createdAt ? new Date(dbAsg.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
    }
  })

  const sectionFiltered = sectionId
    ? liveAssignments.filter((a) => a.sectionId === sectionId)
    : liveAssignments
  const filtered = await Promise.all(sectionFiltered.map(async (assignment) => {
    const meta = metaMap.get(assignment.id)
    const owner = metaOwnerMap.get(assignment.id)
    const visible = owner === resolved.user.id || resolved.isAdmin || resolved.activeRole === "hod"
      ? true
      : typeof meta?.sectionId === "string" &&
        await checkTeacherSectionAllocation(resolved, meta.sectionId) &&
        await checkTeacherSubjectAllocation(resolved, assignment.subjectId)
    return visible ? assignment : null
  })).then((items) => items.filter((item): item is Assignment => item !== null))

  setBoundedMap(assignmentsCache, asgCacheKey, { data: filtered, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return filtered
  } finally {
    inFlightAssignments.delete(asgCacheKey)
  }
  })()

  inFlightAssignments.set(asgCacheKey, computeAsg)
  return clone(await computeAsg)
}

export async function getAssignmentSubmissions(
  assignmentId: string
): Promise<AssignmentSubmission[]> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId

  // TSEC-10: Verify assignment exists in this tenant and check teacher subject allocation
  const assignment = await prisma.assignments.findFirst({
    where: {
      id: assignmentId,
      institutionId: activeTenantId,
    },
    select: { id: true, subjectId: true },
  })
  if (!assignment) {
    throw new TeacherAuthError("Assignment not found in this institution.", "NOT_FOUND", 404)
  }

  const canAccess = await teacherCanAccessAssignment(resolved, assignmentId, assignment.subjectId)
  if (!canAccess) {
    throw new TeacherAuthError("Forbidden: This assignment is outside your authorized classes or subjects.", "FORBIDDEN", 403)
  }

  let dbSubmissions: any[] = []
  try {
    dbSubmissions = await prisma.assignment_submissions.findMany({
      where: {
        assignmentId,
        institutionId: activeTenantId,
      },
      include: {
        student: true,
        assignment: true,
      },
      orderBy: {
        student: {
          rollNumber: "asc",
        },
      },
    })
  } catch (err) {
    console.warn("[getAssignmentSubmissions] DB query error:", err)
    throw new Error("Failed to load assignment submissions from database.")
  }

  if (dbSubmissions.length === 0) {
    return []
  }

  const liveSubs: AssignmentSubmission[] = dbSubmissions.map((s: any) => {
    const isGraded = s.status.toUpperCase() === "GRADED" || s.score !== null
    const statusLower = s.status.toLowerCase()
    const status: AssignmentSubmission["status"] = (
      ["pending", "submitted", "late", "graded", "returned"].includes(statusLower)
        ? statusLower
        : isGraded
          ? "graded"
          : "submitted"
    ) as AssignmentSubmission["status"]

    const st = s.student ?? s.students
    return {
      id: s.id,
      assignmentId: s.assignmentId,
      studentId: s.studentId,
      rollNo: st?.rollNumber ?? "01",
      studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
      submittedAt: s.submittedAt ? s.submittedAt.toISOString() : undefined,
      fileUrl: s.fileUrl ?? undefined,
      fileName: s.fileUrl ? s.fileUrl.split("/").pop() : undefined,
      submissionText: s.textContent ?? undefined,
      status,
      obtainedMarks: s.score,
      feedback: s.feedback ?? undefined,
      gradedAt: isGraded && s.submittedAt ? s.submittedAt.toISOString() : undefined,
    }
  })

  const priorityOrder: Record<AssignmentSubmission["status"], number> = {
    submitted: 0,
    late: 0,
    returned: 1,
    graded: 2,
    pending: 3,
  }
  liveSubs.sort((a, b) => {
    const pDiff = (priorityOrder[a.status] ?? 9) - (priorityOrder[b.status] ?? 9)
    if (pDiff !== 0) return pDiff
    return String(a.rollNo || "").localeCompare(String(b.rollNo || ""), undefined, { numeric: true })
  })

  return clone(liveSubs)
}

export async function createAssignment(
  input: CreateAssignmentInput
): Promise<Assignment> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { teacher } = resolved

  if (!input.title.trim() || !input.description.trim() || !Number.isFinite(input.maxMarks) || input.maxMarks < 1 || input.maxMarks > 200) {
    throw new TeacherAuthError("Assignment title, instructions, and valid maximum marks are required.", "BAD_REQUEST", 400)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || Number.isNaN(new Date(`${input.dueDate}T00:00:00.000Z`).getTime())) {
    throw new TeacherAuthError("A valid assignment due date is required.", "BAD_REQUEST", 400)
  }
  if (new Date(`${input.dueDate}T23:59:59.000Z`) < new Date()) {
    throw new TeacherAuthError("Assignment due date cannot be in the past.", "BAD_REQUEST", 400)
  }
  if (input.status && !["draft", "published"].includes(input.status)) {
    throw new TeacherAuthError("Invalid assignment status.", "BAD_REQUEST", 400)
  }

  // TSEC-11: Verify teacher allocation, subject existence, and AY concurrently
  const [isSectionAlloc, isSubjAlloc, dbSubject, activeAYId, isSchool] = await Promise.all([
    checkTeacherSectionAllocation(resolved, input.sectionId),
    checkTeacherSubjectAllocation(resolved, input.subjectId),
    prisma.subjects.findFirst({
      where: {
        id: input.subjectId,
        institutionId: activeTenantId,
      },
    }),
    resolveCurrentAcademicYearId(activeTenantId),
    isSchoolInstitutionId(activeTenantId),
  ])
  if (!isSectionAlloc) {
    throw new TeacherAuthError(`Forbidden: You are not assigned to class section ${input.sectionId}.`, "FORBIDDEN", 403)
  }
  if (!isSubjAlloc) {
    throw new TeacherAuthError(`Forbidden: You are not assigned to teach subject ${input.subjectId}.`, "FORBIDDEN", 403)
  }
  if (!dbSubject) {
    throw new TeacherAuthError(`Subject '${input.subjectId}' not found in this institution.`, "BAD_REQUEST", 400)
  }
  const validSubjectId = dbSubject.id

  const id = `asg-${input.sectionId}-${Date.now()}`
  const dueDateObj = new Date(`${input.dueDate}T23:59:59.000Z`)

  const attachmentUrl = input.attachmentUrl
    ? input.attachmentUrl
    : input.attachmentName
      ? `/uploads/assignments/${input.attachmentName}`
      : undefined

  // Persist into database inside a multi-tenant transaction
  const secStudentIds = await prisma.$transaction(async (tx: any) => {
    await tx.assignments.create({
      data: {
        id,
        institutionId: activeTenantId,
        subjectId: validSubjectId,
        title: input.title,
        description: input.description,
        dueDate: dueDateObj,
        totalPoints: input.maxMarks,
        attachmentUrl,
        ...(isSchool ? { allowResubmission: input.allowResubmission ?? false } : {}),
        createdAt: new Date(),
      },
    })

    await tx.approval_requests.create({
      data: {
        id: `asg-meta-${id}`,
        institutionId: activeTenantId,
        userId: resolved.user.id,
        requestType: "ASSIGNMENT_META",
        title: input.title,
        status: (input.status ?? "published").toUpperCase(),
        requestedDataJson: JSON.stringify({
          assignmentId: id,
          sectionId: input.sectionId,
          section: input.section,
          className: input.className,
          unit: input.unit || "General",
          allowLateSubmission: input.allowLateSubmission ?? true,
          ...(isSchool ? { allowResubmission: input.allowResubmission ?? false } : {}),
          status: input.status ?? "published",
        }),
      },
    })

    // Fetch section students to initialize roster submissions
    const { semester, section } = parseSectionId(input.sectionId)
    const secStudents = await tx.students.findMany({
      where: {
        institutionId: activeTenantId,
        currentSemester: semester,
        currentSection: section,
        status: "ACTIVE",
      },
      select: { id: true },
      orderBy: { rollNumber: "asc" },
    })

    if (secStudents.length > 0) {
      await tx.assignment_submissions.createMany({
        data: secStudents.map((st: any) => ({
          id: `sub-${id}-${st.id}`,
          institutionId: activeTenantId,
          assignmentId: id,
          studentId: st.id,
          status: "PENDING",
          submittedAt: new Date(),
        })),
        skipDuplicates: true,
      })
    }

    const auditContext = {
      assignmentId: id,
      title: input.title,
      className: input.className,
      section: input.section,
      subjectName: input.subjectName,
      dueDate: input.dueDate,
      maxMarks: input.maxMarks,
      status: input.status ?? "published",
    }
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(), institutionId: activeTenantId, userId: resolved.user.id,
        actorUserId: resolved.user.id, action: "CREATE_ASSIGNMENT", entityType: "ASSIGNMENT", entityId: id,
        newValuesJson: JSON.stringify(auditContext),
      },
    })
    if ((input.status ?? "published") === "published") {
      await tx.audit_logs.create({
        data: {
          id: crypto.randomUUID(), institutionId: activeTenantId, userId: resolved.user.id,
          actorUserId: resolved.user.id, action: "PUBLISH_ASSIGNMENT", entityType: "ASSIGNMENT", entityId: id,
          newValuesJson: JSON.stringify(auditContext),
        },
      })
    }

    return secStudents.map((st: any) => st.id as string)
  }, { maxWait: 15000, timeout: 30000 })

  const rosterCount = secStudentIds.length

  if ((input.status ?? "published") === "published" && secStudentIds.length > 0) {
    runInBackground("createAssignment:notify", () =>
      notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: secStudentIds,
        title: `New Assignment: ${input.title}`,
        message: `A new assignment for ${input.subjectName} ("${input.title}") has been posted. Due date: ${input.dueDate}.`,
        category: "ACADEMIC",
      })
    )
  }

  clearCacheForInst(assignmentsCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)

  const created: Assignment = {
    id,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    teacherId: teacher.id,
    classId: input.classId,
    className: input.className,
    sectionId: input.sectionId,
    section: input.section,
    subjectId: validSubjectId,
    subjectName: input.subjectName,
    title: input.title,
    description: input.description,
    unit: input.unit,
    dueDate: input.dueDate,
    maxMarks: input.maxMarks,
    allowLateSubmission: input.allowLateSubmission ?? true,
    ...(isSchool ? { allowResubmission: input.allowResubmission ?? false } : {}),
    attachmentName: input.attachmentName,
    attachmentUrl,
    status: input.status ?? "published",
    canEdit: true,
    totalStudents: rosterCount,
    submittedCount: 0,
    gradedCount: 0,
    createdAt: new Date().toISOString().slice(0, 10),
  }

  return clone(created)
}

export async function updateAssignment(
  assignmentId: string,
  input: UpdateAssignmentInput
): Promise<Assignment> {
  const resolved = await resolveActiveTeacher()
  const institutionId = resolved.institutionId
  if (!await teacherCanAccessAssignment(resolved, assignmentId, "", true)) {
    throw new TeacherAuthError("Only the assignment owner or HoD may edit this assignment.", "FORBIDDEN", 403)
  }
  const [current, metaRecord, isSchool] = await Promise.all([
    prisma.assignments.findFirst({ where: { id: assignmentId, institutionId }, include: { subject: { select: { name: true } } } }),
    getAssignmentMetaRecord(assignmentId, institutionId),
    isSchoolInstitutionId(institutionId),
  ])
  if (!current || !metaRecord) throw new TeacherAuthError("Assignment not found.", "NOT_FOUND", 404)
  if (new Date() > new Date(current.dueDate)) throw new TeacherAuthError("Closed assignments cannot be edited.", "BAD_REQUEST", 400)
  if (!input.title.trim() || !input.description.trim() || !Number.isFinite(input.maxMarks) || input.maxMarks < 1 || input.maxMarks > 200) {
    throw new TeacherAuthError("Assignment title, instructions, and valid maximum marks are required.", "BAD_REQUEST", 400)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || Number.isNaN(new Date(`${input.dueDate}T00:00:00.000Z`).getTime())) {
    throw new TeacherAuthError("A valid due date is required.", "BAD_REQUEST", 400)
  }
  if (new Date(`${input.dueDate}T23:59:59.000Z`) < new Date()) {
    throw new TeacherAuthError("Assignment due date cannot be in the past.", "BAD_REQUEST", 400)
  }
  let oldMeta: any = {}
  try { oldMeta = metaRecord.requestedDataJson ? JSON.parse(metaRecord.requestedDataJson) : {} } catch {}
  const nextAllowResubmission = isSchool
    ? (input.allowResubmission ?? oldMeta.allowResubmission ?? current.allowResubmission ?? false)
    : undefined
  const newMeta = {
    ...oldMeta,
    unit: input.unit?.trim() || oldMeta.unit,
    allowLateSubmission: input.allowLateSubmission ?? oldMeta.allowLateSubmission ?? true,
    ...(isSchool ? { allowResubmission: nextAllowResubmission } : {}),
    updatedAt: new Date().toISOString(),
  }
  const attachmentUrl = input.clearAttachment
    ? null
    : input.attachmentUrl || current.attachmentUrl || undefined
  const dueDate = new Date(`${input.dueDate}T23:59:59.000Z`)

  await prisma.$transaction(async (tx: any) => {
    await tx.assignments.update({
      where: { id: assignmentId },
      data: {
        title: input.title.trim(),
        description: input.description.trim(),
        dueDate,
        totalPoints: input.maxMarks,
        attachmentUrl,
        ...(isSchool ? { allowResubmission: nextAllowResubmission } : {}),
      },
    })
    await tx.approval_requests.update({
      where: { id: `asg-meta-${assignmentId}` },
      data: { title: input.title.trim(), requestedDataJson: JSON.stringify(newMeta) },
    })
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(), institutionId, userId: resolved.user.id, actorUserId: resolved.user.id,
        action: "EDIT_ASSIGNMENT", entityType: "ASSIGNMENT", entityId: assignmentId,
        oldValuesJson: JSON.stringify({ title: current.title, dueDate: current.dueDate, maxMarks: current.totalPoints }),
        newValuesJson: JSON.stringify({ assignmentId, title: input.title, className: oldMeta.className, section: oldMeta.section, subjectName: (current as any).subject?.name, dueDate: input.dueDate, maxMarks: input.maxMarks, status: oldMeta.status, summary: "Assignment details updated" }),
      },
    })
  })
  clearCacheForInst(assignmentsCache, institutionId)
  const updated = (await getAssignments()).find((item) => item.id === assignmentId)
  if (!updated) throw new Error("Assignment was updated but could not be reloaded.")
  return updated
}

export async function publishAssignment(assignmentId: string): Promise<Assignment> {
  const resolved = await resolveActiveTeacher()
  const institutionId = resolved.institutionId
  if (!await teacherCanAccessAssignment(resolved, assignmentId, "", true)) {
    throw new TeacherAuthError("Only the assignment owner or HoD may publish this assignment.", "FORBIDDEN", 403)
  }
  const [assignment, metaRecord] = await Promise.all([
    prisma.assignments.findFirst({ where: { id: assignmentId, institutionId }, include: { subject: { select: { name: true } } } }),
    getAssignmentMetaRecord(assignmentId, institutionId),
  ])
  if (!assignment || !metaRecord) throw new TeacherAuthError("Assignment not found.", "NOT_FOUND", 404)
  let meta: any = {}
  try { meta = metaRecord.requestedDataJson ? JSON.parse(metaRecord.requestedDataJson) : {} } catch {}
  if (meta.status !== "draft") throw new TeacherAuthError("Only draft assignments can be published.", "BAD_REQUEST", 400)
  if (new Date() > new Date(assignment.dueDate)) throw new TeacherAuthError("The due date has passed; this draft cannot be published.", "BAD_REQUEST", 400)
  const publishedMeta = { ...meta, status: "published", publishedAt: new Date().toISOString() }
  await prisma.$transaction(async (tx: any) => {
    await tx.approval_requests.update({ where: { id: `asg-meta-${assignmentId}` }, data: { status: "PUBLISHED", requestedDataJson: JSON.stringify(publishedMeta) } })
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(), institutionId, userId: resolved.user.id, actorUserId: resolved.user.id,
        action: "PUBLISH_ASSIGNMENT", entityType: "ASSIGNMENT", entityId: assignmentId,
        newValuesJson: JSON.stringify({ assignmentId, title: assignment.title, className: meta.className, section: meta.section, subjectName: assignment.subject?.name, dueDate: assignment.dueDate, status: "published", summary: "Draft assignment published to students" }),
      },
    })
  })
  const studentIds = await resolveTargetStudentIdsForLms(institutionId, { sectionId: meta.sectionId, subjectId: assignment.subjectId })
  if (studentIds.length) runInBackground("publishAssignment:notify", () => notifyStudentAndParents({ institutionId, studentIds, title: `New Assignment: ${assignment.title}`, message: `A new assignment for ${assignment.subject?.name || "your subject"} is available. Due ${new Date(assignment.dueDate).toISOString().slice(0, 10)}.`, category: "ACADEMIC" }))
  clearCacheForInst(assignmentsCache, institutionId)
  clearCacheForInst(dashboardCache, institutionId)
  const updated = (await getAssignments()).find((item) => item.id === assignmentId)
  if (!updated) throw new Error("Assignment was published but could not be reloaded.")
  return updated
}

export async function gradeAssignmentSubmission(
  submissionId: string,
  obtainedMarks: number,
  feedback?: string
): Promise<AssignmentSubmission> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId

  if (!Number.isFinite(obtainedMarks) || (feedback?.length ?? 0) > 5000) {
    throw new TeacherAuthError("Enter a valid grade and feedback of at most 5000 characters.", "BAD_REQUEST", 400)
  }

  // Multi-tenant update in database
  const existingSub = await prisma.assignment_submissions.findFirst({
    where: {
      id: submissionId,
      institutionId: activeTenantId,
    },
    include: {
      student: true,
      assignment: true,
    },
  })

  if (!existingSub) {
    throw new TeacherAuthError("Submission not found in this institution.", "NOT_FOUND", 404)
  }

  // Scope grading access to the creator or a teacher assigned to both this subject and section.
  const canAccess = await teacherCanAccessAssignment(
    resolved,
    existingSub.assignmentId,
    (existingSub as any).assignment?.subjectId
  )
  if (!canAccess) {
    throw new TeacherAuthError("Forbidden: This submission is outside your authorized assignment scope.", "FORBIDDEN", 403)
  }

  if (!["SUBMITTED", "LATE", "GRADED", "RETURNED"].includes(String(existingSub.status).toUpperCase())) {
    throw new TeacherAuthError("Only submitted assignment work can be graded.", "BAD_REQUEST", 400)
  }

  if (existingSub) {
    const maxPoints =
      Number((existingSub as any).assignment?.totalPoints ?? (existingSub as any).assignments?.totalPoints)
    if (!Number.isFinite(maxPoints) || maxPoints <= 0 || obtainedMarks < 0 || obtainedMarks > maxPoints) {
      throw new Error(
        `Validation error: Obtained score (${obtainedMarks}) cannot exceed maximum assignment points (${maxPoints}) or be negative.`
      )
    }

    const metaRecord = await getAssignmentMetaRecord(existingSub.assignmentId, activeTenantId)
    let assignmentMeta: any = {}
    try { assignmentMeta = metaRecord?.requestedDataJson ? JSON.parse(metaRecord.requestedDataJson) : {} } catch {}
    const updatedDb = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.assignment_submissions.update({
        where: { id: submissionId },
        data: {
          score: obtainedMarks,
          feedback: feedback ?? existingSub.feedback,
          status: "GRADED",
        },
        include: { student: true, assignment: true },
      })
      const assignment = (existingSub as any).assignment ?? (existingSub as any).assignments
      const eventContext = {
        assignmentId: existingSub.assignmentId,
        submissionId,
        title: assignment?.title || "Assignment",
        className: assignmentMeta.className,
        section: assignmentMeta.section,
        subjectName: assignment?.subject?.name || assignment?.subjects?.name,
        studentId: existingSub.studentId,
        marks: obtainedMarks,
        maxMarks: maxPoints,
        status: "graded",
      }
      await tx.audit_logs.create({
        data: {
          id: crypto.randomUUID(), institutionId: activeTenantId, userId: resolved.user.id,
          actorUserId: resolved.user.id, action: "EVALUATE_ASSIGNMENT_SUBMISSION", entityType: "ASSIGNMENT", entityId: existingSub.assignmentId,
          newValuesJson: JSON.stringify({ ...eventContext, summary: `Submission ${submissionId} graded ${obtainedMarks}/${maxPoints}` }),
        },
      })
      if (feedback !== undefined && feedback !== existingSub.feedback) {
        await tx.audit_logs.create({
          data: {
            id: crypto.randomUUID(), institutionId: activeTenantId, userId: resolved.user.id,
            actorUserId: resolved.user.id, action: "UPDATE_ASSIGNMENT_FEEDBACK", entityType: "ASSIGNMENT", entityId: existingSub.assignmentId,
            newValuesJson: JSON.stringify({ ...eventContext, summary: `Feedback updated for submission ${submissionId}` }),
          },
        })
      }
      return updated
    })

    const st = updatedDb.student ?? updatedDb.students
    const updated: AssignmentSubmission = {
      id: updatedDb.id,
      assignmentId: updatedDb.assignmentId,
      studentId: updatedDb.studentId,
      rollNo: st?.rollNumber ?? "01",
      studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
      submittedAt: updatedDb.submittedAt ? new Date(updatedDb.submittedAt).toISOString() : new Date().toISOString(),
      fileUrl: updatedDb.fileUrl ?? undefined,
      fileName: updatedDb.fileUrl ? updatedDb.fileUrl.split("/").pop() : undefined,
      submissionText: updatedDb.textContent ?? undefined,
      status: "graded",
      obtainedMarks: updatedDb.score,
      feedback: updatedDb.feedback ?? undefined,
      gradedAt: new Date().toISOString(),
    }

    runInBackground("gradeAssignmentSubmission:notify", () =>
      notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: [updatedDb.studentId],
        includeParents: false,
        title: `Assignment Graded: ${(existingSub as any).assignment?.title || "Coursework"}`,
        message: `Your submission has been graded (${obtainedMarks} marks).${feedback ? ` Feedback: ${feedback}` : ""}`,
        category: "ACADEMIC",
      })
    )

    clearCacheForInst(assignmentsCache, activeTenantId)
    clearCacheForInst(dashboardCache, activeTenantId)
    return clone(updated)
  }

  throw new Error(`Assignment submission "${submissionId}" not found in this institution.`)
}

// ---------------------------------------------------------------------------
// Learning Materials
// ---------------------------------------------------------------------------
async function resolveTargetStudentIdsForLms(
  institutionId: string,
  opts: { sectionId?: string; section?: string; subjectId?: string }
): Promise<string[]> {
  if (opts.sectionId) {
    const { semester, section } = parseSectionId(opts.sectionId)
    const secStudents = await prisma.students.findMany({
      where: {
        institutionId,
        currentSemester: semester,
        currentSection: section,
        status: "ACTIVE",
      },
      select: { id: true },
    })
    if (secStudents.length > 0) {
      return secStudents.map((s: any) => s.id as string)
    }
  }

  if (opts.subjectId) {
    const sub = await prisma.subjects.findFirst({
      where: { id: opts.subjectId, institutionId },
      select: { semester: true, courseId: true },
    })
    if (sub) {
      const subStudents = await prisma.students.findMany({
        where: {
          institutionId,
          status: "ACTIVE",
          ...(sub.semester ? { currentSemester: sub.semester } : {}),
          ...(opts.section ? { currentSection: opts.section } : {}),
        },
        select: { id: true },
      })
      if (subStudents.length > 0) {
        return subStudents.map((s: any) => s.id as string)
      }
    }
  }

  return []
}

export async function getLearningMaterials(filters?: {
  subjectId?: string
  unit?: string
}): Promise<LearningMaterial[]> {
  const resolved = await resolveActiveTeacher()
  const { teacher, institutionId } = resolved
  const activeTenantId = institutionId
  const lmsKey = `${activeTenantId}|${teacher.id}|${resolved.activeRole || "teacher"}|${filters?.subjectId || ""}|${filters?.unit || ""}`
  const cachedLms = lmsCache.get(lmsKey)
  if (cachedLms && Date.now() - cachedLms.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedLms.data)
  }

  let allowedSubjectIds: string[] | undefined = undefined
  if (
    !resolved.isAdmin &&
    resolved.activeRole !== "hod" &&
    resolved.activeRole !== "class_teacher" &&
    !resolved.availableRoles?.includes("hod") &&
    !resolved.availableRoles?.includes("class_teacher")
  ) {
    try {
      const slots = await getScopedTeacherSlots(teacher.id, activeTenantId)
      const ids = Array.from(new Set(slots.map((s: any) => s.subjectId).filter(Boolean) as string[]))
      if (ids.length > 0) allowedSubjectIds = ids
    } catch {}
    if (filters?.subjectId && allowedSubjectIds && !allowedSubjectIds.includes(filters.subjectId)) {
      return []
    }
  }

  let isSchool = false
  let dbMaterials: any[] = []
  let dbMaterialMetas: any[] = []
  try {
    const [schoolFlag, matsRes, metasRes] = await Promise.all([
      isSchoolInstitutionId(activeTenantId),
      prisma.lms_course_materials.findMany({
        where: {
          institutionId: activeTenantId,
          ...(filters?.subjectId
            ? { subjectId: filters.subjectId }
            : allowedSubjectIds
              ? { subjectId: { in: allowedSubjectIds } }
              : {}),
        },
        select: {
          id: true,
          institutionId: true,
          subjectId: true,
          title: true,
          description: true,
          fileUrl: true,
          fileType: true,
          fileSizeBytes: true,
          unitNumber: true,
          uploadedAt: true,
          subject: {
            select: {
              name: true,
              courseId: true,
              course: { select: { name: true } },
            },
          },
        },
        orderBy: { uploadedAt: "desc" },
        take: 200,
      }),
      prisma.approval_requests.findMany({
        where: { institutionId: activeTenantId, requestType: "LMS_MATERIAL_META" },
        select: { requestedDataJson: true },
        take: 300,
      }),
    ])
    isSchool = schoolFlag
    dbMaterials = matsRes
    dbMaterialMetas = metasRes
  } catch (err) {
    console.warn("[getLearningMaterials] DB query error:", err)
  }

  const lmsMetaMap = new Map<string, any>()
  for (const m of dbMaterialMetas) {
    try {
      const parsed = JSON.parse(m.requestedDataJson)
      if (parsed?.materialId) lmsMetaMap.set(parsed.materialId, parsed)
    } catch {}
  }

  const liveMaterials: LearningMaterial[] = dbMaterials.map((m: any) => {
    const meta = lmsMetaMap.get(m.id)
    const unitLabel = meta?.unit || formatUnitLabel(m.unitNumber)
    const sub = m.subject ?? m.subjects
    const course = sub?.course ?? sub?.courses
    return {
      id: m.id,
      institutionId: m.institutionId,
      academicYearId: "active-academic-year",
      teacherId: teacher.id,
      classId: sub?.courseId ?? "cls-10",
      className: meta?.className || course?.name || "Class 10",
      section: meta?.section || "A & B",
      subjectId: m.subjectId,
      subjectName: sub?.name ?? "Mathematics",
      unit: unitLabel,
      title: m.title,
      description: m.description ?? undefined,
      type: mapMaterialType(m.fileType),
      fileUrl: m.fileUrl,
      fileSizeLabel: formatFileSizeLabel(m.fileSizeBytes),
      isPublished: meta?.isPublished ?? true,
      ...(isSchool
        ? { allowDownload: Boolean(m.allowDownload ?? meta?.allowDownload ?? true) }
        : {}),
      uploadedAt: m.uploadedAt.toISOString().slice(0, 10),
    }
  })

  const filtered = liveMaterials.filter((item) => {
    if (filters?.subjectId && item.subjectId !== filters.subjectId) {
      return false
    }
    if (filters?.unit && item.unit.toLowerCase() !== filters.unit.toLowerCase()) {
      return false
    }
    return true
  })

  setBoundedMap(lmsCache, lmsKey, { data: filtered, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return clone(filtered)
}

export async function createLearningMaterial(
  input: CreateLearningMaterialInput
): Promise<LearningMaterial> {
  const resolved = await resolveActiveTeacher()
  const { teacher, user, institutionId } = resolved
  const activeTenantId = institutionId

  if (!(await checkTeacherSubjectAllocation(resolved, input.subjectId))) {
    throw new TeacherAuthError(`Forbidden: You are not assigned to teach subject ${input.subjectId}.`, "FORBIDDEN", 403)
  }
  const dbSubject = await prisma.subjects.findFirst({
    where: {
      id: input.subjectId,
      institutionId: activeTenantId,
    },
  })
  if (!dbSubject) {
    throw new TeacherAuthError(`Subject '${input.subjectId}' not found in this institution.`, "BAD_REQUEST", 400)
  }
  const validSubjectId = dbSubject.id

  const isSchool = await isSchoolInstitutionId(activeTenantId)
  const id = `lm-${Date.now()}`
  const unitNumber = parseUnitNumber(input.unit) ?? 1
  const fileSizeBytes = parseFileSizeLabel(input.fileSizeLabel)
  const isPublished = input.isPublished ?? true
  const allowDownload = isSchool ? (input.allowDownload ?? true) : undefined

  await prisma.$transaction(async (tx: any) => {
    await tx.lms_course_materials.create({
      data: {
        id,
        institutionId: activeTenantId,
        subjectId: validSubjectId,
        title: input.title,
        description: input.description,
        fileUrl: input.fileUrl,
        fileType: input.type,
        fileSizeBytes,
        unitNumber,
        ...(isSchool ? { allowDownload } : {}),
        uploadedAt: new Date(),
      },
    })

    await tx.approval_requests.create({
      data: {
        id: `lms-meta-${id}`,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "LMS_MATERIAL_META",
        title: input.title,
        status: isPublished ? "PUBLISHED" : "DRAFT",
        requestedDataJson: JSON.stringify({
          materialId: id,
          section: input.section,
          className: input.className,
          unit: input.unit,
          isPublished,
          ...(isSchool ? { allowDownload } : {}),
        }),
      },
    })

    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action: isPublished ? "PUBLISH_LMS_MATERIAL" : "CREATE_LMS_MATERIAL",
        entityType: "LMS_MATERIAL",
        entityId: id,
        newValuesJson: JSON.stringify({
          materialId: id,
          title: input.title,
          className: input.className,
          section: input.section,
          subjectName: input.subjectName,
          unit: input.unit,
          isPublished,
          summary: isPublished ? "Study material uploaded & published" : "Study material saved as draft",
        }),
      },
    })
  }, { maxWait: 15000, timeout: 30000 })

  const created: LearningMaterial = {
    id,
    institutionId: activeTenantId,
    academicYearId: await resolveCurrentAcademicYearId(activeTenantId),
    teacherId: teacher.id,
    classId: input.classId,
    className: input.className,
    section: input.section,
    subjectId: validSubjectId,
    subjectName: input.subjectName,
    unit: input.unit,
    title: input.title,
    description: input.description,
    type: input.type,
    fileUrl: input.fileUrl,
    fileSizeLabel: input.fileSizeLabel,
    isPublished,
    ...(isSchool ? { allowDownload } : {}),
    uploadedAt: new Date().toISOString().slice(0, 10),
  }

  if (created.isPublished) {
    runInBackground("createLearningMaterial:notify", async () => {
      const targetStudentIds = await resolveTargetStudentIdsForLms(activeTenantId, {
        section: input.section,
        subjectId: validSubjectId,
      })
      if (targetStudentIds.length > 0) {
        await notifyStudentAndParents({
          institutionId: activeTenantId,
          studentIds: targetStudentIds,
          includeParents: false,
          title: `New Study Material: ${input.title}`,
          message: `New ${input.type} study material for ${input.subjectName} ("${input.title}", ${input.unit}) is now available in LMS.`,
          category: "ACADEMIC",
        })
      }
    })
  }

  clearCacheForInst(lmsCache, activeTenantId)
  clearCacheForInst(deptFacultyCache, activeTenantId)
  return clone(created)
}

export async function updateLearningMaterial(
  materialId: string,
  input: UpdateLearningMaterialInput
): Promise<LearningMaterial> {
  const resolved = await resolveActiveTeacher()
  const { teacher, user, institutionId } = resolved
  const activeTenantId = institutionId

  const [existingMat, existingMeta, isSchool] = await Promise.all([
    prisma.lms_course_materials.findFirst({
      where: { id: materialId, institutionId: activeTenantId },
      include: { subject: { select: { name: true, courseId: true, course: { select: { name: true } } } } },
    }),
    prisma.approval_requests.findFirst({
      where: { id: `lms-meta-${materialId}`, institutionId: activeTenantId, requestType: "LMS_MATERIAL_META" },
    }),
    isSchoolInstitutionId(activeTenantId),
  ])
  if (!existingMat) {
    throw new TeacherAuthError("Study material not found in this institution.", "NOT_FOUND", 404)
  }
  const isAllocated =
    existingMeta?.userId === user.id ||
    (await checkTeacherSubjectAllocation(resolved, existingMat.subjectId))
  if (!isAllocated) {
    throw new TeacherAuthError("Forbidden: You are not assigned to manage this material.", "FORBIDDEN", 403)
  }

  let oldMeta: any = {}
  try {
    oldMeta = existingMeta?.requestedDataJson ? JSON.parse(existingMeta.requestedDataJson) : {}
  } catch {}
  const wasPublished = Boolean(oldMeta?.isPublished ?? true)
  const nextPublished = input.isPublished ?? wasPublished
  const nextAllowDownload = isSchool
    ? (input.allowDownload ?? oldMeta?.allowDownload ?? existingMat.allowDownload ?? true)
    : undefined
  const unitNumber = parseUnitNumber(input.unit) ?? existingMat.unitNumber ?? 1
  const nextFileUrl = input.fileUrl?.trim() || existingMat.fileUrl
  const nextFileSizeBytes = input.fileSizeLabel
    ? parseFileSizeLabel(input.fileSizeLabel)
    : existingMat.fileSizeBytes

  await prisma.$transaction(async (tx: any) => {
    await tx.lms_course_materials.update({
      where: { id: materialId },
      data: {
        title: input.title.trim(),
        description: input.description?.trim() || null,
        fileType: input.type,
        fileUrl: nextFileUrl,
        fileSizeBytes: nextFileSizeBytes,
        unitNumber,
        ...(isSchool ? { allowDownload: nextAllowDownload } : {}),
      },
    })
    await tx.approval_requests.upsert({
      where: { id: `lms-meta-${materialId}` },
      update: {
        title: input.title.trim(),
        status: nextPublished ? "PUBLISHED" : "DRAFT",
        requestedDataJson: JSON.stringify({
          ...oldMeta,
          materialId,
          unit: input.unit.trim(),
          isPublished: nextPublished,
          ...(isSchool ? { allowDownload: nextAllowDownload } : {}),
        }),
      },
      create: {
        id: `lms-meta-${materialId}`,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "LMS_MATERIAL_META",
        title: input.title.trim(),
        status: nextPublished ? "PUBLISHED" : "DRAFT",
        requestedDataJson: JSON.stringify({
          materialId,
          section: oldMeta?.section || "A",
          className: oldMeta?.className || existingMat.subject?.course?.name || "Class 10",
          unit: input.unit.trim(),
          isPublished: nextPublished,
          ...(isSchool ? { allowDownload: nextAllowDownload } : {}),
        }),
      },
    })
    const action =
      !wasPublished && nextPublished
        ? "PUBLISH_LMS_MATERIAL"
        : wasPublished && !nextPublished
          ? "UNPUBLISH_LMS_MATERIAL"
          : "EDIT_LMS_MATERIAL"
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action,
        entityType: "LMS_MATERIAL",
        entityId: materialId,
        newValuesJson: JSON.stringify({
          materialId,
          title: input.title.trim(),
          className: oldMeta?.className || existingMat.subject?.course?.name,
          section: oldMeta?.section,
          subjectName: existingMat.subject?.name,
          unit: input.unit.trim(),
          isPublished: nextPublished,
          summary:
            !wasPublished && nextPublished
              ? "Draft material published to students"
              : wasPublished && !nextPublished
                ? "Material moved back to draft"
                : "Study material updated",
        }),
      },
    })
  })

  if (!wasPublished && nextPublished) {
    runInBackground("updateLearningMaterial:notify", async () => {
      const targetStudentIds = await resolveTargetStudentIdsForLms(activeTenantId, {
        section: oldMeta?.section,
        subjectId: existingMat.subjectId,
      })
      if (targetStudentIds.length > 0) {
        await notifyStudentAndParents({
          institutionId: activeTenantId,
          studentIds: targetStudentIds,
          includeParents: false,
          title: `New Study Material: ${input.title.trim()}`,
          message: `New ${input.type} study material for ${existingMat.subject?.name || "your subject"} ("${input.title.trim()}", ${input.unit.trim()}) is now available in LMS.`,
          category: "ACADEMIC",
        })
      }
    })
  }

  clearCacheForInst(lmsCache, activeTenantId)
  clearCacheForInst(deptFacultyCache, activeTenantId)

  return {
    id: materialId,
    institutionId: activeTenantId,
    academicYearId: await resolveCurrentAcademicYearId(activeTenantId),
    teacherId: teacher.id,
    classId: existingMat.subject?.courseId ?? "cls-10",
    className: oldMeta?.className || existingMat.subject?.course?.name || "Class 10",
    section: oldMeta?.section || "A",
    subjectId: existingMat.subjectId,
    subjectName: existingMat.subject?.name ?? "Subject",
    unit: input.unit.trim(),
    title: input.title.trim(),
    description: input.description?.trim() || undefined,
    type: input.type,
    fileUrl: nextFileUrl,
    fileSizeLabel: formatFileSizeLabel(nextFileSizeBytes),
    isPublished: nextPublished,
    ...(isSchool ? { allowDownload: nextAllowDownload } : {}),
    uploadedAt: existingMat.uploadedAt ? new Date(existingMat.uploadedAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
  }
}

export async function deleteLearningMaterial(materialId: string): Promise<void> {
  const resolved = await resolveActiveTeacher()
  const { user, institutionId } = resolved
  const activeTenantId = institutionId

  const [existingMat, existingMeta] = await Promise.all([
    prisma.lms_course_materials.findFirst({
      where: { id: materialId, institutionId: activeTenantId },
      include: { subject: { select: { name: true } } },
    }),
    prisma.approval_requests.findFirst({
      where: { id: `lms-meta-${materialId}`, institutionId: activeTenantId, requestType: "LMS_MATERIAL_META" },
    }),
  ])
  if (!existingMat) {
    throw new TeacherAuthError("Study material not found in this institution.", "NOT_FOUND", 404)
  }
  const isAllocated =
    existingMeta?.userId === user.id ||
    (await checkTeacherSubjectAllocation(resolved, existingMat.subjectId))
  if (!isAllocated) {
    throw new TeacherAuthError("Forbidden: You are not assigned to delete this material.", "FORBIDDEN", 403)
  }
  let meta: any = {}
  try {
    meta = existingMeta?.requestedDataJson ? JSON.parse(existingMeta.requestedDataJson) : {}
  } catch {}

  await prisma.$transaction(async (tx: any) => {
    await tx.lms_course_materials.deleteMany({
      where: {
        id: materialId,
        institutionId: activeTenantId,
      },
    })
    await tx.approval_requests.deleteMany({
      where: {
        id: `lms-meta-${materialId}`,
        institutionId: activeTenantId,
      },
    })
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action: "DELETE_LMS_MATERIAL",
        entityType: "LMS_MATERIAL",
        entityId: materialId,
        newValuesJson: JSON.stringify({
          materialId,
          title: existingMat.title,
          className: meta?.className,
          section: meta?.section,
          subjectName: existingMat.subject?.name,
          summary: "Study material deleted",
        }),
      },
    })
  })
  clearCacheForInst(lmsCache, activeTenantId)
  clearCacheForInst(deptFacultyCache, activeTenantId)
}

// ---------------------------------------------------------------------------
// Quizzes
// ---------------------------------------------------------------------------
export async function getQuizzes(sectionId?: string): Promise<Quiz[]> {
  const resolved = await resolveActiveTeacher()
  const { teacher, institutionId } = resolved
  const activeTenantId = institutionId
  const qzKey = `${activeTenantId}|${teacher.id}|${resolved.activeRole || "teacher"}|${sectionId || ""}`

  const cachedQz = quizzesCache.get(qzKey)
  if (cachedQz && Date.now() - cachedQz.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedQz.data)
  }
  const existingQzFlight = inFlightQuizzes.get(qzKey)
  if (existingQzFlight) {
    return clone(await existingQzFlight)
  }

  const computeQz = (async (): Promise<Quiz[]> => {
  try {
  let allowedSubjectIds: string[] | undefined = undefined
  if (
    !resolved.isAdmin &&
    resolved.activeRole !== "hod" &&
    resolved.activeRole !== "class_teacher" &&
    !resolved.availableRoles?.includes("hod") &&
    !resolved.availableRoles?.includes("class_teacher")
  ) {
    try {
      const slots = await getScopedTeacherSlots(teacher.id, activeTenantId)
      const ids = Array.from(new Set(slots.map((s: any) => s.subjectId).filter(Boolean) as string[]))
      if (ids.length > 0) allowedSubjectIds = ids
    } catch {}
  }

  let dbQuizzes: any[] = []
  let dbQuizConfigs: any[] = []
  const questionsByQuizId = new Map<string, any[]>()
  const attemptCountsByQuizId = new Map<string, number>()
  const studentCountsBySection = new Map<string, number>()
  try {
    const [qzRes, cfgRes, stGroups] = await Promise.all([
      prisma.quizzes.findMany({
        where: {
          institutionId: activeTenantId,
          ...(allowedSubjectIds ? { subjectId: { in: allowedSubjectIds } } : {}),
        },
        select: {
          id: true,
          institutionId: true,
          subjectId: true,
          title: true,
          durationMinutes: true,
          totalPoints: true,
          createdAt: true,
          subject: {
            select: {
              name: true,
              courseId: true,
              course: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.approval_requests.findMany({
        where: { institutionId: activeTenantId, requestType: "QUIZ_CONFIG" },
        select: { id: true, status: true, requestedDataJson: true },
        take: 200,
      }),
      prisma.students.groupBy({
        by: ["currentSection"],
        where: { institutionId: activeTenantId, status: "ACTIVE" },
        _count: { _all: true },
      }),
    ])
    dbQuizzes = qzRes
    dbQuizConfigs = cfgRes
    const quizIds = qzRes.map((q: any) => q.id)
    if (quizIds.length > 0) {
      const [qQuesRes, qAttGroups] = await Promise.all([
        prisma.quiz_questions.findMany({
          where: { quizId: { in: quizIds } },
          select: {
            id: true,
            quizId: true,
            questionText: true,
            optionA: true,
            optionB: true,
            optionC: true,
            optionD: true,
            correctOption: true,
            points: true,
          },
          orderBy: { id: "asc" },
        }),
        prisma.quiz_attempts.groupBy({
          by: ["quizId"],
          where: { institutionId: activeTenantId, quizId: { in: quizIds } },
          _count: { _all: true },
        }),
      ])
      for (const ques of qQuesRes as any[]) {
        const list = questionsByQuizId.get(ques.quizId) || []
        list.push(ques)
        questionsByQuizId.set(ques.quizId, list)
      }
      for (const grp of qAttGroups as any[]) {
        attemptCountsByQuizId.set(grp.quizId, Number(grp._count?._all ?? 0))
      }
    }
    for (const grp of stGroups as any[]) {
      const secKey = String(grp.currentSection || "").toUpperCase()
      if (secKey) {
        studentCountsBySection.set(secKey, (studentCountsBySection.get(secKey) || 0) + (grp._count?._all ?? 0))
      }
    }
  } catch (err) {
    console.warn("[getQuizzes] DB query error:", err)
  }

  const quizCfgMap = new Map<string, any>()
  for (const cfg of dbQuizConfigs) {
    try {
      const parsed = JSON.parse(cfg.requestedDataJson)
      if (parsed?.quizId) {
        quizCfgMap.set(parsed.quizId, { ...parsed, dbStatus: cfg.status })
      }
    } catch {}
  }

  const liveQuizzes: Quiz[] = dbQuizzes.map((q: any) => {
    const cfg = quizCfgMap.get(q.id)
    const questionMeta = cfg?.questionMeta || {}
    const rawQuestions = questionsByQuizId.get(q.id) ?? []
    const questions: QuizQuestion[] = rawQuestions.map((ques: any, idx: number) => {
      const qType = questionMeta[ques.id]?.questionType ||
        (!ques.optionA && !ques.optionB && !ques.optionC && !ques.optionD ? "short_answer" : "mcq")
      return {
        id: ques.id,
        quizId: ques.quizId,
        questionNumber: idx + 1,
        prompt: ques.questionText,
        questionType: qType,
        options: qType === "short_answer" ? undefined : [ques.optionA, ques.optionB, ques.optionC, ques.optionD].filter(Boolean),
        correctAnswer: ques.correctOption,
        marks: ques.points,
      }
    })

    const totalMarks = Math.round(
      q.totalPoints || questions.reduce((sum, item) => sum + item.marks, 0)
    )

    const sub = q.subject ?? q.subjects
    const course = sub?.course ?? sub?.courses
    const secName = cfg?.section || "A"
    const rawCfgStatus = String(cfg?.status || cfg?.dbStatus || "published").toLowerCase()
    const status: Quiz["status"] =
      rawCfgStatus === "closed" ? "closed" : rawCfgStatus === "draft" ? "draft" : "published"

    return {
      id: q.id,
      institutionId: q.institutionId,
      academicYearId: "active-academic-year",
      teacherId: teacher.id,
      classId: sub?.courseId ?? "cls-10",
      className: cfg?.className || course?.name || "Class 10",
      sectionId: cfg?.sectionId || sectionId || "",
      section: secName,
      subjectId: q.subjectId,
      subjectName: sub?.name ?? "Mathematics",
      title: q.title,
      description: cfg?.description || undefined,
      durationMinutes: q.durationMinutes,
      totalMarks,
      scheduledAt: cfg?.scheduledAt || q.createdAt.toISOString().slice(0, 16),
      closesAt: cfg?.closesAt || new Date(q.createdAt.getTime() + 7 * 86400000).toISOString().slice(0, 16),
      status,
      questions,
      attemptCount: attemptCountsByQuizId.get(q.id) ?? 0,
      totalStudents: studentCountsBySection.get(secName.toUpperCase()) ?? 0,
    }
  })

  const filtered = sectionId
    ? liveQuizzes.filter((q) => !q.sectionId || q.sectionId === sectionId)
    : liveQuizzes

  setBoundedMap(quizzesCache, qzKey, { data: filtered, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return filtered
  } finally {
    inFlightQuizzes.delete(qzKey)
  }
  })()

  inFlightQuizzes.set(qzKey, computeQz)
  return clone(await computeQz)
}

export async function getQuizSubmissions(
  quizId: string
): Promise<QuizSubmission[]> {
  const { institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  let dbAttempts: any[] = []
  let cfgMeta: any = {}
  try {
    const [attemptsRes, cfgRes] = await Promise.all([
      prisma.quiz_attempts.findMany({
        where: {
          quizId,
          institutionId: activeTenantId,
        },
        include: {
          student: true,
          quiz: true,
        },
        orderBy: { submittedAt: "desc" },
      }),
      prisma.approval_requests.findFirst({
        where: { id: `quiz-cfg-${quizId}`, institutionId: activeTenantId, requestType: "QUIZ_CONFIG" },
        select: { requestedDataJson: true },
      }),
    ])
    dbAttempts = attemptsRes
    if (cfgRes?.requestedDataJson) {
      try { cfgMeta = JSON.parse(cfgRes.requestedDataJson) } catch {}
    }
  } catch (err) {
    console.warn("[getQuizSubmissions] DB query error:", err)
  }

  const hasShortAnswer = Object.values(cfgMeta?.questionMeta || {}).some(
    (q: any) => q?.questionType === "short_answer"
  )

  if (dbAttempts.length > 0) {
    const liveSubs: QuizSubmission[] = dbAttempts.map((att: any) => {
      let answers: Record<string, string> = {}
      let feedback: string | undefined = undefined
      let evaluated = false

      try {
        const parsed = JSON.parse(att.answersJson)
        if (parsed && typeof parsed === "object") {
          if ("answers" in parsed && typeof parsed.answers === "object") {
            answers = parsed.answers
            feedback = parsed.feedback
            evaluated = Boolean(parsed.evaluated)
          } else {
            answers = parsed
          }
        }
      } catch {}

      const st = att.student ?? att.students
      const qz = att.quiz ?? att.quizzes

      return {
        id: att.id,
        quizId: att.quizId,
        studentId: att.studentId,
        rollNo: st?.rollNumber ?? "01",
        studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
        startedAt: att.submittedAt ? new Date(att.submittedAt).toISOString() : new Date().toISOString(),
        submittedAt: att.submittedAt ? new Date(att.submittedAt).toISOString() : new Date().toISOString(),
        score: att.score ?? 0,
        totalMarks: Math.round(qz?.totalPoints ?? 20),
        status: hasShortAnswer && !evaluated ? "submitted" : "graded",
        answers,
        feedback,
      }
    })

    return clone(liveSubs)
  }

  return []
}

export async function createQuiz(input: CreateQuizInput): Promise<Quiz> {
  const resolved = await resolveActiveTeacher()
  const { teacher, user, institutionId } = resolved
  const activeTenantId = institutionId

  const [isSectionAlloc, isSubjAlloc, dbSubject] = await Promise.all([
    checkTeacherSectionAllocation(resolved, input.sectionId),
    checkTeacherSubjectAllocation(resolved, input.subjectId),
    prisma.subjects.findFirst({
      where: { id: input.subjectId, institutionId: activeTenantId },
    }),
  ])
  if (!isSectionAlloc || !isSubjAlloc) {
    throw new TeacherAuthError("Forbidden: You are not assigned to this class section and subject.", "FORBIDDEN", 403)
  }
  if (!dbSubject) {
    throw new TeacherAuthError(`Subject '${input.subjectId}' not found in this institution.`, "BAD_REQUEST", 400)
  }

  const quizId = `quiz-${input.sectionId}-${Date.now()}`
  const questions: QuizQuestion[] = input.questions.map((q, idx) => {
    let normalizedCorrect = q.correctAnswer
    if (q.questionType === "mcq") {
      const opts = q.options || []
      const letterMatch = q.correctAnswer.match(/^(?:Option\s+)?([A-D])$/i)
      if (letterMatch) {
        normalizedCorrect = letterMatch[1].toUpperCase()
      } else {
        const optIdx = opts.findIndex((o) => o.trim() === q.correctAnswer.trim())
        if (optIdx >= 0 && optIdx < 4) {
          normalizedCorrect = ["A", "B", "C", "D"][optIdx]
        }
      }
    }
    return {
      ...q,
      correctAnswer: normalizedCorrect,
      id: `${quizId}-q-${idx + 1}`,
      quizId,
    }
  })
  const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0)
  const validSubjectId = dbSubject.id
  const initialStatus: Quiz["status"] = input.status ?? "published"

  const questionMeta: Record<string, { questionType: string }> = {}
  for (const q of questions) {
    questionMeta[q.id] = { questionType: q.questionType }
  }

  const { semester, section } = parseSectionId(input.sectionId)
  const secStudents = await prisma.students.findMany({
    where: {
      institutionId: activeTenantId,
      currentSemester: semester,
      currentSection: section,
      status: "ACTIVE",
    },
    select: { id: true },
  })

  // Create quiz, questions, and persistent QUIZ_CONFIG in Prisma transaction
  await prisma.$transaction(async (tx: any) => {
    await tx.quizzes.create({
      data: {
        id: quizId,
        institutionId: activeTenantId,
        subjectId: validSubjectId,
        title: input.title,
        durationMinutes: input.durationMinutes,
        totalPoints: totalMarks,
        createdAt: new Date(),
      },
    })

    if (questions.length > 0) {
      await tx.quiz_questions.createMany({
        data: questions.map((q) => {
          const opts = q.options || []
          return {
            id: q.id,
            quizId,
            questionText: q.prompt,
            optionA: opts[0] || "",
            optionB: opts[1] || "",
            optionC: opts[2] || "",
            optionD: opts[3] || "",
            correctOption: q.correctAnswer,
            points: q.marks,
          }
        }),
      })
    }

    await tx.approval_requests.create({
      data: {
        id: `quiz-cfg-${quizId}`,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "QUIZ_CONFIG",
        title: input.title,
        status: initialStatus.toUpperCase(),
        requestedDataJson: JSON.stringify({
          quizId,
          sectionId: input.sectionId,
          section: input.section,
          className: input.className,
          description: input.description,
          scheduledAt: input.scheduledAt,
          closesAt: input.closesAt,
          status: initialStatus,
          questionMeta,
        }),
      },
    })

    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action: initialStatus === "published" ? "PUBLISH_QUIZ" : "CREATE_QUIZ",
        entityType: "QUIZ",
        entityId: quizId,
        newValuesJson: JSON.stringify({
          quizId,
          title: input.title,
          className: input.className,
          section: input.section,
          subjectName: input.subjectName,
          totalMarks,
          status: initialStatus,
          summary: initialStatus === "published" ? `Quiz published (${totalMarks} marks)` : "Quiz saved as draft",
        }),
      },
    })
  }, { maxWait: 15000, timeout: 30000 })

  if (initialStatus === "published") {
    const secIds = secStudents.map((s: any) => s.id as string).filter(Boolean)
    runInBackground("createQuiz:notify", async () => {
      const targetStudentIds =
        secIds.length > 0
          ? secIds
          : await resolveTargetStudentIdsForLms(activeTenantId, {
              sectionId: input.sectionId,
              section: input.section,
              subjectId: validSubjectId,
            })
      if (targetStudentIds.length > 0) {
        await notifyStudentAndParents({
          institutionId: activeTenantId,
          studentIds: targetStudentIds,
          title: `New Quiz Published: ${input.title}`,
          message: `A new quiz for ${input.subjectName} ("${input.title}", ${totalMarks} marks, ${input.durationMinutes} mins) is now open in your LMS portal.`,
          category: "ACADEMIC",
        })
      }
    })
  }

  clearCacheForInst(quizzesCache, activeTenantId)

  const created: Quiz = {
    id: quizId,
    institutionId: activeTenantId,
    academicYearId: await resolveCurrentAcademicYearId(activeTenantId),
    teacherId: teacher.id,
    classId: input.classId,
    className: input.className,
    sectionId: input.sectionId,
    section: input.section,
    subjectId: validSubjectId,
    subjectName: input.subjectName,
    title: input.title,
    description: input.description,
    durationMinutes: input.durationMinutes,
    totalMarks,
    scheduledAt: input.scheduledAt,
    closesAt: input.closesAt,
    status: initialStatus,
    questions,
    attemptCount: 0,
    totalStudents: secStudents.length,
  }

  return clone(created)
}

export async function updateQuiz(
  quizId: string,
  input: UpdateQuizInput
): Promise<Quiz> {
  const resolved = await resolveActiveTeacher()
  const { teacher, user, institutionId } = resolved
  const activeTenantId = institutionId

  const [dbQuiz, existingCfg] = await Promise.all([
    prisma.quizzes.findFirst({
      where: { id: quizId, institutionId: activeTenantId },
      include: {
        subject: { include: { course: true } },
        questions: { orderBy: { id: "asc" } },
        attempts: { select: { id: true } },
      },
    }),
    prisma.approval_requests.findFirst({
      where: { id: `quiz-cfg-${quizId}`, institutionId: activeTenantId, requestType: "QUIZ_CONFIG" },
    }),
  ])
  if (!dbQuiz) {
    throw new TeacherAuthError("Quiz not found in this institution.", "NOT_FOUND", 404)
  }
  const isAllowed =
    existingCfg?.userId === user.id ||
    (await checkTeacherSubjectAllocation(resolved, dbQuiz.subjectId))
  if (!isAllowed) {
    throw new TeacherAuthError("Forbidden: You are not assigned to edit this quiz.", "FORBIDDEN", 403)
  }
  const attempts = dbQuiz.attempts ?? dbQuiz.quiz_attempts ?? []
  if (attempts.length > 0 && input.questions) {
    throw new TeacherAuthError("Quiz questions cannot be modified after students have submitted attempts.", "BAD_REQUEST", 400)
  }

  let parsedCfg: any = {}
  try {
    parsedCfg = existingCfg?.requestedDataJson ? JSON.parse(existingCfg.requestedDataJson) : {}
  } catch {}
  const nextStatus: Quiz["status"] = input.status || (String(parsedCfg?.status || "draft").toLowerCase() as Quiz["status"])

  let normalizedQuestions: QuizQuestion[] = []
  let questionMeta: Record<string, { questionType: string }> = parsedCfg?.questionMeta || {}
  let totalMarks = Math.round(dbQuiz.totalPoints || 0)

  if (input.questions && input.questions.length > 0) {
    questionMeta = {}
    normalizedQuestions = input.questions.map((q, idx) => {
      let normalizedCorrect = q.correctAnswer
      if (q.questionType === "mcq") {
        const opts = q.options || []
        const letterMatch = q.correctAnswer.match(/^(?:Option\s+)?([A-D])$/i)
        if (letterMatch) {
          normalizedCorrect = letterMatch[1].toUpperCase()
        } else {
          const optIdx = opts.findIndex((o) => o.trim() === q.correctAnswer.trim())
          if (optIdx >= 0 && optIdx < 4) normalizedCorrect = ["A", "B", "C", "D"][optIdx]
        }
      }
      const qId = `${quizId}-q-${idx + 1}-${Date.now()}`
      questionMeta[qId] = { questionType: q.questionType }
      return {
        ...q,
        correctAnswer: normalizedCorrect,
        id: qId,
        quizId,
      }
    })
    totalMarks = normalizedQuestions.reduce((sum, q) => sum + q.marks, 0)
  }

  await prisma.$transaction(async (tx: any) => {
    await tx.quizzes.update({
      where: { id: quizId },
      data: {
        title: input.title.trim(),
        durationMinutes: input.durationMinutes,
        totalPoints: totalMarks,
      },
    })

    if (normalizedQuestions.length > 0) {
      await tx.quiz_questions.deleteMany({ where: { quizId } })
      await tx.quiz_questions.createMany({
        data: normalizedQuestions.map((q) => {
          const opts = q.options || []
          return {
            id: q.id,
            quizId,
            questionText: q.prompt,
            optionA: opts[0] || "",
            optionB: opts[1] || "",
            optionC: opts[2] || "",
            optionD: opts[3] || "",
            correctOption: q.correctAnswer,
            points: q.marks,
          }
        }),
      })
    }

    await tx.approval_requests.upsert({
      where: { id: `quiz-cfg-${quizId}` },
      update: {
        title: input.title.trim(),
        status: nextStatus.toUpperCase(),
        requestedDataJson: JSON.stringify({
          ...parsedCfg,
          quizId,
          description: input.description,
          scheduledAt: input.scheduledAt,
          closesAt: input.closesAt,
          status: nextStatus,
          questionMeta,
        }),
      },
      create: {
        id: `quiz-cfg-${quizId}`,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "QUIZ_CONFIG",
        title: input.title.trim(),
        status: nextStatus.toUpperCase(),
        requestedDataJson: JSON.stringify({
          ...parsedCfg,
          quizId,
          description: input.description,
          scheduledAt: input.scheduledAt,
          closesAt: input.closesAt,
          status: nextStatus,
          questionMeta,
        }),
      },
    })

    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: activeTenantId,
        userId: user.id,
        actorUserId: user.id,
        action: "EDIT_QUIZ",
        entityType: "QUIZ",
        entityId: quizId,
        newValuesJson: JSON.stringify({
          quizId,
          title: input.title.trim(),
          className: parsedCfg?.className,
          section: parsedCfg?.section,
          subjectName: dbQuiz.subject?.name,
          totalMarks,
          status: nextStatus,
          summary: "Quiz details updated",
        }),
      },
    })
  })

  clearCacheForInst(quizzesCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)

  const refreshed = await getQuizzes()
  const updated = refreshed.find((q) => q.id === quizId)
  if (!updated) throw new Error("Quiz updated but could not be reloaded.")
  return clone(updated)
}

export async function updateQuizStatus(
  quizId: string,
  status: Quiz["status"]
): Promise<Quiz> {
  const resolved = await resolveActiveTeacher()
  const { user, institutionId } = resolved
  const activeTenantId = institutionId

  const [dbQuiz, existingCfg] = await Promise.all([
    prisma.quizzes.findFirst({
      where: { id: quizId, institutionId: activeTenantId },
      include: {
        subject: { include: { course: true } },
        questions: { orderBy: { id: "asc" } },
        attempts: true,
      },
    }),
    prisma.approval_requests.findFirst({
      where: { id: `quiz-cfg-${quizId}`, institutionId: activeTenantId, requestType: "QUIZ_CONFIG" },
    }),
  ])

  if (!dbQuiz) {
    throw new Error(`Quiz "${quizId}" not found in this institution.`)
  }
  const isAllowed =
    existingCfg?.userId === user.id ||
    (await checkTeacherSubjectAllocation(resolved, dbQuiz.subjectId))
  if (!isAllowed) {
    throw new TeacherAuthError("Forbidden: You are not assigned to manage this quiz.", "FORBIDDEN", 403)
  }

  let parsedCfg: any = {}
  if (existingCfg?.requestedDataJson) {
    try {
      parsedCfg = JSON.parse(existingCfg.requestedDataJson)
    } catch {}
  }

  const sub = dbQuiz.subject ?? dbQuiz.subjects
  const course = sub?.course ?? sub?.courses

  await prisma.$transaction(async (tx: any) => {
    await Promise.all([
      tx.approval_requests.upsert({
        where: { id: `quiz-cfg-${quizId}` },
        update: {
          status: status.toUpperCase(),
          requestedDataJson: JSON.stringify({ ...parsedCfg, quizId, status }),
        },
        create: {
          id: `quiz-cfg-${quizId}`,
          institutionId: activeTenantId,
          userId: user.id,
          requestType: "QUIZ_CONFIG",
          title: dbQuiz.title,
          status: status.toUpperCase(),
          requestedDataJson: JSON.stringify({ ...parsedCfg, quizId, status }),
        },
      }),
      tx.audit_logs.create({
        data: {
          id: crypto.randomUUID(),
          institutionId: activeTenantId,
          userId: user.id,
          actorUserId: user.id,
          action: `UPDATE_QUIZ_STATUS_${status.toUpperCase()}`,
          entityType: "QUIZ",
          entityId: quizId,
          newValuesJson: JSON.stringify({
            quizId,
            title: dbQuiz.title,
            className: parsedCfg?.className || course?.name,
            section: parsedCfg?.section || "A",
            subjectName: sub?.name,
            status,
            summary: status === "published" ? "Quiz published to students" : status === "closed" ? "Quiz closed" : "Quiz moved to draft",
          }),
          createdAt: new Date(),
        },
      }),
    ])
  })

  const questionMeta = parsedCfg?.questionMeta || {}
  const rawQuestions = dbQuiz.questions ?? dbQuiz.quiz_questions ?? []
  const questions: QuizQuestion[] = rawQuestions.map((ques: any, idx: number) => {
    const qType = questionMeta[ques.id]?.questionType ||
      (!ques.optionA && !ques.optionB && !ques.optionC && !ques.optionD ? "short_answer" : "mcq")
    return {
      id: ques.id,
      quizId: ques.quizId,
      questionNumber: idx + 1,
      prompt: ques.questionText,
      questionType: qType,
      options: qType === "short_answer" ? undefined : [ques.optionA, ques.optionB, ques.optionC, ques.optionD].filter(Boolean),
      correctAnswer: ques.correctOption,
      marks: ques.points,
    }
  })

  const totalMarks = Math.round(
    dbQuiz.totalPoints || questions.reduce((sum: number, item: any) => sum + item.marks, 0)
  )
  const rawAttempts = dbQuiz.attempts ?? dbQuiz.quiz_attempts ?? []
  const sectionStudentsCount = parsedCfg?.section
    ? await prisma.students.count({
        where: {
          institutionId: activeTenantId,
          currentSection: String(parsedCfg.section),
          status: "ACTIVE",
        },
      }).catch(() => rawAttempts.length)
    : rawAttempts.length

  if (status === "published") {
    runInBackground("updateQuizStatus:notify", async () => {
      const targetStudentIds = await resolveTargetStudentIdsForLms(activeTenantId, {
        sectionId: parsedCfg?.sectionId || undefined,
        section: parsedCfg?.section || undefined,
        subjectId: dbQuiz.subjectId,
      })
      if (targetStudentIds.length > 0) {
        await notifyStudentAndParents({
          institutionId: activeTenantId,
          studentIds: targetStudentIds,
          title: `New Quiz: ${dbQuiz.title}`,
          message: `Quiz "${dbQuiz.title}" for ${sub?.name ?? "your subject"} (${dbQuiz.durationMinutes} mins, ${totalMarks} marks) is now live in LMS.`,
          category: "ACADEMIC",
        })
      }
    })
  }

  clearCacheForInst(quizzesCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)

  return {
    id: dbQuiz.id,
    institutionId: dbQuiz.institutionId,
    academicYearId: "active-academic-year",
    teacherId: user.id,
    classId: sub?.courseId ?? "cls-10",
    className: parsedCfg?.className || course?.name || "Class 10",
    sectionId: parsedCfg?.sectionId || "",
    section: parsedCfg?.section || "A",
    subjectId: dbQuiz.subjectId,
    subjectName: sub?.name ?? "Mathematics",
    title: dbQuiz.title,
    description: parsedCfg?.description || undefined,
    durationMinutes: dbQuiz.durationMinutes,
    totalMarks,
    scheduledAt: parsedCfg?.scheduledAt || dbQuiz.createdAt.toISOString().slice(0, 16),
    closesAt: parsedCfg?.closesAt || new Date(dbQuiz.createdAt.getTime() + 7 * 86400000).toISOString().slice(0, 16),
    status,
    questions,
    attemptCount: rawAttempts.length,
    totalStudents: Math.max(sectionStudentsCount, rawAttempts.length),
  }
}

export async function evaluateQuizSubmission(
  submissionId: string,
  score: number,
  feedback?: string
): Promise<QuizSubmission> {
  const resolved = await resolveActiveTeacher()
  const { user, institutionId } = resolved
  const activeTenantId = institutionId

  const dbAttempt = await prisma.quiz_attempts.findFirst({
    where: {
      id: submissionId,
      institutionId: activeTenantId,
    },
    include: {
      student: true,
      quiz: { include: { subject: { select: { name: true } } } },
    },
  })

  if (dbAttempt) {
    const qz = dbAttempt.quiz ?? dbAttempt.quizzes
    const maxPoints = Math.round(qz?.totalPoints ?? 20)
    if (!Number.isFinite(score) || score < 0 || score > maxPoints) {
      throw new TeacherAuthError(
        `Validation error: Score (${score}) must be between 0 and ${maxPoints}.`,
        "BAD_REQUEST",
        400
      )
    }
    const isAllowed = await checkTeacherSubjectAllocation(resolved, qz.subjectId)
    if (!isAllowed) {
      throw new TeacherAuthError("Forbidden: You are not assigned to grade this quiz.", "FORBIDDEN", 403)
    }

    let currentAnswers: Record<string, string> = {}
    try {
      const parsed = JSON.parse(dbAttempt.answersJson)
      if (parsed && typeof parsed === "object") {
        currentAnswers = parsed.answers || parsed
      }
    } catch {}

    const updatedAnswersJson = JSON.stringify({
      answers: currentAnswers,
      feedback: feedback ?? undefined,
      evaluated: true,
    })

    const updatedAttempt = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.quiz_attempts.update({
        where: { id: submissionId },
        data: {
          score,
          answersJson: updatedAnswersJson,
        },
        include: {
          student: true,
          quiz: true,
        },
      })
      await tx.audit_logs.create({
        data: {
          id: crypto.randomUUID(),
          institutionId: activeTenantId,
          userId: user.id,
          actorUserId: user.id,
          action: "EVALUATE_QUIZ_SUBMISSION",
          entityType: "QUIZ",
          entityId: dbAttempt.quizId,
          newValuesJson: JSON.stringify({
            quizId: dbAttempt.quizId,
            submissionId,
            title: qz?.title || "Quiz",
            subjectName: qz?.subject?.name,
            score,
            maxMarks: maxPoints,
            summary: `Evaluated submission ${score}/${maxPoints}`,
          }),
        },
      })
      return updated
    })

    const st = updatedAttempt.student ?? updatedAttempt.students
    const updatedQz = updatedAttempt.quiz ?? updatedAttempt.quizzes
    const updated: QuizSubmission = {
      id: updatedAttempt.id,
      quizId: updatedAttempt.quizId,
      studentId: updatedAttempt.studentId,
      rollNo: st?.rollNumber ?? "01",
      studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
      startedAt: updatedAttempt.submittedAt ? new Date(updatedAttempt.submittedAt).toISOString() : new Date().toISOString(),
      submittedAt: updatedAttempt.submittedAt ? new Date(updatedAttempt.submittedAt).toISOString() : new Date().toISOString(),
      score: updatedAttempt.score ?? 0,
      totalMarks: Math.round(updatedQz?.totalPoints ?? maxPoints),
      status: "graded",
      answers: currentAnswers,
      feedback,
    }

    runInBackground("evaluateQuizSubmission:notify", () =>
      notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: [updatedAttempt.studentId],
        includeParents: false,
        title: `Quiz Graded: ${qz?.title || "Practice Quiz"}`,
        message: `Your quiz score has been updated to ${updated.score} / ${updated.totalMarks}.${feedback ? ` Feedback: ${feedback}` : ""}`,
        category: "ACADEMIC",
      })
    )

    clearCacheForInst(quizzesCache, activeTenantId)
    return clone(updated)
  }

  throw new Error(`Quiz submission "${submissionId}" not found in this institution.`)
}

export async function updateQuizSubmissionScore(
  submissionId: string,
  score: number,
  feedback?: string
) {
  return evaluateQuizSubmission(submissionId, score, feedback)
}

/**
 * Auto-evaluates student answers against quiz questions.
 * Compares answers, awards question points, and computes aggregate score.
 */
export async function evaluateQuizAttempt(
  answers: Record<string, string>,
  questions: QuizQuestion[]
): Promise<{
  score: number
  totalMarks: number
  percentage: number
  passed: boolean
  questionResults: Array<{
    questionId: string
    prompt: string
    submittedAnswer: string
    correctAnswer: string
    isCorrect: boolean
    marksAwarded: number
    maxMarks: number
  }>
}> {
  let score = 0
  const questionResults = questions.map((q) => {
    const studentAns = (
      answers[q.id] ||
      answers[String(q.questionNumber)] ||
      ""
    ).trim()
    const correctAns = (q.correctAnswer || "").trim()

    const isCorrect =
      studentAns.length > 0 &&
      (studentAns.toLowerCase() === correctAns.toLowerCase() ||
        studentAns === correctAns)

    const marksAwarded = isCorrect ? q.marks : 0
    score += marksAwarded

    return {
      questionId: q.id,
      prompt: q.prompt,
      submittedAnswer: studentAns,
      correctAnswer: correctAns,
      isCorrect,
      marksAwarded,
      maxMarks: q.marks,
    }
  })

  const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0)
  const percentage =
    totalMarks > 0 ? Math.round((score / totalMarks) * 100) : 0
  const passed = percentage >= 40

  return {
    score,
    totalMarks,
    percentage,
    passed,
    questionResults,
  }
}

export async function uploadCourseMaterialFile(
  input: {
    file: Buffer | Uint8Array | Blob | File
    filename: string
    contentType?: string
    institutionId?: string
    folder?: string
  } | FormData
) {
  // TSEC-13: Always resolve session and server-derive institutionId
  const resolved = await resolveActiveTeacher()
  const institutionId = resolved.institutionId

  const ALLOWED_EXTENSIONS = new Set([
    "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx",
    "mp4", "png", "jpg", "jpeg", "txt", "zip"
  ])
  const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024 // 25MB

  const { uploadCourseMaterialFile: upload } = await import("@/lib/supabase/storage")

  if (typeof FormData !== "undefined" && input instanceof FormData) {
    const file = input.get("file") as File
    if (!file) {
      throw new TeacherAuthError("No file provided in upload request.", "BAD_REQUEST", 400)
    }
    const filename = (input.get("filename") as string) || file.name || "upload"
    const ext = filename.split(".").pop()?.toLowerCase() || ""
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new TeacherAuthError(
        `File extension '.${ext}' is not permitted. Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(", ")}`,
        "BAD_REQUEST",
        400
      )
    }
    if (typeof file.size === "number" && file.size > MAX_FILE_SIZE_BYTES) {
      throw new TeacherAuthError("File size exceeds the 25MB limit.", "BAD_REQUEST", 400)
    }
    const folder = (input.get("folder") as string) || "materials"
    return upload({ file, filename, folder, institutionId })
  }

  // Object input
  const plainInput = input as {
    file: Buffer | Uint8Array | Blob | File
    filename: string
    contentType?: string
    folder?: string
  }
  const filename = plainInput.filename || "upload"
  const ext = filename.split(".").pop()?.toLowerCase() || ""
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new TeacherAuthError(
      `File extension '.${ext}' is not permitted. Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(", ")}`,
      "BAD_REQUEST",
      400
    )
  }
  const size = (plainInput.file as any)?.size ?? (plainInput.file as any)?.length ?? (plainInput.file as any)?.byteLength
  if (typeof size === "number" && size > MAX_FILE_SIZE_BYTES) {
    throw new TeacherAuthError("File size exceeds the 25MB limit.", "BAD_REQUEST", 400)
  }

  return upload({
    file: plainInput.file,
    filename,
    contentType: plainInput.contentType,
    institutionId,
    folder: plainInput.folder || "materials",
  })
}

// ---------------------------------------------------------------------------
// Helpers for Phase 4 & 5
// ---------------------------------------------------------------------------
function mapNotificationCategory(cat?: string | null): NotificationItem["category"] {
  const lower = (cat || "announcement").toLowerCase()
  if (lower.includes("attend")) return "attendance"
  if (lower.includes("assess")) return "assessment"
  if (lower.includes("leave")) return "leave"
  if (lower.includes("exam")) return "exam"
  if (lower.includes("sys")) return "system"
  return "announcement"
}

// ---------------------------------------------------------------------------
// Exams, Invigilation Duties & Result Entries
// ---------------------------------------------------------------------------
export async function getExamDuties(): Promise<ExamDuty[]> {
  const { teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  let dbSlots: any[] = []
  try {
    dbSlots = await prisma.exam_slots.findMany({
      where: {
        examSchedule: {
          institutionId: activeTenantId,
        },
      },
      include: {
        examSchedule: true,
      },
      orderBy: {
        examDate: "asc",
      },
      take: 50,
    })
  } catch (err) {
    console.warn("[getExamDuties] DB query error:", err)
  }

  const [activeAYId, classNamesMap] = await Promise.all([
    resolveCurrentAcademicYearId(activeTenantId),
    resolveDbClassNamesMap(activeTenantId),
  ])

  const liveDuties: ExamDuty[] = dbSlots.map((slot: any) => {
    const isMorning =
      slot.startTime.includes("09:") ||
      slot.startTime.includes("10:") ||
      slot.startTime.toUpperCase().includes("AM")
    const sched = slot.examSchedule ?? slot.exam_schedules

    return {
      id: `duty-${slot.id}`,
      institutionId: activeTenantId,
      academicYearId: sched?.academicYearId ?? activeAYId,
      teacherId: teacher.id,
      examName: sched?.title ?? "Semester Examination",
      examDate: slot.examDate ? new Date(slot.examDate).toISOString().slice(0, 10) : "2026-11-20",
      session: isMorning ? "Morning" : "Afternoon",
      startTime: slot.startTime,
      endTime: slot.endTime,
      roomNo: slot.roomNumber,
      dutyRole: "Chief Invigilator",
      className: lookupDbClassName(classNamesMap, sched?.semester, "A", "Section"),
      subjectName: slot.subjectName,
      status: "assigned",
    }
  })

  return clone(liveDuties)
}

export async function getExamSchedule(): Promise<ExamScheduleItem[]> {
  const { institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  let dbSlots: any[] = []
  try {
    dbSlots = await prisma.exam_slots.findMany({
      where: {
        examSchedule: {
          institutionId: activeTenantId,
        },
      },
      include: {
        examSchedule: true,
      },
      orderBy: {
        examDate: "asc",
      },
      take: 50,
    })
  } catch (err) {
    console.warn("[getExamSchedule] DB query error:", err)
  }

  const classNamesMap = await resolveDbClassNamesMap(activeTenantId)
  const liveSchedule: ExamScheduleItem[] = dbSlots.map((slot: any) => {
    const sched = slot.examSchedule ?? slot.exam_schedules
    return {
      id: slot.id,
      examName: sched?.title ?? "Semester Examination",
      examDate: slot.examDate ? new Date(slot.examDate).toISOString().slice(0, 10) : "2026-11-20",
      startTime: slot.startTime,
      endTime: slot.endTime,
      className: lookupDbClassName(classNamesMap, sched?.semester, "A", "Section"),
      section: "A & B",
      subjectCode: slot.subjectCode,
      subjectName: slot.subjectName,
      maxMarks: 80,
      passingMarks: 27,
      roomNo: slot.roomNumber,
    }
  })

  return clone(liveSchedule)
}

export async function saveExamHallLog(
  dutyId: string,
  log: NonNullable<ExamDuty["hallAttendance"]>
): Promise<ExamDuty> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const liveDuties = await getExamDuties()
  const existing = liveDuties.find((d) => d.id === dutyId)
  if (!existing) {
    throw new TeacherAuthError(`Exam duty "${dutyId}" not found for this faculty in this institution.`, "NOT_FOUND", 404)
  }

  await prisma.approval_requests.upsert({
    where: { id: deterministicApprovalUuid("apr-hall", dutyId) },
    update: {
      status: "APPROVED",
      requestedDataJson: JSON.stringify({ dutyId, log }),
      reviewedAt: new Date(),
    },
    create: {
      id: deterministicApprovalUuid("apr-hall", dutyId),
      institutionId: activeTenantId,
      userId: user.id,
      requestType: "EXAM_HALL_LOG",
      title: `Exam Hall Attendance Log — Duty ${dutyId}`,
      status: "APPROVED",
      requestedDataJson: JSON.stringify({ dutyId, log }),
      reviewedAt: new Date(),
    },
  })

  const updated: ExamDuty = {
    ...existing,
    status: "completed",
    hallAttendance: log,
  }
  return clone(updated)
}

export async function getCampusDuties(): Promise<CampusDuty[]> {
  const { institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  const reqs = await prisma.approval_requests.findMany({
    where: {
      institutionId: activeTenantId,
      requestType: "CAMPUS_DUTY",
    },
    orderBy: { createdAt: "desc" },
  })

  return reqs.map((r: any) => {
    const mapCategory = (raw?: string): CampusDuty["category"] => {
      const val = String(raw || "").toLowerCase()
      if (val.includes("assembly")) return "Assembly"
      if (val.includes("club") || val.includes("event") || val.includes("fest") || val.includes("jury")) return "Club"
      if (val.includes("transport")) return "Transport"
      if (val.includes("lab")) return "Lab Supervision"
      return "Discipline"
    }
    const rawStatus = String(r.status || "").toUpperCase()
    const normalizedStatus: CampusDuty["status"] =
      rawStatus === "COMPLETED" || rawStatus === "APPROVED" ? "completed" : "active"

    try {
      const data = JSON.parse(r.requestedDataJson)
      const scheduleDate = data.date || r.createdAt.toISOString().slice(0, 10)
      const startTime = data.startTime || "08:00 AM"
      const endTime = data.endTime || "09:00 AM"
      return {
        id: r.id,
        title: r.title || data.title || data.dutyName || "Campus Duty",
        category: mapCategory(data.category || data.dutyType),
        schedule: data.schedule || `${scheduleDate} · ${startTime} – ${endTime}`,
        location: data.location || "Main Campus",
        assignedBy: data.assignedBy || "Principal Office",
        status: normalizedStatus,
      }
    } catch {
      return {
        id: r.id,
        title: r.title || "Campus Duty",
        category: "Discipline",
        schedule: `${r.createdAt.toISOString().slice(0, 10)} · 08:00 AM – 09:00 AM`,
        location: "Main Gate",
        assignedBy: "Principal Office",
        status: normalizedStatus,
      }
    }
  })
}

function parseResultEntryId(resultEntryId: string): { examScheduleId?: string; subjectId?: string } {
  if (!resultEntryId.startsWith("re-")) return {}
  const body = resultEntryId.slice(3)
  const doubleColonParts = body.split("::")
  if (doubleColonParts.length === 2) {
    return { examScheduleId: doubleColonParts[0], subjectId: doubleColonParts[1] }
  }
  const uuidMatch = body.match(
    /^((?:es-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
  )
  if (uuidMatch) {
    return { examScheduleId: uuidMatch[1], subjectId: uuidMatch[2] }
  }
  return {}
}

export async function getResultEntries(): Promise<ResultEntry[]> {
  const resolved = await resolveActiveTeacher()
  const { teacher, institutionId } = resolved
  const activeTenantId = institutionId

  const isHodOrAdmin = Boolean(
    resolved.isAdmin || resolved.activeRole === "hod" || resolved.availableRoles?.includes("hod")
  )
  const resCacheKey = `${activeTenantId}|${teacher.id}|${resolved.activeRole}|${isHodOrAdmin}`

  const cachedRes = resultsCache.get(resCacheKey)
  if (cachedRes && Date.now() - cachedRes.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedRes.data)
  }
  const existingResFlight = inFlightResults.get(resCacheKey)
  if (existingResFlight) {
    return clone(await existingResFlight)
  }

  const computeRes = (async (): Promise<ResultEntry[]> => {
  try {
  let dbResults: any[] = []
  let dbSchedules: any[] = []
  let dbModRequests: any[] = []
  let teacherSlots: any[] = []
  let hodSubjects: any[] = []
  let activeAYId = "active-academic-year"
  try {
    const [resRows, schedRows, aprRows, slotsRes, ayId, instSubjs] = await Promise.all([
      prisma.exam_results.findMany({
        where: { institutionId: activeTenantId },
        select: {
          examScheduleId: true,
          subjectId: true,
          studentId: true,
          externalMarks: true,
          internalMarks: true,
          totalMarks: true,
          maxMarks: true,
          grade: true,
          isPassed: true,
          publishedAt: true,
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              rollNumber: true,
              currentSection: true,
            },
          },
          subject: {
            select: {
              name: true,
              courseId: true,
              course: { select: { name: true } },
            },
          },
          examSchedule: {
            select: {
              id: true,
              title: true,
              academicYearId: true,
              isPublished: true,
              endDate: true,
            },
          },
        },
        take: 2000,
      }),
      prisma.exam_schedules.findMany({
        where: { institutionId: activeTenantId },
        orderBy: { startDate: "desc" },
        take: 20,
      }),
      prisma.approval_requests.findMany({
        where: {
          institutionId: activeTenantId,
          requestType: { in: ["RESULT_MODERATION", "RESULT_PUBLICATION", "SECTION_RESULT"] },
        },
        include: {
          reviewedByUser: { select: { fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 400,
      }).catch(() => []),
      getScopedTeacherSlots(teacher.id, activeTenantId).catch(() => []),
      resolveCurrentAcademicYearId(activeTenantId),
      isHodOrAdmin || resolved.activeRole === "class_teacher"
        ? prisma.subjects.findMany({
            where: { institutionId: activeTenantId },
            include: { course: true },
            take: 100,
          }).catch(() => [])
        : Promise.resolve([]),
    ])
    dbResults = resRows
    dbSchedules = schedRows
    dbModRequests = aprRows as any[]
    teacherSlots = slotsRes
    activeAYId = ayId
    hodSubjects = instSubjs
  } catch (err) {
    console.warn("[getResultEntries] DB query error:", err)
  }

  const modMap = new Map<string, any>()
  const pubMap = new Map<string, any>()
  const secResultMap = new Map<string, SectionResultStatus>()
  for (const apr of dbModRequests) {
    try {
      const parsed = JSON.parse(apr.requestedDataJson || "{}")
      if (apr.requestType === "SECTION_RESULT") {
        if (parsed?.examScheduleId && parsed?.section) {
          const secKey = makeSectionResultKey(
            parsed.examScheduleId,
            Number(parsed.semester ?? 1),
            String(parsed.section)
          )
          if (!secResultMap.has(secKey)) {
            secResultMap.set(secKey, normalizeSectionStatus(apr.status))
          }
        }
        continue
      }
      const key = parsed.resultEntryId || apr.id.replace(/^apr-(res|pub)-/, "")
      const ts = String(parsed.updatedAt || apr.reviewedAt || apr.createdAt || "")
      if (apr.requestType === "RESULT_MODERATION") {
        const prev = modMap.get(key)
        if (!prev || ts >= String(prev._ts || "")) {
          modMap.set(key, {
            ...parsed,
            dbStatus: apr.status,
            dbUserId: apr.userId,
            dbAdminRemarks: apr.adminRemarks ?? undefined,
            dbReviewedByName: apr.reviewedByUser?.fullName ?? undefined,
            _ts: ts,
          })
        }
      } else if (apr.requestType === "RESULT_PUBLICATION") {
        const prev = pubMap.get(key)
        if (!prev || ts >= String(prev._ts || "")) {
          pubMap.set(key, { ...parsed, dbStatus: apr.status, _ts: ts })
        }
      }
    } catch {}
  }

  const classNamesMap = await resolveDbClassNamesMap(activeTenantId)
  const liveEntries: ResultEntry[] = []
  const seenKeys = new Set<string>()

  if (dbResults.length > 0) {
    const groups = new Map<string, typeof dbResults>()
    for (const res of dbResults) {
      const key = `${res.examScheduleId}_${res.subjectId}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(res)
    }

    for (const [, results] of groups.entries()) {
      const first = results[0]
      const entryId = `re-${first.examScheduleId}-${first.subjectId}`
      seenKeys.add(`${first.examScheduleId}_${first.subjectId}`)
      const modMeta = modMap.get(entryId)
      const pubMeta = pubMap.get(entryId)
      const rowRemarks = modMeta?.rowRemarks || {}

      const rows: ResultMarkRow[] = results
        .map((r: any) => {
          const st = r.student ?? r.students
          const isAbsent = r.grade === "AB"
          return {
            studentId: r.studentId,
            rollNo: st?.rollNumber ?? "01",
            studentName: st ? `${st.firstName} ${st.lastName}`.trim() : "Student",
            theoryMarks: isAbsent ? null : r.externalMarks,
            practicalMarks: isAbsent ? null : r.internalMarks,
            totalMarks: isAbsent ? null : r.totalMarks,
            grade: r.grade,
            isAbsent,
            remarks: rowRemarks[r.studentId] ?? (r.isPassed ? "Passed" : "Needs Improvement"),
          }
        })
        .sort((a: ResultMarkRow, b: ResultMarkRow) =>
          String(a.rollNo).localeCompare(String(b.rollNo), undefined, { numeric: true })
        )

      const fSub = first.subject ?? first.subjects
      const fSched = first.examSchedule ?? first.exam_schedules
      const fCourse = fSub?.course ?? fSub?.courses
      const sectionLetter = String(results[0]?.student?.currentSection || modMeta?.section || "A").toUpperCase()
      const semesterNum = Number(fSched?.semester ?? 1)
      const secStatus = secResultMap.get(
        makeSectionResultKey(first.examScheduleId, semesterNum, sectionLetter)
      )

      const { entryStatus, publicationStatus: pubStatus } = reconcileRegisterStatuses({
        rawModStatus: modMeta?.dbStatus,
        rawPubStatus: pubMeta?.dbStatus,
        hasModRecord: Boolean(modMeta),
        hasPubRecord: Boolean(pubMeta),
        isSchedulePublished: Boolean(fSched?.isPublished),
        hasPersistedMarks: rows.length > 0,
        coveringSectionStatus: secStatus ?? null,
      })

      liveEntries.push({
        id: entryId,
        institutionId: activeTenantId,
        academicYearId: fSched?.academicYearId || activeAYId,
        teacherId: teacher.id,
        examScheduleId: first.examScheduleId,
        examName: fSched?.title ?? "Final Exam",
        semester: semesterNum,
        classId: fSub?.courseId ?? "cls-10",
        className: lookupDbClassName(
          classNamesMap,
          semesterNum,
          sectionLetter,
          fCourse?.name || `Sem ${semesterNum}`
        ),
        sectionId: modMeta?.sectionId || "",
        section: sectionLetter,
        subjectId: first.subjectId,
        subjectCode: fSub?.code || undefined,
        subjectName: fSub?.name ?? "Mathematics",
        maxTheoryMarks: Number(modMeta?.maxTheoryMarks ?? 70),
        maxPracticalMarks: Number(modMeta?.maxPracticalMarks ?? 30),
        maxTotalMarks: Number(first.maxMarks ?? 100),
        entryStatus,
        publicationStatus: pubStatus,
        submissionDeadline: fSched?.endDate ? new Date(fSched.endDate).toISOString().slice(0, 10) : "2026-12-15",
        lastUpdatedAt: first.publishedAt ? new Date(first.publishedAt).toISOString() : new Date().toISOString(),
        submittedByUserId: modMeta?.submittedByUserId || modMeta?.dbUserId,
        submittedByName: modMeta?.submittedByName,
        reviewedByName: modMeta?.reviewedByName || modMeta?.dbReviewedByName,
        reviewerRemarks: modMeta?.reviewerRemarks || modMeta?.dbAdminRemarks,
        rows,
      })
    }
  }

  // Initialize empty sheets for ExamSchedules + teacher's allocated subjects (or section/dept subjects for CT/HoD)
  if (dbSchedules.length > 0) {
    const allocBySubject = new Map<string, { semester: number; section: string; subject: any }>()
    for (const s of teacherSlots) {
      if (s.subjectId && s.subject && !allocBySubject.has(s.subjectId)) {
        allocBySubject.set(s.subjectId, {
          semester: Number(s.semester ?? 1),
          section: String(s.section || "A"),
          subject: s.subject,
        })
      }
    }
    let defaultSec = "A"
    let defaultSem: number | null = null
    if (resolved.activeRole === "class_teacher") {
      const ctCtx = await resolveSectionScopeForTeacher(resolved).catch(() => null)
      if (ctCtx) {
        defaultSec = ctCtx.section
        defaultSem = ctCtx.semester
      }
    }
    if ((isHodOrAdmin || resolved.activeRole === "class_teacher") && hodSubjects.length > 0) {
      if (defaultSec === "A" && resolved.homeroomClass) {
        defaultSec = parseSectionId(resolved.homeroomClass)?.section || "A"
      }
      for (const sub of hodSubjects) {
        if (!allocBySubject.has(sub.id)) {
          allocBySubject.set(sub.id, {
            semester: sub.semester ?? defaultSem ?? 1,
            section: defaultSec,
            subject: sub,
          })
        }
      }
    }

    const schedsToInit = dbSchedules.slice(0, 15)
    const schedSemesters = Array.from(
      new Set([
        ...schedsToInit.map((s: any) => Number(s.semester ?? 1)),
        ...(defaultSem !== null ? [defaultSem] : []),
      ])
    )
    const allInitStudents =
      schedSemesters.length > 0
        ? await prisma.students
            .findMany({
              where: {
                institutionId: activeTenantId,
                currentSemester: { in: schedSemesters },
                status: "ACTIVE",
              },
              select: {
                id: true,
                rollNumber: true,
                firstName: true,
                lastName: true,
                currentSection: true,
                currentSemester: true,
              },
              orderBy: { rollNumber: "asc" },
            })
            .catch(() => [])
        : []

    for (const sched of schedsToInit) {
      const pendingInits = Array.from(allocBySubject.entries()).filter(
        ([subId, info]) =>
          (info.semester === sched.semester ||
            resolved.activeRole === "class_teacher" ||
            isHodOrAdmin) &&
          !seenKeys.has(`${sched.id}_${subId}`)
      )
      if (pendingInits.length === 0) continue

      const semStudents = allInitStudents.filter(
        (st: any) => Number(st.currentSemester ?? 1) === Number(sched.semester ?? 1)
      )
      const fallbackSemStudents =
        semStudents.length > 0
          ? semStudents
          : defaultSem !== null
            ? allInitStudents.filter((st: any) => Number(st.currentSemester ?? 1) === defaultSem)
            : allInitStudents

      for (const [subId, info] of pendingInits) {
        const entryId = `re-${sched.id}-${subId}`
        const secStudents = fallbackSemStudents.filter(
          (st: any) => String(st.currentSection || "A").toUpperCase() === info.section.toUpperCase()
        )
        const targetRoster = secStudents.length > 0 ? secStudents : fallbackSemStudents
        if (targetRoster.length === 0) continue

        const modMeta = modMap.get(entryId)
        const pubMeta = pubMap.get(entryId)
        const secStatus = secResultMap.get(
          makeSectionResultKey(sched.id, Number(sched.semester ?? 1), info.section)
        )
        const { entryStatus, publicationStatus } = reconcileRegisterStatuses({
          rawModStatus: modMeta?.dbStatus,
          rawPubStatus: pubMeta?.dbStatus,
          hasModRecord: Boolean(modMeta),
          hasPubRecord: Boolean(pubMeta),
          isSchedulePublished: Boolean(sched.isPublished),
          hasPersistedMarks: false,
          coveringSectionStatus: secStatus ?? null,
        })

        liveEntries.push({
          id: entryId,
          institutionId: activeTenantId,
          academicYearId: sched.academicYearId || activeAYId,
          teacherId: teacher.id,
          examScheduleId: sched.id,
          examName: sched.title,
          semester: Number(sched.semester ?? 1),
          classId: info.subject?.courseId ?? "cls-10",
          className: lookupDbClassName(
            classNamesMap,
            Number(sched.semester ?? 1),
            info.section,
            info.subject?.course?.name || `Sem ${sched.semester}`
          ),
          sectionId: `sec-${sched.semester === 1 ? "10" : "11"}${info.section.toLowerCase()}`,
          section: info.section,
          subjectId: subId,
          subjectCode: info.subject?.code || undefined,
          subjectName: info.subject?.name || "Subject",
          maxTheoryMarks: 70,
          maxPracticalMarks: 30,
          maxTotalMarks: 100,
          entryStatus,
          publicationStatus,
          submissionDeadline: sched.endDate ? new Date(sched.endDate).toISOString().slice(0, 10) : "2026-12-15",
          lastUpdatedAt: new Date().toISOString(),
          submittedByUserId: modMeta?.submittedByUserId || modMeta?.dbUserId,
          submittedByName: modMeta?.submittedByName,
          reviewedByName: modMeta?.reviewedByName || modMeta?.dbReviewedByName,
          reviewerRemarks: modMeta?.reviewerRemarks || modMeta?.dbAdminRemarks,
          rows: targetRoster.map((st: any) => ({
            studentId: st.id,
            rollNo: st.rollNumber,
            studentName: `${st.firstName} ${st.lastName}`.trim(),
            theoryMarks: null,
            practicalMarks: null,
            totalMarks: null,
            grade: undefined,
            isAbsent: false,
            remarks: "",
          })),
        })
      }
    }
  }

  setBoundedMap(resultsCache, resCacheKey, { data: liveEntries, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return liveEntries
  } finally {
    inFlightResults.delete(resCacheKey)
  }
  })()

  inFlightResults.set(resCacheKey, computeRes)
  return clone(await computeRes)
}

export async function saveResultMarks(
  input: SaveResultMarksInput
): Promise<ResultEntry> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const liveEntries = await getResultEntries()
  const entry = liveEntries.find((r) => r.id === input.resultEntryId)
  if (!entry) {
    throw new TeacherAuthError(`Result entry "${input.resultEntryId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  // Verify teacher allocation to this subject
  const isAllocated = await checkTeacherSubjectAllocation(resolved, entry.subjectId)
  if (!isAllocated) {
    throw new TeacherAuthError("Forbidden: You are not assigned to teach the subject for this result entry.", "FORBIDDEN", 403)
  }

  // Prevent modifying results for published/locked registers
  if (
    entry.publicationStatus === "locked" ||
    entry.entryStatus === "locked" ||
    (entry.publicationStatus === "published" && !resolved.isAdmin && resolved.activeRole !== "hod")
  ) {
    throw new TeacherAuthError("Cannot edit marks for an already published or locked examination result.", "FORBIDDEN", 403)
  }

  // Resolve valid exam schedule in this institution using full UUID parser
  let examScheduleId: string | undefined = undefined
  const parsedEntryIds = parseResultEntryId(input.resultEntryId)
  if (parsedEntryIds.examScheduleId) {
    const found = await prisma.exam_schedules.findFirst({
      where: { id: parsedEntryIds.examScheduleId, institutionId: activeTenantId },
    })
    if (found) examScheduleId = found.id
  }

  if (!examScheduleId) {
    const activeSched = await prisma.exam_schedules.findFirst({
      where: { institutionId: activeTenantId },
      orderBy: { createdAt: "desc" },
    })
    if (activeSched) {
      examScheduleId = activeSched.id
    } else {
      const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)
      const ay = await prisma.academic_years.findFirst({
        where: { institutionId: activeTenantId },
        orderBy: { createdAt: "asc" },
      })
      const newSched = await prisma.exam_schedules.create({
        data: {
          id: `es-${crypto.randomUUID()}`,
          institutionId: activeTenantId,
          academicYearId: ay?.id || activeAYId,
          semester: 1,
          title: "Semester Final Examination",
          examType: "FINAL",
          startDate: new Date(),
          endDate: new Date(),
          isPublished: false,
        },
      })
      examScheduleId = newSched.id
    }
  }

  // Check if the covering section result is already published/locked
  const secResultId = deterministicApprovalUuid(
    "apr-sec-res",
    makeSectionResultKey(examScheduleId || "", entry.semester ?? 1, entry.section || "A")
  )
  const coveringSectionApr = await prisma.approval_requests.findFirst({
    where: { id: secResultId, institutionId: activeTenantId },
    select: { status: true },
  }).catch(() => null)
  if (
    coveringSectionApr &&
    ["PUBLISHED", "LOCKED"].includes(String(coveringSectionApr.status).toUpperCase())
  ) {
    throw new Error(
      "Cannot modify marks: This section's consolidated result has already been published or locked."
    )
  }

  const updates = new Map(input.rows.map((r) => [r.studentId, r]))

  const updatedRows = entry.rows.map((row) => {
    const update = updates.get(row.studentId)
    if (!update) return row
    if (update.isAbsent) {
      return {
        ...row,
        theoryMarks: null,
        practicalMarks: null,
        totalMarks: null,
        grade: "AB",
        isAbsent: true,
        remarks: update.remarks ?? row.remarks,
      }
    }
    const theory = update.theoryMarks
    const practical = update.practicalMarks

    if (theory !== null && theory !== undefined) {
      if (theory < 0 || theory > entry.maxTheoryMarks) {
        throw new Error(
          `Validation error: Theory marks (${theory}) cannot exceed maximum (${entry.maxTheoryMarks}) or be negative.`
        )
      }
    }
    if (practical !== null && practical !== undefined) {
      if (practical < 0 || practical > entry.maxPracticalMarks) {
        throw new Error(
          `Validation error: Practical marks (${practical}) cannot exceed maximum (${entry.maxPracticalMarks}) or be negative.`
        )
      }
    }

    const total =
      theory !== null && practical !== null
        ? theory + practical
        : theory !== null
          ? theory
          : null

    if (total !== null && total > entry.maxTotalMarks) {
      throw new Error(
        `Validation error: Total marks (${total}) cannot exceed maximum total marks (${entry.maxTotalMarks}).`
      )
    }

    const percent =
      total !== null ? Math.round((total / entry.maxTotalMarks) * 100) : null

    return {
      ...row,
      theoryMarks: theory,
      practicalMarks: practical,
      totalMarks: total,
      grade: percent !== null ? resolveGrade(percent) : undefined,
      isAbsent: false,
      remarks: update.remarks ?? row.remarks,
    }
  })

  await prisma.$transaction(async (tx: any) => {
    // Resolve valid subjectId
    let subjectId = entry.subjectId
    const s = await tx.subjects.findFirst({
      where: { id: subjectId, institutionId: activeTenantId },
    })
    if (!s) {
      const fallback = await tx.subjects.findFirst({
        where: { institutionId: activeTenantId },
        orderBy: { createdAt: "asc" },
      })
      if (fallback) subjectId = fallback.id
    }

    const preparedRows = updatedRows.map((r) => {
      const isAbsent = r.isAbsent || r.totalMarks === null
      const total = isAbsent ? 0 : (r.totalMarks ?? 0)
      const grade = r.grade || (isAbsent ? "AB" : "E")
      const gradePoint =
        grade === "A1" || grade === "A+"
          ? 10
          : grade === "A2" || grade === "A"
            ? 9
            : grade === "B1" || grade === "B+"
              ? 8
              : grade === "B2" || grade === "B"
                ? 7
                : grade === "C"
                  ? 6
                  : grade === "P"
                    ? 5
                    : 0

      return {
        recordId: `res-${examScheduleId}-${r.studentId}-${subjectId}`,
        studentId: r.studentId,
        internalMarks: r.practicalMarks ?? 0,
        externalMarks: r.theoryMarks ?? 0,
        total,
        grade,
        gradePoint,
        isPassed: !isAbsent && total >= 33,
        isSupplementary: isAbsent || total < 33,
      }
    })

    const existingRecords = preparedRows.length > 0
      ? await tx.exam_results.findMany({
          where: { id: { in: preparedRows.map((p) => p.recordId) } },
          select: { id: true },
        })
      : []
    const existingSet = new Set(existingRecords.map((x: any) => x.id))

    const toCreate = preparedRows
      .filter((p) => !existingSet.has(p.recordId))
      .map((p) => ({
        id: p.recordId,
        institutionId: activeTenantId,
        examScheduleId,
        studentId: p.studentId,
        subjectId,
        internalMarks: p.internalMarks,
        externalMarks: p.externalMarks,
        totalMarks: p.total,
        maxMarks: entry.maxTotalMarks,
        grade: p.grade,
        gradePoint: p.gradePoint,
        credits: 4,
        isPassed: p.isPassed,
        isSupplementary: p.isSupplementary,
        attemptNumber: 1,
        publishedAt: new Date(),
      }))

    if (toCreate.length > 0) {
      await tx.exam_results.createMany({ data: toCreate })
    }

    const toUpdate = preparedRows.filter((p) => existingSet.has(p.recordId))
    if (toUpdate.length > 0) {
      if (typeof tx.$executeRaw === "function") {
        await tx.$executeRaw`
          UPDATE exam_results AS er
          SET
            "internalMarks" = v.internal_marks,
            "externalMarks" = v.external_marks,
            "totalMarks" = v.total_marks,
            "maxMarks" = v.max_marks,
            "grade" = v.grade,
            "gradePoint" = v.grade_point,
            "isPassed" = v.is_passed,
            "isSupplementary" = v.is_supp
          FROM unnest(
            ${toUpdate.map((p) => p.recordId)}::text[],
            ${toUpdate.map((p) => Number(p.internalMarks))}::double precision[],
            ${toUpdate.map((p) => Number(p.externalMarks))}::double precision[],
            ${toUpdate.map((p) => Number(p.total))}::double precision[],
            ${toUpdate.map(() => Number(entry.maxTotalMarks))}::double precision[],
            ${toUpdate.map((p) => String(p.grade))}::text[],
            ${toUpdate.map((p) => Number(p.gradePoint))}::double precision[],
            ${toUpdate.map((p) => Boolean(p.isPassed))}::boolean[],
            ${toUpdate.map((p) => Boolean(p.isSupplementary))}::boolean[]
          ) AS v(id, internal_marks, external_marks, total_marks, max_marks, grade, grade_point, is_passed, is_supp)
          WHERE er.id = v.id
            AND er."institutionId"::text = ${activeTenantId}
        `
      } else {
        for (let i = 0; i < toUpdate.length; i += 25) {
          const batch = toUpdate.slice(i, i + 25)
          await Promise.all(
            batch.map((p) =>
              tx.exam_results.update({
                where: { id: p.recordId },
                data: {
                  internalMarks: p.internalMarks,
                  externalMarks: p.externalMarks,
                  totalMarks: p.total,
                  maxMarks: entry.maxTotalMarks,
                  grade: p.grade,
                  gradePoint: p.gradePoint,
                  isPassed: p.isPassed,
                  isSupplementary: p.isSupplementary,
                },
              })
            )
          )
        }
      }
    }

    const rowRemarks: Record<string, string> = {}
    for (const r of updatedRows) {
      if (r.remarks && r.remarks.trim()) {
        rowRemarks[r.studentId] = r.remarks.trim()
      }
    }

    const modPayload = JSON.stringify({
      resultEntryId: input.resultEntryId,
      examScheduleId,
      subjectId,
      sectionId: entry.sectionId,
      section: entry.section,
      maxTheoryMarks: entry.maxTheoryMarks,
      maxPracticalMarks: entry.maxPracticalMarks,
      rowCount: input.rows.length,
      rowRemarks,
      submittedByUserId: user.id,
      submittedByName: user.fullName || "Faculty",
      reviewerRemarks: input.entryStatus === "submitted" ? undefined : entry.reviewerRemarks,
      updatedAt: new Date().toISOString(),
    })

    await tx.approval_requests.upsert({
      where: { id: deterministicApprovalUuid("apr-res", input.resultEntryId) },
      update: {
        status: input.entryStatus ? input.entryStatus.toUpperCase() : "DRAFT",
        userId: user.id,
        adminRemarks: input.entryStatus === "submitted" ? null : undefined,
        requestedDataJson: modPayload,
      },
      create: {
        id: deterministicApprovalUuid("apr-res", input.resultEntryId),
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "RESULT_MODERATION",
        title: `Exam Marks Entry — ${entry.subjectName} (${entry.className})`,
        status: input.entryStatus ? input.entryStatus.toUpperCase() : "DRAFT",
        requestedDataJson: modPayload,
      },
    })
  }, { timeout: 20000 })

  await recordAudit({
    institutionId: activeTenantId,
    actorUserId: user.id,
    action: input.entryStatus === "submitted" ? "SUBMIT_RESULT_MODERATION" : "SAVE_RESULT_MARKS",
    entityType: "MARKS",
    entityId: input.resultEntryId,
    oldValues: { entryStatus: entry.entryStatus },
    newValues: {
      entryStatus: input.entryStatus ?? entry.entryStatus,
      subjectName: entry.subjectName,
      section: entry.section,
      rowCount: input.rows.length,
    },
  })

  if (input.entryStatus === "submitted") {
    const hodUserIds = await resolveHodRecipientUserIds(
      activeTenantId,
      resolved.department
    ).catch(() => [])
    if (hodUserIds.length > 0) {
      await sendNotification({
        institutionId: activeTenantId,
        title: `Exam Marks Submitted: ${entry.subjectName}`,
        message: `${user.fullName || "Faculty"} submitted ${entry.examName} marks for ${entry.subjectName} (${entry.className}-${entry.section}) for Subject Results Approval.`,
        category: "EXAMINATION",
        audienceRole: "HOD",
        recipientUserIds: hodUserIds,
      }).catch((err) => console.warn("[saveResultMarks:notify]", err))
    }
  }

  clearCacheForInst(resultsCache, activeTenantId)

  const updatedEntry: ResultEntry = {
    ...entry,
    entryStatus: input.entryStatus ?? entry.entryStatus,
    submittedByUserId: user.id,
    submittedByName: user.fullName || "Faculty",
    reviewerRemarks: input.entryStatus === "submitted" ? undefined : entry.reviewerRemarks,
    lastUpdatedAt: new Date().toISOString(),
    rows: updatedRows,
  }

  return clone(updatedEntry)
}

export async function publishResultEntry(
  resultEntryId: string,
  publicationStatus: ResultEntry["publicationStatus"],
  entryStatus?: ApprovalStatus
): Promise<ResultEntry> {
  const resolved = await resolveActiveTeacher()
  if (!resolved.isAdmin && resolved.activeRole !== "hod") {
    throw new TeacherAuthError(
      "Forbidden: 'publishResultEntry' requires active HoD role.",
      "FORBIDDEN",
      403
    )
  }
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const liveEntries = await getResultEntries()
  const current = liveEntries.find((r) => r.id === resultEntryId)
  if (!current) {
    throw new TeacherAuthError(`Result entry "${resultEntryId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  const hasAnyEnteredMarks = current.rows?.some(
    (r) => r.isAbsent || r.theoryMarks !== null || r.totalMarks !== null
  )
  if ((publicationStatus === "published" || publicationStatus === "locked") && !hasAnyEnteredMarks) {
    throw new TeacherAuthError(
      "Cannot publish a result register with zero marks entered.",
      "BAD_REQUEST",
      400
    )
  }

  // Resolve specific exam schedule ID cleanly without splitting UUID hyphens
  const { examScheduleId, subjectId } = parseResultEntryId(resultEntryId)
  const resolvedModStatus: ApprovalStatus =
    publicationStatus === "locked"
      ? "locked"
      : entryStatus && entryStatus !== "draft" && entryStatus !== "returned"
        ? entryStatus
        : "approved"
  const modAprStatus = resolvedModStatus === "locked" ? "LOCKED" : "APPROVED"
  const pubAprStatus = publicationStatus === "locked" ? "LOCKED" : "APPROVED"
  const now = new Date()
  const nowIso = now.toISOString()

  await prisma.$transaction(async (tx: any) => {
    if (publicationStatus === "published" || publicationStatus === "locked") {
      if (examScheduleId) {
        await tx.exam_schedules.updateMany({
          where: { id: examScheduleId, institutionId: activeTenantId },
          data: { isPublished: true },
        })
      } else {
        await tx.exam_schedules.updateMany({
          where: { institutionId: activeTenantId, title: current.examName },
          data: { isPublished: true },
        })
      }
    }

    const rowRemarks: Record<string, string> = {}
    for (const r of current.rows || []) {
      if (r.remarks && r.remarks.trim()) rowRemarks[r.studentId] = r.remarks.trim()
    }

    const modPayload = JSON.stringify({
      resultEntryId,
      examScheduleId: examScheduleId || current.examScheduleId,
      subjectId: subjectId || current.subjectId,
      sectionId: current.sectionId,
      section: current.section,
      maxTheoryMarks: current.maxTheoryMarks,
      maxPracticalMarks: current.maxPracticalMarks,
      rowCount: current.rows?.length ?? 0,
      rowRemarks,
      updatedAt: nowIso,
    })

    // Sync BOTH RESULT_MODERATION and RESULT_PUBLICATION atomically so Draft + Published mismatch never occurs
    await tx.approval_requests.upsert({
      where: { id: deterministicApprovalUuid("apr-res", resultEntryId) },
      update: {
        status: modAprStatus,
        reviewedByUserId: user.id,
        reviewedAt: now,
        requestedDataJson: modPayload,
      },
      create: {
        id: deterministicApprovalUuid("apr-res", resultEntryId),
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "RESULT_MODERATION",
        title: `Exam Marks Entry — ${current.subjectName} (${current.className})`,
        status: modAprStatus,
        reviewedByUserId: user.id,
        reviewedAt: now,
        requestedDataJson: modPayload,
      },
    })

    await tx.approval_requests.upsert({
      where: { id: deterministicApprovalUuid("apr-pub", resultEntryId) },
      update: {
        status: pubAprStatus,
        reviewedByUserId: user.id,
        reviewedAt: now,
        requestedDataJson: JSON.stringify({ resultEntryId, publicationStatus, updatedAt: nowIso }),
      },
      create: {
        id: deterministicApprovalUuid("apr-pub", resultEntryId),
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "RESULT_PUBLICATION",
        title: `Result Publication — ${current.subjectName}`,
        status: pubAprStatus,
        reviewedByUserId: user.id,
        reviewedAt: now,
        requestedDataJson: JSON.stringify({ resultEntryId, publicationStatus, updatedAt: nowIso }),
      },
    })
  }, { timeout: 20000 })

  await recordAudit({
    institutionId: activeTenantId,
    actorUserId: user.id,
    action: publicationStatus === "locked" ? "LOCK_RESULT_ENTRY" : "PUBLISH_RESULT_ENTRY",
    entityType: "MARKS",
    entityId: resultEntryId,
    oldValues: { entryStatus: current.entryStatus, publicationStatus: current.publicationStatus },
    newValues: { entryStatus: resolvedModStatus, publicationStatus, subjectName: current.subjectName },
  })

  const updated: ResultEntry = {
    ...current,
    publicationStatus,
    entryStatus: resolvedModStatus,
    lastUpdatedAt: nowIso,
  }

  if (publicationStatus === "published" && current.rows?.length > 0) {
    await notifyStudentAndParents({
      institutionId: activeTenantId,
      studentIds: current.rows.map((r) => r.studentId),
      title: `Exam Result Published: ${current.subjectName}`,
      message: `Your ${current.examName} result for ${current.subjectName} has been published.`,
      category: "EXAMINATION",
    }).catch((err) => console.warn("[publishResultEntry:notifyStudents]", err))
  }

  if (current.submittedByUserId) {
    await sendNotification({
      institutionId: activeTenantId,
      title:
        publicationStatus === "locked"
          ? `Subject Marks Finalized & Locked: ${current.subjectName}`
          : `Subject Marks Published: ${current.subjectName}`,
      message: `${user.fullName || "HoD"} ${publicationStatus === "locked" ? "finalized and locked" : "published to students"} ${current.examName} marks for ${current.subjectName} (${current.className}-${current.section}).`,
      category: "EXAMINATION",
      audienceRole: "TEACHER",
      recipientUserIds: [current.submittedByUserId],
    }).catch((err) => console.warn("[publishResultEntry:notifyTeacher]", err))
  }

  clearCacheForInst(resultsCache, activeTenantId)
  return clone(updated)
}

export async function reviewSubjectResultAsHod(input: {
  slug?: string
  resultEntryId: string
  decision: "approve" | "return"
  hodRemarks?: string
}): Promise<ResultEntry> {
  const resolved = await resolveActiveTeacher(undefined, undefined, input.slug)
  if (!resolved.isAdmin && resolved.activeRole !== "hod") {
    throw new TeacherAuthError(
      "Forbidden: 'reviewSubjectResultAsHod' requires active HoD role.",
      "FORBIDDEN",
      403
    )
  }
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const liveEntries = await getResultEntries()
  const current = liveEntries.find((r) => r.id === input.resultEntryId)
  if (!current) {
    throw new TeacherAuthError(
      `Result entry "${input.resultEntryId}" not found in this institution.`,
      "NOT_FOUND",
      404
    )
  }
  if (current.entryStatus === "locked" || current.publicationStatus === "locked") {
    throw new TeacherAuthError(
      "Cannot modify a locked result sheet.",
      "FORBIDDEN",
      403
    )
  }

  const trimmedRemarks = input.hodRemarks?.trim() || ""
  if (input.decision === "return" && !trimmedRemarks) {
    throw new TeacherAuthError(
      "Please enter remarks explaining why the mark sheet is being returned.",
      "BAD_REQUEST",
      400
    )
  }

  const hasAnyEnteredMarks = current.rows?.some(
    (r) => r.isAbsent || r.theoryMarks !== null || r.totalMarks !== null
  )
  if (input.decision === "approve" && !hasAnyEnteredMarks) {
    throw new TeacherAuthError(
      "Cannot approve a subject mark sheet with zero marks entered.",
      "BAD_REQUEST",
      400
    )
  }

  const nextEntryStatus: ApprovalStatus =
    input.decision === "approve" ? "approved" : "returned"
  const nextDbStatus = input.decision === "approve" ? "APPROVED" : "RETURNED"
  const { examScheduleId, subjectId } = parseResultEntryId(input.resultEntryId)
  const modAprId = deterministicApprovalUuid("apr-res", input.resultEntryId)
  const existingApr = await prisma.approval_requests
    .findFirst({ where: { id: modAprId, institutionId: activeTenantId } })
    .catch(() => null)
  let priorMeta: any = {}
  try {
    priorMeta = existingApr?.requestedDataJson
      ? JSON.parse(existingApr.requestedDataJson)
      : {}
  } catch {}

  const rowRemarks: Record<string, string> = {}
  for (const r of current.rows || []) {
    if (r.remarks && r.remarks.trim()) rowRemarks[r.studentId] = r.remarks.trim()
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const actorName = user.fullName || "Head of Department"
  const modPayload = JSON.stringify({
    ...priorMeta,
    resultEntryId: input.resultEntryId,
    examScheduleId: examScheduleId || current.examScheduleId,
    subjectId: subjectId || current.subjectId,
    sectionId: current.sectionId,
    section: current.section,
    maxTheoryMarks: current.maxTheoryMarks,
    maxPracticalMarks: current.maxPracticalMarks,
    rowCount: current.rows?.length ?? 0,
    rowRemarks,
    submittedByUserId: current.submittedByUserId || existingApr?.userId,
    submittedByName: current.submittedByName || priorMeta.submittedByName,
    reviewedByName: actorName,
    reviewerRemarks: trimmedRemarks || undefined,
    updatedAt: nowIso,
  })

  await prisma.approval_requests.upsert({
    where: { id: modAprId },
    update: {
      status: nextDbStatus,
      adminRemarks: trimmedRemarks || null,
      reviewedByUserId: user.id,
      reviewedAt: now,
      requestedDataJson: modPayload,
    },
    create: {
      id: modAprId,
      institutionId: activeTenantId,
      userId: current.submittedByUserId || user.id,
      requestType: "RESULT_MODERATION",
      title: `Exam Marks Entry — ${current.subjectName} (${current.className})`,
      status: nextDbStatus,
      adminRemarks: trimmedRemarks || null,
      reviewedByUserId: user.id,
      reviewedAt: now,
      requestedDataJson: modPayload,
    },
  })

  await recordAudit({
    institutionId: activeTenantId,
    actorUserId: user.id,
    action: input.decision === "approve" ? "APPROVE_RESULT_MODERATION" : "RETURN_RESULT_MODERATION",
    entityType: "MARKS",
    entityId: input.resultEntryId,
    oldValues: { entryStatus: current.entryStatus },
    newValues: {
      entryStatus: nextEntryStatus,
      subjectName: current.subjectName,
      reviewerRemarks: trimmedRemarks || undefined,
    },
  })

  // Determine teacher recipient(s): original submitter OR timetable subject teacher(s)
  let teacherRecipientIds: string[] = []
  const submitterId = current.submittedByUserId || existingApr?.userId
  if (submitterId) {
    teacherRecipientIds = [submitterId]
  } else if (current.subjectId) {
    const slotTeachers = await prisma.timetable_slots
      .findMany({
        where: { institutionId: activeTenantId, subjectId: current.subjectId },
        select: { teacher: { select: { userId: true } } },
      })
      .catch(() => [])
    teacherRecipientIds = Array.from(
      new Set(
        (slotTeachers as any[])
          .map((s) => String(s.teacher?.userId || ""))
          .filter(Boolean)
      )
    )
  }

  if (teacherRecipientIds.length > 0) {
    await sendNotification({
      institutionId: activeTenantId,
      title:
        input.decision === "approve"
          ? `Subject Marks Approved: ${current.subjectName}`
          : `Subject Marks Returned: ${current.subjectName}`,
      message: `${actorName} ${input.decision === "approve" ? "approved" : "returned for corrections"} ${current.examName} marks for ${current.subjectName} (${current.className}-${current.section}).${trimmedRemarks ? ` Remarks: ${trimmedRemarks}` : ""}`,
      category: "EXAMINATION",
      audienceRole: "TEACHER",
      recipientUserIds: teacherRecipientIds,
    }).catch((err) => console.warn("[reviewSubjectResultAsHod:notify]", err))
  }

  clearCacheForInst(resultsCache, activeTenantId)
  clearCacheForInst(sectionRosterCache, activeTenantId)

  return clone({
    ...current,
    entryStatus: nextEntryStatus,
    reviewedByName: actorName,
    reviewerRemarks: trimmedRemarks || undefined,
    lastUpdatedAt: nowIso,
  })
}

export async function getHodResultsModerationPageData(slug?: string): Promise<{
  entries: ResultEntry[]
}> {
  return runInTeacherScope(slug, async (resolved) => {
    if (!resolved.isAdmin && resolved.activeRole !== "hod") {
      throw new TeacherAuthError(
        "Forbidden: 'getHodResultsModerationPageData' requires active HoD role.",
        "FORBIDDEN",
        403
      )
    }
    const entries = await getResultEntries()
    const priority: Record<string, number> = {
      submitted: 0,
      in_review: 1,
      returned: 2,
      rejected: 2,
      approved: 3,
      draft: 4,
      locked: 5,
    }
    const sorted = [...entries].sort((a, b) => {
      const diff = (priority[a.entryStatus] ?? 9) - (priority[b.entryStatus] ?? 9)
      if (diff !== 0) return diff
      return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt)
    })
    return { entries: sorted }
  })
}

// ---------------------------------------------------------------------------
// Mentorship
// ---------------------------------------------------------------------------
export async function getMentees(): Promise<Mentee[]> {
  const { teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId
  const menteeKey = `${activeTenantId}|${teacher.id}`
  const cachedMentees = menteesCache.get(menteeKey)
  if (cachedMentees && Date.now() - cachedMentees.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedMentees.data)
  }

  const [activeAYId, dbRecords] = await Promise.all([
    resolveCurrentAcademicYearId(activeTenantId),
    prisma.mentoring_records
      .findMany({
        where: {
          institutionId: activeTenantId,
          mentorTeacherId: teacher.id,
        },
        select: {
          id: true,
          studentId: true,
          sessionDate: true,
          topicsDiscussed: true,
          isPrivateNote: true,
          mentorNotes: true,
          student: {
            select: {
              id: true,
              rollNumber: true,
              admissionNumber: true,
              firstName: true,
              lastName: true,
              currentSection: true,
              emergencyContact: true,
              guardianLinks: {
                select: {
                  isPrimary: true,
                  guardianAccount: {
                    select: {
                      fullName: true,
                      phone: true,
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: {
          sessionDate: "desc",
        },
        take: 300,
      })
      .catch((err: unknown) => {
        console.warn("[getMentees] DB query error:", err)
        return []
      }),
  ])

  if (dbRecords.length > 0) {
    const studentMap = new Map<string, typeof dbRecords>()
    for (const r of dbRecords) {
      if (!studentMap.has(r.studentId)) {
        studentMap.set(r.studentId, [])
      }
      studentMap.get(r.studentId)!.push(r)
    }

    const attByMentee = new Map<string, { attended: number; countable: number }>()
    const menteeStudentIds = Array.from(studentMap.keys())
    if (menteeStudentIds.length > 0) {
      try {
        const prismaAttendance =
          (prisma as any).attendance_records ?? (prisma as any).attendanceRecord
        const attGroups = await prismaAttendance.groupBy({
          by: ["studentId", "status"],
          where: {
            studentId: { in: menteeStudentIds },
            institutionId: activeTenantId,
          },
          _count: { _all: true },
        })
        for (const grp of attGroups as any[]) {
          const cnt = Number(grp._count?._all ?? 0)
          if (cnt === 0) continue
          const st = String(grp.status || "").toUpperCase()
          if (st === "EXCUSED" || st === "ON_LEAVE" || st === "MEDICAL") continue
          const agg = attByMentee.get(grp.studentId) ?? { attended: 0, countable: 0 }
          agg.countable += cnt
          if (st === "PRESENT" || st === "LATE" || st === "ON_DUTY") {
            agg.attended += cnt
          } else if (st === "HALF_DAY") {
            agg.attended += cnt * 0.5
          }
          attByMentee.set(grp.studentId, agg)
        }
      } catch (err) {
        console.warn("[getMentees] attendance query error:", err)
      }
    }

    const liveMentees: Mentee[] = Array.from(studentMap.entries()).map(
      ([, records]) => {
        const student = records[0].student ?? records[0].students
        const latestPublic = records.find((r: any) => !r.isPrivateNote)
        const latestPrivate = records.find((r: any) => r.isPrivateNote)
        const gLinks = student?.guardianLinks ?? student?.guardian_links ?? []
        const guardian = gLinks[0]?.guardianAccount ?? gLinks[0]?.guardian_accounts

        const attAgg = attByMentee.get(student.id)
        const attendancePercent =
          attAgg && attAgg.countable > 0
            ? Number(((attAgg.attended / attAgg.countable) * 100).toFixed(1))
            : null
        const riskLevel: "on_track" | "watch" | "at_risk" =
          attendancePercent !== null && attendancePercent < 75
            ? "at_risk"
            : attendancePercent !== null && attendancePercent < 82
              ? "watch"
              : "on_track"

        return {
          id: `mentee-${student.id}`,
          institutionId: activeTenantId,
          academicYearId: activeAYId,
          mentorTeacherId: teacher.id,
          studentId: student.id,
          rollNo: student.rollNumber,
          admissionNo: student.admissionNumber,
          fullName: `${student.firstName} ${student.lastName}`,
          className: "Class 10",
          section: student.currentSection,
          attendancePercent,
          iaAverage: 78,
          riskLevel,
          guardianContact: {
            guardianName: guardian?.fullName || "Parent / Guardian",
            phone: guardian?.phone || student.emergencyContact || "",
            relation: "Guardian",
          },
          lastSessionDate: latestPublic?.sessionDate.toISOString().slice(0, 10),
          notesSummary: latestPublic?.topicsDiscussed,
          confidentialNotes: latestPrivate?.mentorNotes ?? undefined,
        }
      }
    )

    setBoundedMap(menteesCache, menteeKey, { data: liveMentees, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
    return clone(liveMentees)
  }

  setBoundedMap(menteesCache, menteeKey, { data: [], timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return []
}

export async function getMentoringSessions(
  menteeId?: string | any
): Promise<MentoringSession[]> {
  const { teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  const targetStudentId =
    typeof menteeId === "string" && menteeId.trim().length > 0
      ? (menteeId.startsWith("mentee-") ? menteeId.replace("mentee-", "") : menteeId.trim())
      : undefined

  let dbRecords: any[] = []
  let ackMap = new Map<string, { acknowledgedAt?: string; studentReflection?: string }>()
  try {
    const [recs, acks] = await Promise.all([
      prisma.mentoring_records.findMany({
        where: {
          institutionId: activeTenantId,
          mentorTeacherId: teacher.id,
          isPrivateNote: false,
          ...(targetStudentId ? { studentId: targetStudentId } : {}),
        },
        select: {
          id: true,
          studentId: true,
          mentorTeacherId: true,
          sessionDate: true,
          topicsDiscussed: true,
          mentorNotes: true,
          studentActionItems: true,
          followUpDate: true,
          student: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: {
          sessionDate: "desc",
        },
        take: 200,
      }),
      prisma.approval_requests.findMany({
        where: {
          institutionId: activeTenantId,
          requestType: "MENTORING_ACK",
        },
        select: { requestedDataJson: true, createdAt: true },
      }),
    ])
    dbRecords = recs
    for (const a of acks) {
      try {
        const meta = a.requestedDataJson ? JSON.parse(a.requestedDataJson) : null
        if (meta?.mentoringRecordId) {
          ackMap.set(meta.mentoringRecordId, {
            acknowledgedAt: meta.acknowledgedAt || a.createdAt?.toISOString().slice(0, 10),
            studentReflection: meta.studentReflection,
          })
        }
      } catch {}
    }
  } catch (err) {
    console.warn("[getMentoringSessions] DB query error:", err)
  }

  if (dbRecords.length > 0) {
    const liveSessions: MentoringSession[] = dbRecords.map((r: any) => {
      let actionItems: string[] = []
      if (r.studentActionItems) {
        try {
          const parsed = JSON.parse(r.studentActionItems)
          actionItems = Array.isArray(parsed) ? parsed : [r.studentActionItems]
        } catch {
          actionItems = [r.studentActionItems]
        }
      }

      const st = r.student ?? r.students
      const ack = ackMap.get(r.id)

      return {
        id: r.id,
        menteeId: `mentee-${r.studentId}`,
        studentId: r.studentId,
        studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
        mentorTeacherId: r.mentorTeacherId,
        sessionDate: r.sessionDate.toISOString().slice(0, 10),
        mode: "in_person",
        topic: r.topicsDiscussed,
        observations: r.mentorNotes || "",
        actionItems,
        followUpDate: r.followUpDate ? r.followUpDate.toISOString().slice(0, 10) : undefined,
        status: "completed",
        isAcknowledged: Boolean(ack),
        acknowledgedAt: ack?.acknowledgedAt,
        studentReflection: ack?.studentReflection,
      }
    })

    const filtered = menteeId
      ? liveSessions.filter((s) => s.menteeId === menteeId || s.studentId === targetStudentId)
      : liveSessions
    return clone(filtered)
  }

  return []
}

export async function createMentoringSession(
  input: CreateMentoringSessionInput
): Promise<MentoringSession> {
  const { teacher, user, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  const targetStudentId = input.menteeId.startsWith("mentee-")
    ? input.menteeId.replace("mentee-", "")
    : input.menteeId

  const student = await prisma.students.findFirst({
    where: { id: targetStudentId, institutionId: activeTenantId },
  })
  if (!student) {
    throw new TeacherAuthError(`Mentee student "${targetStudentId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  const id = `ms-${Date.now()}`
  await prisma.mentoring_records.create({
    data: {
      id,
      institutionId: activeTenantId,
      studentId: targetStudentId,
      mentorTeacherId: teacher.id,
      sessionDate: new Date(`${input.sessionDate}T12:00:00.000Z`),
      topicsDiscussed: input.topic,
      studentActionItems: JSON.stringify(input.actionItems),
      followUpDate: input.followUpDate
        ? new Date(`${input.followUpDate}T12:00:00.000Z`)
        : null,
      isPrivateNote: false,
      mentorNotes: input.observations,
      createdAt: new Date(),
    },
  })

  if (student.userId) {
    await sendNotification({
      institutionId: activeTenantId,
      title: `Mentoring Session Logged: ${input.topic}`,
      message: `${user?.fullName || "Your faculty mentor"} recorded notes from your ${input.sessionDate} mentoring session.${input.followUpDate ? ` Follow-up scheduled for ${input.followUpDate}.` : ""} Please review and acknowledge in Mentoring.`,
      category: "ACADEMIC",
      audienceRole: "STUDENT",
      recipientUserIds: [student.userId],
    }).catch((err) => console.warn("[createMentoringSession:notify]", err))
  }

  clearCacheForInst(menteesCache, activeTenantId)

  const studentName = student
    ? `${student.firstName} ${student.lastName}`
    : "Mentee Student"

  const created: MentoringSession = {
    id,
    menteeId: input.menteeId,
    studentId: targetStudentId,
    studentName,
    mentorTeacherId: teacher.id,
    sessionDate: input.sessionDate,
    mode: input.mode,
    topic: input.topic,
    observations: input.observations,
    actionItems: input.actionItems,
    followUpDate: input.followUpDate,
    status: input.status ?? "completed",
    isAcknowledged: false,
  }

  return clone(created)
}

export async function saveConfidentialMentorNote(
  menteeId: string,
  note: string
): Promise<Mentee> {
  const { teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  const targetStudentId =
    typeof menteeId === "string" && menteeId.startsWith("mentee-")
      ? menteeId.replace("mentee-", "")
      : String(menteeId ?? "")

  const student = await prisma.students.findFirst({
    where: { id: targetStudentId, institutionId: activeTenantId },
  })
  if (!student) {
    throw new TeacherAuthError(`Mentee student "${targetStudentId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  await prisma.mentoring_records.create({
    data: {
      id: `mr-conf-${Date.now()}`,
      institutionId: activeTenantId,
      studentId: targetStudentId,
      mentorTeacherId: teacher.id,
      sessionDate: new Date(),
      topicsDiscussed: "Confidential Student Welfare & Medical Observation",
      mentorNotes: note,
      isPrivateNote: true,
      createdAt: new Date(),
    },
  })

  clearCacheForInst(menteesCache, activeTenantId)
  const mentees = await getMentees()
  const mentee = mentees.find((m) => m.id === menteeId || m.studentId === targetStudentId)
  if (mentee) {
    return clone({
      ...mentee,
      confidentialNotes: note,
    })
  }

  throw new Error(`Mentee "${menteeId}" not found in this institution.`)
}

export async function escalateMenteeConcern(
  menteeId: string,
  reason: string
): Promise<Mentee> {
  const { user, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  await prisma.approval_requests.create({
    data: {
      id: `apr-esc-${Date.now()}`,
      institutionId: activeTenantId,
      userId: user.id,
      requestType: "MENTOR_ESCALATION",
      title: `Mentee Escalation Concern: ${reason.slice(0, 60)}`,
      status: "PENDING",
      requestedDataJson: JSON.stringify({
        menteeId,
        reason,
        escalatedAt: new Date().toISOString(),
      }),
    },
  })

  clearCacheForInst(menteesCache, activeTenantId)
  const mentees = await getMentees()
  const mentee = mentees.find((m) => m.id === menteeId)
  if (mentee) {
    const updated: Mentee = {
      ...mentee,
      escalated: true,
      escalationReason: reason,
      riskLevel: "at_risk",
    }
    return clone(updated)
  }

  throw new Error(`Mentee "${menteeId}" not found in this institution.`)
}

// ---------------------------------------------------------------------------
// Teacher Logbook
// ---------------------------------------------------------------------------
export async function getLogBookEntries(
  filters?: { subjectId?: string } | string
): Promise<LogBookEntry[]> {
  const { user, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId
  const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)

  const [dbRequests, classNamesMap] = await Promise.all([
    prisma.approval_requests.findMany({
      where: {
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "TEACHER_LOGBOOK",
      },
      include: {
        reviewedByUser: { select: { fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    }).catch((err: unknown) => {
      console.warn("[getLogBookEntries] DB query error:", err)
      return [] as any[]
    }),
    resolveDbClassNamesMap(activeTenantId),
  ])

  const liveEntries: LogBookEntry[] = []
  for (const req of dbRequests) {
    try {
      const data = JSON.parse(req.requestedDataJson)
      const secCode = cleanSectionCode(data.section)
      const semGuess = String(data.className || "").includes("11") ? 2 : 1
      const className = isGenericPlaceholderClassName(data.className)
        ? lookupDbClassName(classNamesMap, semGuess, secCode, data.className || "Section")
        : data.className
      liveEntries.push({
        id: data.id || req.id,
        institutionId: activeTenantId,
        academicYearId: activeAYId,
        teacherId: user.id,
        teacherName: user.fullName || undefined,
        date: data.date,
        period: data.period,
        classId: data.classId,
        className,
        section: data.section,
        subjectId: data.subjectId,
        subjectName: data.subjectName,
        unit: data.unit,
        topicCovered: data.topicCovered,
        teachingMethod: data.teachingMethod,
        homeworkAssigned: data.homeworkAssigned,
        remarks: data.remarks,
        syllabusProgressPercent: data.syllabusProgressPercent,
        status: (req.status.toLowerCase() as ApprovalStatus) || "submitted",
        verifiedBy: req.reviewedByUser?.fullName || (req.reviewedByUserId ? "Head of Department" : undefined),
        reviewerRemarks: req.adminRemarks ?? undefined,
      })
    } catch {}
  }

  if (typeof filters === "string") {
    return clone(liveEntries.filter((entry) => entry.section === filters))
  }
  if (filters?.subjectId) {
    return clone(liveEntries.filter((entry) => entry.subjectId === filters.subjectId))
  }
  return clone(liveEntries)
}

export async function createLogBookEntry(
  input: CreateLogBookEntryInput
): Promise<LogBookEntry> {
  const { user, teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId
  const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)

  const id = `lb-${Date.now()}`
  const isDraft = input.status === "draft"
  await prisma.approval_requests.create({
    data: {
      id: `apr-${id}`,
      institutionId: activeTenantId,
      userId: user.id,
      requestType: "TEACHER_LOGBOOK",
      title: `Teaching Log: ${input.subjectName} — ${input.topicCovered}`,
      status: isDraft ? "DRAFT" : "PENDING",
      requestedDataJson: JSON.stringify({
        ...input,
        id,
        teacherId: teacher.id,
        teacherName: user.fullName || "Faculty",
        department: teacher.department || undefined,
      }),
    },
  })

  if (!isDraft) {
    const targetHodIds = await resolveHodRecipientUserIds(
      activeTenantId,
      teacher.department
    ).catch(() => [])

    if (targetHodIds.length > 0) {
      await sendNotification({
        institutionId: activeTenantId,
        title: `Lecture Log Submitted for Approval: ${input.subjectName}`,
        message: `${user.fullName || "Faculty"} logged "${input.topicCovered}" (${input.className}-${input.section}, Period ${input.period}) for HoD verification.`,
        category: "ACADEMIC",
        audienceRole: "HOD",
        recipientUserIds: targetHodIds,
      }).catch((err) => console.warn("[createLogBookEntry:notifyHod]", err))
    }
  }

  const created: LogBookEntry = {
    id,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    teacherId: user.id,
    teacherName: user.fullName || undefined,
    date: input.date,
    period: input.period,
    classId: input.classId,
    className: input.className,
    section: input.section,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    unit: input.unit,
    topicCovered: input.topicCovered,
    teachingMethod: input.teachingMethod,
    homeworkAssigned: input.homeworkAssigned,
    remarks: input.remarks,
    syllabusProgressPercent: input.syllabusProgressPercent,
    status: (input.status as ApprovalStatus) ?? "submitted",
  }

  return clone(created)
}

export async function getHodLogBookEntries(slug?: string): Promise<LogBookEntry[]> {
  return runInTeacherScope(slug, async (resolved) => {
    requireTeacherRole(resolved, ["hod"], "getHodLogBookEntries")
    const activeTenantId = resolved.institutionId
    const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)
    const deptFilter = (resolved.teacher.department || "").toLowerCase().trim()

    const [dbRequests, classNamesMap] = await Promise.all([
      prisma.approval_requests.findMany({
        where: {
          institutionId: activeTenantId,
          requestType: "TEACHER_LOGBOOK",
          status: { not: "DRAFT" },
        },
        include: {
          user: { select: { id: true, fullName: true } },
          reviewedByUser: { select: { fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 250,
      }).catch((err: unknown) => {
        console.warn("[getHodLogBookEntries] DB query error:", err)
        return [] as any[]
      }),
      resolveDbClassNamesMap(activeTenantId),
    ])

    const entries: LogBookEntry[] = []
    for (const req of dbRequests as any[]) {
      try {
        const data = JSON.parse(req.requestedDataJson || "{}")
        if (
          deptFilter &&
          data.department &&
          String(data.department).toLowerCase().trim() !== deptFilter &&
          String(data.department).toLowerCase().trim() !== "dept_gene"
        ) {
          continue
        }
        const rawStatus = String(req.status || "PENDING").toLowerCase()
        const mappedStatus: ApprovalStatus =
          rawStatus === "pending" ? "submitted" : (rawStatus as ApprovalStatus)
        const secCode = cleanSectionCode(data.section)
        const semGuess = String(data.className || "").includes("11") ? 2 : 1
        const resolvedClassName = isGenericPlaceholderClassName(data.className)
          ? lookupDbClassName(classNamesMap, semGuess, secCode, data.className || "Section")
          : data.className
        entries.push({
          id: data.id || req.id,
          institutionId: activeTenantId,
          academicYearId: activeAYId,
          teacherId: req.userId,
          teacherName: data.teacherName || req.user?.fullName || "Faculty Member",
          date: data.date || req.createdAt.toISOString().slice(0, 10),
          period: Number(data.period ?? 1),
          classId: data.classId || "",
          className: resolvedClassName,
          section: data.section || "A",
          subjectId: data.subjectId || "",
          subjectName: data.subjectName || "Subject",
          unit: data.unit || "",
          topicCovered: data.topicCovered || req.title,
          teachingMethod: data.teachingMethod || "Lecture",
          homeworkAssigned: data.homeworkAssigned,
          remarks: data.remarks,
          syllabusProgressPercent: Number(data.syllabusProgressPercent ?? 0),
          status: mappedStatus,
          verifiedBy: req.reviewedByUser?.fullName || undefined,
          reviewerRemarks: req.adminRemarks ?? undefined,
        })
      } catch {}
    }

    return clone(entries)
  })
}

export async function getHodLogBookPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const entries = await getHodLogBookEntries(slug)
    return { entries }
  })
}

export async function reviewTeacherLogBookEntry(
  entryId: string,
  decision: "approved" | "returned",
  remarks?: string
): Promise<LogBookEntry> {
  const resolved = await resolveActiveTeacher()
  requireTeacherRole(resolved, ["hod"], "reviewTeacherLogBookEntry")
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  if (decision === "returned" && (!remarks || remarks.trim().length < 5)) {
    throw new TeacherAuthError("Please enter clear correction remarks (at least 5 characters) before returning.", "BAD_REQUEST", 400)
  }

  const reqRow = await prisma.approval_requests.findFirst({
    where: {
      institutionId: activeTenantId,
      requestType: "TEACHER_LOGBOOK",
      OR: [{ id: entryId }, { id: `apr-${entryId}` }],
    },
    include: {
      user: { select: { id: true, fullName: true } },
    },
  })

  if (!reqRow) {
    throw new TeacherAuthError(`Lecture log "${entryId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  const nextDbStatus = decision === "approved" ? "APPROVED" : "RETURNED"
  await prisma.approval_requests.update({
    where: { id: reqRow.id },
    data: {
      status: nextDbStatus,
      adminRemarks: remarks?.trim() || null,
      reviewedByUserId: user.id,
      reviewedAt: new Date(),
    },
  })

  let data: any = {}
  try {
    data = JSON.parse(reqRow.requestedDataJson || "{}")
  } catch {}

  if (reqRow.userId && reqRow.userId !== user.id) {
    await sendNotification({
      institutionId: activeTenantId,
      title: `Lecture Log ${decision === "approved" ? "Approved" : "Returned"}: ${data.subjectName || "Subject"}`,
      message: `${user.fullName || "HoD"} ${decision === "approved" ? "verified & approved" : "returned"} your lecture log "${data.topicCovered || reqRow.title}" (${data.className || ""}-${data.section || ""}).${remarks?.trim() ? ` Remarks: ${remarks.trim()}` : ""}`,
      category: "ACADEMIC",
      audienceRole: "TEACHER",
      recipientUserIds: [reqRow.userId],
    }).catch((err) => console.warn("[reviewTeacherLogBookEntry:notify]", err))
  }

  await invalidateTeacherDashboardCache(activeTenantId)
  const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)
  return clone({
    id: data.id || reqRow.id,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    teacherId: reqRow.userId,
    teacherName: data.teacherName || (reqRow as any).user?.fullName || "Faculty Member",
    date: data.date || reqRow.createdAt.toISOString().slice(0, 10),
    period: Number(data.period ?? 1),
    classId: data.classId || "",
    className: data.className || "Class",
    section: data.section || "A",
    subjectId: data.subjectId || "",
    subjectName: data.subjectName || "Subject",
    unit: data.unit || "",
    topicCovered: data.topicCovered || reqRow.title,
    teachingMethod: data.teachingMethod || "Lecture",
    homeworkAssigned: data.homeworkAssigned,
    remarks: data.remarks,
    syllabusProgressPercent: Number(data.syllabusProgressPercent ?? 0),
    status: decision,
    verifiedBy: user.fullName || "Head of Department",
    reviewerRemarks: remarks?.trim() || undefined,
  })
}

export async function getStudentLogReviews(): Promise<StudentLogReview[]> {
  const { institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  let dbLogs: any[] = []
  try {
    dbLogs = await prisma.log_book_entries.findMany({
      where: {
        institutionId: activeTenantId,
      },
      select: {
        id: true,
        studentId: true,
        title: true,
        entryDate: true,
        hoursSpent: true,
        description: true,
        supervisorFeedback: true,
        status: true,
        student: {
          select: {
            rollNumber: true,
            firstName: true,
            lastName: true,
            currentSection: true,
            currentSemester: true,
          },
        },
      },
      orderBy: {
        entryDate: "desc",
      },
      take: 200,
    })
  } catch (err) {
    console.warn("[getStudentLogReviews] DB query error:", err)
  }

  if (dbLogs.length > 0) {
    const classNamesMap = await resolveDbClassNamesMap(activeTenantId)
    const liveReviews: StudentLogReview[] = dbLogs.map((lb: any) => {
      const st = lb.student ?? lb.students
      return {
        id: lb.id,
        studentId: lb.studentId,
        rollNo: st?.rollNumber ?? "01",
        studentName: st ? `${st.firstName} ${st.lastName}` : "Student",
        className: lookupDbClassName(classNamesMap, st?.currentSemester, st?.currentSection, "Section"),
        section: st?.currentSection ?? "A",
        projectTitle: lb.title,
        weekLabel: "Week 10",
        entryDate: lb.entryDate ? new Date(lb.entryDate).toISOString().slice(0, 10) : "2026-11-12",
        hoursLogged: lb.hoursSpent,
        summary: lb.description,
        teacherRemarks: lb.supervisorFeedback ?? undefined,
        status: lb.status === "APPROVED" ? "locked" : lb.status === "RETURNED" ? "returned" : "pending",
      }
    })

    return clone(liveReviews)
  }

  return []
}

export async function reviewStudentLog(
  reviewId: string,
  decision: "approved" | "returned",
  remarks?: string
): Promise<StudentLogReview> {
  const { institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  await prisma.log_book_entries.updateMany({
    where: { id: reviewId, institutionId: activeTenantId },
    data: {
      status: decision === "approved" ? "APPROVED" : "RETURNED",
      supervisorFeedback: remarks,
    },
  })

  const reviews = await getStudentLogReviews()
  const found = reviews.find((r) => r.id === reviewId)
  if (found) {
    const updated: StudentLogReview = {
      ...found,
      teacherRemarks: remarks ?? found.teacherRemarks,
      status: decision === "approved" ? "locked" : "returned",
    }
    return clone(updated)
  }

  throw new Error(`Student log review "${reviewId}" not found in this institution.`)
}

// ---------------------------------------------------------------------------
// Leave Requests (Teacher & Student)
// ---------------------------------------------------------------------------
export async function getDepartmentSubstitutes(): Promise<
  Array<{ id: string; userId: string; fullName: string; designation: string; department?: string }>
> {
  const { teacher, user, institutionId } = await resolveActiveTeacher()
  const activeTeachers = await prisma.teachers.findMany({
    where: {
      institutionId,
    },
    include: {
      user: { select: { id: true, fullName: true, isActive: true } },
    },
    orderBy: { createdAt: "asc" },
  })
  const myDept = String(teacher.department || "").trim().toLowerCase()
  return activeTeachers
    .filter((t: any) => t.userId !== user.id && t.user?.isActive !== false)
    .sort((a: any, b: any) => {
      const aSame = myDept && String(a.department || "").trim().toLowerCase() === myDept ? 0 : 1
      const bSame = myDept && String(b.department || "").trim().toLowerCase() === myDept ? 0 : 1
      if (aSame !== bSame) return aSame - bSame
      return String(a.user?.fullName || "").localeCompare(String(b.user?.fullName || ""))
    })
    .map((t: any) => ({
      id: t.id,
      userId: t.userId,
      fullName: t.user?.fullName || "Faculty Member",
      designation: t.designation || "Faculty",
      department: t.department || undefined,
    }))
}

export async function getTeacherLeaveRequests(
  scope?: "mine" | "department"
): Promise<TeacherLeaveRequest[]> {
  const resolved = await resolveActiveTeacher()
  const { user, teacher, institutionId } = resolved
  const activeTenantId = institutionId

  const includeDepartment =
    scope === "department" ||
    (scope !== "mine" && (resolved.activeRole === "hod" || resolved.isAdmin))
  const deptFilter = (teacher.department || "").toLowerCase().trim()
  const tlKey = `${activeTenantId}|${includeDepartment ? `dept:${deptFilter}` : `u:${user.id}`}`
  const cachedTL = teacherLeavesCache.get(tlKey)
  if (cachedTL && Date.now() - cachedTL.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedTL.data)
  }

  const [activeAYId, dbRequests] = await Promise.all([
    resolveCurrentAcademicYearId(activeTenantId),
    prisma.approval_requests
      .findMany({
        where: {
          institutionId: activeTenantId,
          requestType: "LEAVE",
          ...(includeDepartment ? {} : { userId: user.id }),
        },
        include: {
          user: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
      .catch((err: unknown) => {
        console.warn("[getTeacherLeaveRequests] DB query error:", err)
        return []
      }),
  ])

  const liveLeaves: TeacherLeaveRequest[] = []
  for (const r of dbRequests) {
    try {
      const data = JSON.parse(r.requestedDataJson)
      if (
        includeDepartment &&
        deptFilter &&
        data.department &&
        String(data.department).toLowerCase().trim() !== deptFilter &&
        String(data.department).toLowerCase().trim() !== "dept_gene"
      ) {
        continue
      }
      const rawStatus = String(r.status || "PENDING").toLowerCase()
      const mappedStatus: ApprovalStatus =
        rawStatus === "pending"
          ? "submitted"
          : (rawStatus as ApprovalStatus)
      liveLeaves.push({
        id: r.id,
        institutionId: activeTenantId,
        academicYearId: activeAYId,
        teacherId: data.teacherId || teacher.id,
        teacherName: data.teacherName || r.user?.fullName || "Teacher",
        leaveType: data.leaveType || "Casual Leave",
        fromDate: data.fromDate,
        toDate: data.toDate,
        daysCount: data.daysCount,
        reason: data.reason,
        substituteTeacherId: data.substituteTeacherId,
        substituteTeacherName: data.substituteTeacherName,
        handoverNotes: data.handoverNotes,
        appliedAt: r.createdAt.toISOString().slice(0, 10),
        status: mappedStatus,
        reviewedBy: data.reviewedByName || (r.adminRemarks ? "HoD" : undefined),
        reviewerRemarks: r.adminRemarks ?? undefined,
      })
    } catch {}
  }

  setBoundedMap(teacherLeavesCache, tlKey, { data: liveLeaves, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return clone(liveLeaves)
}

export async function createTeacherLeaveRequest(
  input: CreateTeacherLeaveInput
): Promise<TeacherLeaveRequest> {
  const { user, teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId
  const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)

  let substituteTeacherId = input.substituteTeacherId
  if (!substituteTeacherId && input.substituteTeacherName) {
    const matchedSub = await prisma.teachers.findFirst({
      where: {
        institutionId: activeTenantId,
        user: { fullName: { equals: input.substituteTeacherName, mode: "insensitive" } },
      },
      select: { id: true },
    })
    if (matchedSub) substituteTeacherId = matchedSub.id
  }

  const id = `tlr-${Date.now()}`
  await prisma.approval_requests.create({
    data: {
      id,
      institutionId: activeTenantId,
      userId: user.id,
      requestType: "LEAVE",
      title: `${input.leaveType}: ${input.fromDate} to ${input.toDate} (${input.daysCount} days)`,
      status: "PENDING",
      requestedDataJson: JSON.stringify({
        ...input,
        id,
        teacherId: teacher.id,
        teacherName: user.fullName || "Teacher",
        department: teacher.department || "General",
        substituteTeacherId,
      }),
    },
  })

  // Notify department HoD(s) of the new leave request
  const hodUserIds = await resolveHodRecipientUserIds(
    activeTenantId,
    teacher.department,
    user.id
  ).catch(() => [])
  if (hodUserIds.length > 0) {
    await sendNotification({
      institutionId: activeTenantId,
      title: `Faculty Leave Request: ${user.fullName || "Teacher"}`,
      message: `${user.fullName || "A faculty member"} applied for ${input.leaveType} (${input.fromDate} to ${input.toDate}).${input.substituteTeacherName ? ` Proposed substitute: ${input.substituteTeacherName}.` : ""}`,
      category: "ACADEMIC",
      audienceRole: "HOD",
      recipientUserIds: hodUserIds,
    }).catch((err) => console.warn("[createTeacherLeaveRequest:notify]", err))
  }

  clearCacheForInst(teacherLeavesCache, activeTenantId)
  clearCacheForInst(deptFacultyCache, activeTenantId)
  await invalidateTeacherLayoutCache(activeTenantId)

  const created: TeacherLeaveRequest = {
    id,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    teacherId: teacher.id,
    teacherName: user.fullName || "Teacher",
    leaveType: input.leaveType,
    fromDate: input.fromDate,
    toDate: input.toDate,
    daysCount: input.daysCount,
    reason: input.reason,
    substituteTeacherId,
    substituteTeacherName: input.substituteTeacherName,
    handoverNotes: input.handoverNotes,
    appliedAt: new Date().toISOString().slice(0, 10),
    status: "submitted",
  }

  return clone(created)
}

export async function reviewTeacherLeaveRequest(
  requestId: string,
  decision: "approved" | "rejected",
  substituteTeacherName?: string,
  reviewerRemarks?: string,
  substituteTeacherIdArg?: string
): Promise<TeacherLeaveRequest> {
  const resolved = await resolveActiveTeacher()
  requireTeacherRole(resolved, ["hod"], "reviewTeacherLeaveRequest")
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  // TSEC-15: Check request existence, status PENDING, and prevent self-approval
  const existingReq = await prisma.approval_requests.findFirst({
    where: { id: requestId, institutionId: activeTenantId, requestType: "LEAVE" },
  })
  if (!existingReq) {
    throw new TeacherAuthError(`Teacher leave request "${requestId}" not found in this institution.`, "NOT_FOUND", 404)
  }
  if (existingReq.userId === user.id) {
    throw new TeacherAuthError("Forbidden: You cannot review or approve your own leave request.", "FORBIDDEN", 403)
  }
  const currentStatus = existingReq.status.toUpperCase()
  if (currentStatus !== "PENDING" && currentStatus !== "SUBMITTED" && currentStatus !== "IN_REVIEW") {
    throw new TeacherAuthError(`Cannot review leave request with status '${existingReq.status}'. It has already been reviewed.`, "BAD_REQUEST", 400)
  }

  let parsedReqData: any = {}
  try {
    parsedReqData = JSON.parse(existingReq.requestedDataJson || "{}")
  } catch {}

  const finalSubName = substituteTeacherName || parsedReqData.substituteTeacherName
  let finalSubId = substituteTeacherIdArg || parsedReqData.substituteTeacherId
  let finalSubUserId: string | undefined = undefined

  if (finalSubId) {
    const subTeacher = await prisma.teachers.findFirst({
      where: { id: finalSubId, institutionId: activeTenantId },
      select: { id: true, userId: true },
    })
    if (subTeacher) finalSubUserId = subTeacher.userId
  } else if (finalSubName) {
    const subTeacher = await prisma.teachers.findFirst({
      where: {
        institutionId: activeTenantId,
        user: { fullName: { equals: finalSubName, mode: "insensitive" } },
      },
      select: { id: true, userId: true },
    })
    if (subTeacher) {
      finalSubId = subTeacher.id
      finalSubUserId = subTeacher.userId
    }
  }

  const updatedReqData = {
    ...parsedReqData,
    substituteTeacherId: finalSubId,
    substituteTeacherName: finalSubName,
    reviewedByName: user.fullName || "Head of Department",
    reviewedAt: new Date().toISOString(),
  }

  const updateResult = await prisma.approval_requests.updateMany({
    where: {
      id: requestId,
      institutionId: activeTenantId,
      requestType: "LEAVE",
      status: { in: ["PENDING", "SUBMITTED", "IN_REVIEW"] },
    },
    data: {
      status: decision === "approved" ? "APPROVED" : "REJECTED",
      adminRemarks: reviewerRemarks,
      reviewedByUserId: user.id,
      reviewedAt: new Date(),
      requestedDataJson: JSON.stringify(updatedReqData),
    },
  })

  if (updateResult.count === 0) {
    throw new TeacherAuthError("Failed to update teacher leave request or request already processed.", "CONFLICT", 409)
  }

  // Register live timetable substitution & notify applicant + substitute teacher
  if (decision === "approved" && (finalSubName || finalSubId)) {
    await prisma.approval_requests.upsert({
      where: { id: `sub-${requestId}` },
      update: {
        status: "ACTIVE",
        requestedDataJson: JSON.stringify({
          leaveRequestId: requestId,
          absentTeacherId: parsedReqData.teacherId,
          absentTeacherName: parsedReqData.teacherName,
          substituteTeacherId: finalSubId,
          substituteTeacherName: finalSubName,
          fromDate: parsedReqData.fromDate,
          toDate: parsedReqData.toDate,
          handoverNotes: parsedReqData.handoverNotes,
        }),
      },
      create: {
        id: `sub-${requestId}`,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "TIMETABLE_SUBSTITUTION",
        title: `Substitution: ${finalSubName || "Faculty"} covering ${parsedReqData.teacherName || "Teacher"}`,
        status: "ACTIVE",
        requestedDataJson: JSON.stringify({
          leaveRequestId: requestId,
          absentTeacherId: parsedReqData.teacherId,
          absentTeacherName: parsedReqData.teacherName,
          substituteTeacherId: finalSubId,
          substituteTeacherName: finalSubName,
          fromDate: parsedReqData.fromDate,
          toDate: parsedReqData.toDate,
          handoverNotes: parsedReqData.handoverNotes,
        }),
      },
    })
  }

  // Notify applying teacher & substitute teacher asynchronously
  runInBackground("reviewTeacherLeaveRequest:notify", async () => {
    await Promise.all([
      sendNotification({
        institutionId: activeTenantId,
        title: `Leave Request ${decision === "approved" ? "Approved" : "Rejected"}`,
        message: `Your ${parsedReqData.leaveType || "Leave"} request (${parsedReqData.fromDate} to ${parsedReqData.toDate}) was ${decision} by ${user.fullName || "HoD"}.${finalSubName && decision === "approved" ? ` Substitute assigned: ${finalSubName}.` : ""}${reviewerRemarks ? ` Remarks: ${reviewerRemarks}` : ""}`,
        category: "ACADEMIC",
        audienceRole: "TEACHER",
        recipientUserIds: [existingReq.userId],
      }),
      ...(decision === "approved" && finalSubUserId && finalSubUserId !== existingReq.userId
        ? [
            sendNotification({
              institutionId: activeTenantId,
              title: `Timetable Substitution Assigned`,
              message: `You have been assigned to cover classes for ${parsedReqData.teacherName || "a colleague"} from ${parsedReqData.fromDate} to ${parsedReqData.toDate}.${parsedReqData.handoverNotes ? ` Handover notes: ${parsedReqData.handoverNotes}` : ""}`,
              category: "ACADEMIC",
              audienceRole: "TEACHER",
              recipientUserIds: [finalSubUserId],
            }),
          ]
        : []),
    ])
  })

  const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)
  const updated: TeacherLeaveRequest = {
    id: requestId,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    teacherId: parsedReqData.teacherId || "",
    teacherName: parsedReqData.teacherName || "Teacher",
    leaveType: parsedReqData.leaveType || "Casual Leave",
    fromDate: parsedReqData.fromDate,
    toDate: parsedReqData.toDate,
    daysCount: parsedReqData.daysCount,
    reason: parsedReqData.reason,
    substituteTeacherId: finalSubId,
    substituteTeacherName: finalSubName,
    handoverNotes: parsedReqData.handoverNotes,
    appliedAt: existingReq.createdAt.toISOString().slice(0, 10),
    status: decision,
    reviewedBy: user.fullName || "HoD",
    reviewerRemarks: reviewerRemarks ?? existingReq.adminRemarks ?? undefined,
  }
  await invalidateTeacherDashboardCache(activeTenantId)
  return clone(updated)
}

export async function getStudentLeaveRequests(
  status?: StudentLeaveRequest["status"]
): Promise<StudentLeaveRequest[]> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const isHodOrAdmin = Boolean(
    resolved.isAdmin || resolved.activeRole === "hod" || resolved.availableRoles?.includes("hod")
  )
  const slKey = `${activeTenantId}|${isHodOrAdmin ? "all" : resolved.teacher.id}|${status || ""}`
  const cachedSL = studentLeavesCache.get(slKey)
  if (cachedSL && Date.now() - cachedSL.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedSL.data)
  }

  const [dbRequests, myRoster, activeAYId] = await Promise.all([
    prisma.approval_requests
      .findMany({
        where: {
          institutionId: activeTenantId,
          requestType: "STUDENT_LEAVE",
        },
        include: {
          reviewedByUser: { select: { fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
      .catch((err: unknown) => {
        console.warn("[getStudentLeaveRequests] DB query error:", err)
        return []
      }),
    !isHodOrAdmin
      ? getSectionStudents(undefined, undefined, activeTenantId).catch((err: unknown) => {
          console.warn("[getStudentLeaveRequests] homeroom roster fetch error:", err)
          return null
        })
      : Promise.resolve(null),
    resolveCurrentAcademicYearId(activeTenantId),
  ])

  const [homeroomMap, classNamesMap] = [
    new Map((myRoster || []).map((s) => [s.studentId, s])),
    await resolveDbClassNamesMap(activeTenantId),
  ]
  const homeroomStudentIds =
    myRoster && myRoster.length > 0 ? new Set(myRoster.map((s) => s.studentId)) : myRoster ? new Set<string>() : undefined
  const liveLeaves: StudentLeaveRequest[] = []
  for (const r of dbRequests) {
    try {
      const data = JSON.parse(r.requestedDataJson)
      if (homeroomStudentIds && !homeroomStudentIds.has(data.studentId)) {
        continue
      }
      const stInfo = homeroomMap.get(data.studentId)
      const secCode = cleanSectionCode(stInfo?.section || data.section)
      const resolvedClass = isGenericPlaceholderClassName(data.className)
        ? lookupDbClassName(classNamesMap, null, secCode, data.className || "Section")
        : data.className
      liveLeaves.push({
        id: r.id,
        institutionId: activeTenantId,
        academicYearId: activeAYId,
        studentId: data.studentId,
        rollNo: data.rollNo,
        studentName: data.studentName,
        className: resolvedClass,
        section: data.section || "A",
        leaveType: data.leaveType || "Medical",
        fromDate: data.fromDate,
        toDate: data.toDate,
        daysCount: data.daysCount || 1,
        reason: data.reason,
        guardianName: data.guardianName,
        guardianPhone: data.guardianPhone,
        appliedAt: r.createdAt.toISOString().slice(0, 10),
        status: (r.status.toLowerCase() as StudentLeaveRequest["status"]) || "pending",
        reviewedBy: r.reviewedAt ? (r.reviewedByUser?.fullName || "Class Teacher") : undefined,
        reviewerRemarks: r.adminRemarks ?? undefined,
      })
    } catch {}
  }

  const filtered = status ? liveLeaves.filter((req) => req.status === status) : liveLeaves
  setBoundedMap(studentLeavesCache, slKey, { data: filtered, timestamp: Date.now() }, 1000, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return clone(filtered)
}

export async function reviewStudentLeaveRequest(
  requestId: string,
  decision: "approved" | "rejected",
  reviewerRemarks?: string
): Promise<StudentLeaveRequest> {
  const resolved = await resolveActiveTeacher()
  requireTeacherRole(resolved, ["class_teacher", "hod"], "reviewStudentLeaveRequest")
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  // 1. Fetch approval request from PostgreSQL
  const dbReq = await prisma.approval_requests.findFirst({
    where: {
      id: requestId,
      institutionId: activeTenantId,
      requestType: "STUDENT_LEAVE",
    },
  })

  if (!dbReq) {
    throw new TeacherAuthError(`Student leave request "${requestId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  const reqStatus = dbReq.status.toUpperCase()
  if (reqStatus !== "PENDING" && reqStatus !== "SUBMITTED") {
    throw new TeacherAuthError(`Student leave request "${requestId}" has already been reviewed (status: ${dbReq.status}).`, "BAD_REQUEST", 400)
  }

  let studentId = ""
  let fromDate = ""
  let toDate = ""
  let reason = "Medical"
  let studentName = ""
  let rollNo = ""
  let leaveType = "Medical"
  let guardianName: string | undefined = undefined
  let guardianPhone: string | undefined = undefined
  let className = "Class 10"
  let section = "A"

  try {
    const parsed = JSON.parse(dbReq.requestedDataJson)
    studentId = parsed.studentId
    fromDate = parsed.fromDate
    toDate = parsed.toDate
    reason = parsed.reason || "Medical"
    studentName = parsed.studentName || ""
    rollNo = parsed.rollNo || ""
    leaveType = parsed.leaveType || "Medical"
    guardianName = parsed.guardianName
    guardianPhone = parsed.guardianPhone
    className = parsed.className || "Class 10"
    section = parsed.section || "A"
  } catch (err) {
    console.warn("[reviewStudentLeaveRequest] JSON parse error:", err)
    throw new TeacherAuthError("Corrupted leave request payload.", "BAD_REQUEST", 400)
  }

  if (!studentId || !fromDate || !toDate) {
    throw new TeacherAuthError(`Student leave request "${requestId}" lacks required dates or student identity.`, "BAD_REQUEST", 400)
  }

  // IDOR & Multi-tenant boundary check: verify student belongs to active institution
  const studentRecord = await prisma.students.findFirst({
    where: { id: studentId, institutionId: activeTenantId },
    select: { id: true, currentSection: true, currentSemester: true },
  })
  if (!studentRecord) {
    throw new TeacherAuthError(`Student "${studentId}" not found in this institution.`, "NOT_FOUND", 404)
  }

  // TSEC-14: If caller is Class Teacher (and not HoD/Admin), verify student belongs to caller's assigned homeroom section
  if (!resolved.isAdmin && resolved.activeRole !== "hod" && !resolved.availableRoles?.includes("hod")) {
    const studentSectionId = formatSectionIdentifiers(
      Number(studentRecord.currentSemester ?? 1),
      studentRecord.currentSection || section || "A"
    ).sectionId
    const isSectionAlloc = await checkTeacherSectionAllocation(resolved, studentSectionId)
    if (!isSectionAlloc) {
      throw new TeacherAuthError("Forbidden: You are not authorized to review leave requests for this section.", "FORBIDDEN", 403)
    }
  }

  // 2. Validate leave date range safely
  const startDate = new Date(fromDate)
  const endDate = new Date(toDate)

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    throw new TeacherAuthError(`Invalid date format for leave request "${requestId}".`, "BAD_REQUEST", 400)
  }

  if (startDate > endDate) {
    throw new TeacherAuthError(`Invalid date range: fromDate (${fromDate}) cannot be after toDate (${toDate}).`, "BAD_REQUEST", 400)
  }

  // Bound to full day UTC: start of fromDate to end of toDate
  startDate.setUTCHours(0, 0, 0, 0)
  endDate.setUTCHours(23, 59, 59, 999)

  // 3. Atomically update approval request and attendance records in one database transaction
  await prisma.$transaction(async (tx: any) => {
    // Update approval request status
    const updateCount = await tx.approval_requests.updateMany({
      where: { id: requestId, institutionId: activeTenantId, requestType: "STUDENT_LEAVE", status: { in: ["PENDING", "SUBMITTED"] } },
      data: {
        status: decision === "approved" ? "APPROVED" : "REJECTED",
        adminRemarks: reviewerRemarks ?? null,
        reviewedByUserId: user.id,
        reviewedAt: new Date(),
      },
    })
    if (updateCount.count === 0) {
      throw new TeacherAuthError("Leave request was already processed by another reviewer.", "CONFLICT", 409)
    }

    // Update attendance ONLY if approved, ONLY for the correct student,
    // ONLY within the active institution, and ONLY strictly within the leave date range
    if (decision === "approved") {
      await tx.attendance_records.updateMany({
        where: {
          institutionId: activeTenantId,
          studentId: studentId,
          status: "ABSENT",
          date: {
            gte: startDate,
            lte: endDate,
          },
        },
        data: {
          status: "EXCUSED",
          remarks: `Leave Approved: ${reason}`,
        },
      })
    }
  })

  const daysCount = Math.max(1, Math.ceil((new Date(toDate).getTime() - new Date(fromDate).getTime()) / (1000 * 3600 * 24)) + 1)
  const activeAYId = await resolveCurrentAcademicYearId(activeTenantId)

  const updated: StudentLeaveRequest = {
    id: requestId,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    studentId,
    rollNo,
    studentName,
    className: className || "Class 10",
    section: studentRecord.currentSection || section || "A",
    leaveType: (leaveType as any) || "Medical",
    fromDate,
    toDate,
    daysCount,
    reason,
    guardianName: guardianName || "Parent / Guardian",
    guardianPhone: guardianPhone || "",
    status: decision,
    reviewedBy: user.fullName || "Class Teacher",
    reviewerRemarks,
    appliedAt: dbReq ? dbReq.createdAt.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
  }

  await notifyStudentAndParents({
    institutionId: activeTenantId,
    studentIds: [studentId],
    title: `Leave Request ${decision === "approved" ? "Approved" : "Rejected"}`,
    message: `Your ${leaveType} leave request (${fromDate} to ${toDate}) has been ${decision}.${reviewerRemarks ? ` Remarks: ${reviewerRemarks}` : ""}`,
    category: "ACADEMIC",
  }).catch((err) => console.warn("[reviewStudentLeaveRequest:notify]", err))

  clearCacheForInst(studentLeavesCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)
  clearCacheForInst(sectionRosterCache, activeTenantId)
  await invalidateTeacherLayoutCache(activeTenantId)

  return clone(updated)
}

// ---------------------------------------------------------------------------
// Notifications & Announcements
// ---------------------------------------------------------------------------
export async function getNotifications(): Promise<NotificationItem[]> {
  const { user, institutionId, activeRole } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  let dbRecipients: any[] = []
  try {
    dbRecipients = await prisma.notificationRecipient.findMany({
      where: {
        userId: user.id,
        notification: { institutionId: activeTenantId },
      },
      select: {
        id: true,
        isRead: true,
        notification: {
          select: {
            id: true,
            institutionId: true,
            title: true,
            message: true,
            category: true,
            audienceRole: true,
            createdAt: true,
          },
        },
      },
      orderBy: {
        id: "desc",
      },
      take: 80,
    })
  } catch (err) {
    console.warn("[getNotifications] DB query error:", err)
  }

  const [isSchool, visibleRecipients] = await Promise.all([
    isSchoolInstitutionId(activeTenantId),
    filterVisiblePlatformAnnouncements(
      dbRecipients.map((rec: any) => rec.notification ?? rec.notifications).filter(Boolean),
      activeTenantId,
    ),
  ])
  const visibleIds = new Set(visibleRecipients.map((notification) => notification.id))
  const liveNotifs: NotificationItem[] = dbRecipients.filter((rec: any) => {
    const notif = rec.notification ?? rec.notifications
    return (
      notif &&
      visibleIds.has(notif.id) &&
      !isTeacherBellExcludedNotification("TEACHER", notif, { isSchool }) &&
      doesNotificationMatchTeacherRole(activeRole || "teacher", notif, { isSchool })
    )
  }).map((rec: any) => {
    const notif = rec.notification ?? rec.notifications
    return {
      id: rec.id,
      institutionId: notif?.institutionId ?? activeTenantId,
      title: notif?.title ?? "Notification",
      message: notif?.message ?? "",
      category: mapNotificationCategory(notif?.category),
      createdAt: notif?.createdAt ? new Date(notif.createdAt).toISOString() : new Date().toISOString(),
      isRead: rec.isRead,
    }
  })

  return clone(liveNotifs)
}

export async function markNotificationRead(
  notificationId: string
): Promise<NotificationItem[]> {
  const { user, institutionId } = await resolveActiveTeacher()

  await Promise.all([
    prisma.notificationRecipient.updateMany({
      where: {
        id: notificationId,
        userId: user.id,
        notification: { institutionId },
      },
      data: { isRead: true, readAt: new Date() },
    }),
    invalidateTeacherLayoutCache(institutionId, user.id),
  ])

  return getNotifications()
}

export async function markAllNotificationsRead(): Promise<NotificationItem[]> {
  const { user, institutionId, activeRole } = await resolveActiveTeacher()

  const [isSchool, unreadRecipients] = await Promise.all([
    isSchoolInstitutionId(institutionId),
    prisma.notificationRecipient
      .findMany({
        where: {
          userId: user.id,
          isRead: false,
          notification: { institutionId },
        },
        select: {
          id: true,
          notification: {
            select: {
              category: true,
              audienceRole: true,
              title: true,
              message: true,
            },
          },
        },
        take: 200,
      })
      .catch(() => []),
  ])

  const targetIds = unreadRecipients
    .filter((r: any) => doesNotificationMatchTeacherRole(activeRole || "teacher", r.notification, { isSchool }))
    .map((r: any) => r.id)

  await Promise.all([
    targetIds.length > 0
      ? prisma.notificationRecipient.updateMany({
          where: {
            id: { in: targetIds },
            userId: user.id,
            notification: { institutionId },
          },
          data: { isRead: true, readAt: new Date() },
        })
      : Promise.resolve(),
    invalidateTeacherLayoutCache(institutionId, user.id),
  ])

  return getNotifications()
}

export async function getAnnouncements(): Promise<Announcement[]> {
  const { institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId

  let dbAnnouncements: any[] = []
  try {
    dbAnnouncements = await prisma.notification.findMany({
      where: {
        institutionId: activeTenantId,
        category: "ANNOUNCEMENT",
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
  } catch (err) {
    console.warn("[getAnnouncements] DB query error:", err)
    throw new Error("Failed to load announcements from database.")
  }

  dbAnnouncements = await filterVisiblePlatformAnnouncements(dbAnnouncements, activeTenantId)

  const liveAnn: Announcement[] = dbAnnouncements.map((n: any) => ({
    id: n.id,
    institutionId: n.institutionId,
    academicYearId: "ay_active",
    title: n.title,
    content: n.message,
    audience: "All Staff",
    authorName: "School Administration",
    authorRole: "Principal / Academic Office",
    publishedAt: n.createdAt.toISOString().slice(0, 10),
    isPinned: false,
    priority: "normal",
  }))

  return clone(liveAnn)
}

export async function createAnnouncement(
  input: CreateAnnouncementInput
): Promise<Announcement> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  // TSEC-20: Role authorization on announcements:
  // HoD/Admin can broadcast All Staff, Class Teachers, Department, and Class & Parents.
  // Class Teachers can broadcast Department circulars (to department staff & HoD) and targeted Class & Parents notices.
  if (input.audience === "All Staff" || input.audience === "Class Teachers") {
    requireTeacherRole(resolved, ["hod"], "createAnnouncement")
  } else if (input.audience === "Department") {
    requireTeacherRole(resolved, ["hod", "class_teacher"], "createAnnouncement")
  } else {
    requireTeacherRole(resolved, ["hod", "class_teacher"], "createAnnouncement")
    if (
      resolved.activeRole !== "hod" &&
      !resolved.isAdmin &&
      (!input.targetStudentIds || input.targetStudentIds.length === 0) &&
      (!input.targetClasses || input.targetClasses.length === 0)
    ) {
      throw new TeacherAuthError(
        "Class Teachers can only send targeted Parent Notices to their assigned homeroom students.",
        "FORBIDDEN",
        403
      )
    }
  }

  const id = crypto.randomUUID()
  const audienceRole =
    input.audience === "All Staff"
      ? "STAFF"
      : input.audience === "Parents"
      ? "PARENT"
      : input.audience === "Class & Parents"
      ? "ALL"
      : input.audience === "Class Teachers"
      ? "CLASS_TEACHER"
      : "TEACHER"

  const [activeAYId] = await Promise.all([
    resolveCurrentAcademicYearId(activeTenantId),
    prisma.notification.create({
      data: {
        id,
        institutionId: activeTenantId,
        title: input.title,
        message: input.content,
        category: "ANNOUNCEMENT",
        audienceRole,
        createdAt: new Date(),
      },
    }),
  ])

  // Resolve and fan out recipient rows asynchronously so UI responds immediately
  // Never add the authoring teacher to student/parent notice bell notifications.
  runInBackground("createAnnouncement:deliver", async () => {
    const recipientUserIds = new Set<string>()
    if (input.audience !== "Parents" && input.audience !== "Class & Parents") {
      recipientUserIds.add(user.id)
    }

    if (input.audience === "All Staff") {
      const staff = await prisma.user.findMany({
        where: {
          institutionId: activeTenantId,
          role: { in: ["TEACHER", "ADMIN", "STAFF"] },
        },
        select: { id: true },
      })
      for (const s of staff) {
        recipientUserIds.add(s.id)
      }
    } else if (input.audience === "Department") {
      const dept = resolved.department
      const [deptTeachers, hodUids] = await Promise.all([
        prisma.teachers.findMany({
          where: {
            institutionId: activeTenantId,
            ...(dept ? { department: { equals: dept, mode: "insensitive" } } : {}),
          },
          select: { userId: true },
        }),
        resolveHodRecipientUserIds(activeTenantId, dept).catch(() => []),
      ])
      for (const dt of deptTeachers) {
        if (dt.userId) recipientUserIds.add(dt.userId)
      }
      for (const uid of hodUids) {
        recipientUserIds.add(uid)
      }
    } else if (input.audience === "Class Teachers") {
      try {
        const classTeachers = isUuid(activeTenantId)
          ? await prisma.$queryRaw<any[]>`
              SELECT DISTINCT s."classTeacherStaffId" as raw_id
              FROM "Section" s
              WHERE s."institutionId" = ${activeTenantId}::uuid
                AND s."classTeacherStaffId" IS NOT NULL
            `
          : []
        const rawIds = classTeachers.map((ct: any) => ct.raw_id).filter(Boolean)
        if (rawIds.length > 0) {
          const teachers = await prisma.teachers.findMany({
            where: { id: { in: rawIds }, institutionId: activeTenantId },
            select: { userId: true },
          })
          for (const t of teachers) {
            if (t.userId) recipientUserIds.add(t.userId)
          }
        }
      } catch {}
    } else {
      if (input.targetStudentIds && input.targetStudentIds.length > 0) {
        const targetedStudents = await prisma.students.findMany({
          where: {
            institutionId: activeTenantId,
            id: { in: input.targetStudentIds },
          },
          select: {
            id: true,
            userId: true,
            guardianLinks: {
              where: {
                institutionId: activeTenantId,
                isVerified: true,
                canAccessPortal: true,
              },
              select: {
                guardianAccount: { select: { userId: true } },
              },
            },
          },
        })
        for (const st of targetedStudents) {
          if (st.userId) recipientUserIds.add(st.userId)
          if (st.guardianLinks) {
            for (const gl of st.guardianLinks) {
              if (gl.guardianAccount?.userId) recipientUserIds.add(gl.guardianAccount.userId)
            }
          }
        }
      } else {
        const dbStudents = await prisma.students.findMany({
          where: {
            institutionId: activeTenantId,
            status: "ACTIVE",
          },
          select: {
            id: true,
            userId: true,
            currentSemester: true,
            currentSection: true,
            guardianLinks: {
              where: {
                institutionId: activeTenantId,
                isVerified: true,
                canAccessPortal: true,
              },
              select: {
                guardianAccount: {
                  select: {
                    userId: true,
                  },
                },
              },
            },
          },
        })

        let eligibleStudents = dbStudents
        if (input.targetClasses && input.targetClasses.length > 0) {
          const parsedTargets = input.targetClasses.map((raw) => {
            const clean = String(raw || "").trim()
            const parsed = parseSectionId(clean)
            const hasExplicitSem =
              /(?:1st|first|\b1\b|class\s*10|2nd|ii\b|second|class\s*11|class\s*12|sem)/i.test(clean)
            const secMatch = clean.match(/(?:section|sec)\s*[-–\s]*([A-Za-z])$/i)
            return {
              semester: hasExplicitSem ? parsed.semester : null,
              section: secMatch ? secMatch[1].toUpperCase() : parsed.section,
              raw: clean.toLowerCase(),
            }
          })

          eligibleStudents = dbStudents.filter((s: any) => {
            const stSec = String(s.currentSection || "").toUpperCase()
            const stSem = Number(s.currentSemester ?? 1)
            return parsedTargets.some((t) => {
              if (t.semester !== null && t.section) {
                return t.semester === stSem && t.section === stSec
              }
              if (t.section) {
                return t.section === stSec
              }
              return stSec.length > 0 && t.raw === stSec.toLowerCase()
            })
          })
        }

        for (const st of eligibleStudents) {
          if (st.userId) recipientUserIds.add(st.userId)
          if (st.guardianLinks) {
            for (const gl of st.guardianLinks) {
              if (gl.guardianAccount?.userId) recipientUserIds.add(gl.guardianAccount.userId)
            }
          }
        }
      }
    }

    const recipientData = Array.from(recipientUserIds).map((uid) => ({
      id: crypto.randomUUID(),
      notificationId: id,
      userId: uid,
      isRead: false,
    }))
    if (recipientData.length > 0) {
      await prisma.notificationRecipient.createMany({
        data: recipientData,
        skipDuplicates: true,
      })
    }
  })

  await invalidateTeacherLayoutCache(activeTenantId)

  const dynamicAuthorRole =
    resolved.activeRole === "hod"
      ? `HoD (${resolved.department || "Department"})`
      : resolved.activeRole === "class_teacher"
      ? `Class Teacher (${resolved.homeroomClass || "Section"})`
      : "Teacher"

  const created: Announcement = {
    id,
    institutionId: activeTenantId,
    academicYearId: activeAYId,
    title: input.title,
    content: input.content,
    audience: input.audience,
    targetClasses: input.targetClasses,
    authorName: user.fullName || "Teacher",
    authorRole: dynamicAuthorRole,
    publishedAt: new Date().toISOString().slice(0, 10),
    isPinned: input.isPinned ?? false,
    priority: input.priority ?? "normal",
  }

  return clone(created)
}

// ---------------------------------------------------------------------------
// Phase 4 & 5: Department Faculty Load & HoD Oversight
// ---------------------------------------------------------------------------
export async function getDepartmentFacultyLoad(): Promise<
  DepartmentFacultyLoad[]
> {
  const { teacher, institutionId } = await resolveActiveTeacher()
  const activeTenantId = institutionId
  const loadKey = `${activeTenantId}|load|${(teacher.department || "").toLowerCase()}`
  const cachedLoad = deptFacultyCache.get(loadKey)
  if (cachedLoad && Date.now() - cachedLoad.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedLoad.data)
  }

  let deptTeachers: any[] = []
  try {
    deptTeachers = await prisma.teachers.findMany({
      where: {
        institutionId: activeTenantId,
        ...(teacher.department
          ? { department: { equals: teacher.department, mode: "insensitive" } }
          : {}),
      },
      select: {
        id: true,
        department: true,
        designation: true,
        user: { select: { fullName: true } },
        timetableSlots: {
          select: {
            subjectId: true,
            sectionId: true,
            semester: true,
            section: true,
            startTime: true,
            endTime: true,
            subject: { select: { name: true } },
          },
        },
      },
    })
  } catch (err) {
    console.warn("[getDepartmentFacultyLoad] DB query error:", err)
  }

  const allSubjectIds = Array.from(
    new Set(
      deptTeachers.flatMap((t: any) =>
        (t.timetableSlots ?? t.timetable_slots ?? []).map((s: any) => s.subjectId).filter(Boolean)
      )
    )
  ) as string[]

  const currentAY = await getScopedCurrentAcademicYear(activeTenantId)
  const attStartDate = currentAY?.startDate ?? new Date(Date.now() - 180 * 86400 * 1000)

  const [materialsBySub, attendanceGroups] =
    allSubjectIds.length > 0
      ? await Promise.all([
          prisma.lms_course_materials.groupBy({
            by: ["subjectId"],
            where: { institutionId: activeTenantId, subjectId: { in: allSubjectIds } },
            _count: { _all: true },
          }).catch(() => []),
          prisma.attendance_records.groupBy({
            by: ["subjectId", "status"],
            where: {
              institutionId: activeTenantId,
              subjectId: { in: allSubjectIds },
              date: { gte: attStartDate },
            },
            _count: { _all: true },
          }).catch(() => []),
        ])
      : [[], []]

  const matCountMap = new Map<string, number>()
  for (const row of materialsBySub as any[]) {
    matCountMap.set(row.subjectId, Number(row._count?._all ?? 0))
  }

  const attBySubject = new Map<string, { present: number; total: number }>()
  for (const grp of attendanceGroups as any[]) {
    if (!grp.subjectId) continue
    const st = String(grp.status || "").toUpperCase()
    if (st === "EXCUSED" || st === "MEDICAL") continue
    const count = Number(grp._count?._all ?? 0)
    if (count === 0) continue
    const agg = attBySubject.get(grp.subjectId) ?? { present: 0, total: 0 }
    agg.total += count
    if (st === "PRESENT" || st === "LATE" || st === "ON_DUTY") agg.present += count
    attBySubject.set(grp.subjectId, agg)
  }

  const result: DepartmentFacultyLoad[] = deptTeachers.map((t: any) => {
    const slots = t.timetableSlots ?? t.timetable_slots ?? []
    const subjectIds = Array.from(new Set(slots.map((s: any) => s.subjectId).filter(Boolean))) as string[]
    const subjectNames = Array.from(new Set(slots.map((s: any) => s.subject?.name).filter(Boolean))) as string[]
    const sectionKeys = new Set(
      slots.map((s: any) => s.sectionId || `${s.semester || 1}-${s.section || "A"}`)
    )
    const weeklyPeriods = slots.length
    const weeklyHours = computeWeeklyTeachingHours(slots)

    let totalMat = 0
    let attPresent = 0
    let attTotal = 0
    for (const sid of subjectIds) {
      totalMat += matCountMap.get(sid) ?? 0
      const a = attBySubject.get(sid)
      if (a) {
        attPresent += a.present
        attTotal += a.total
      }
    }

    const syllabusAveragePercent =
      subjectIds.length > 0
        ? Math.min(100, Math.round((totalMat / (subjectIds.length * 4)) * 100))
        : 0
    const attendanceAveragePercent =
      attTotal > 0 ? Number(((attPresent / attTotal) * 100).toFixed(1)) : null

    return {
      teacherId: t.id,
      fullName: t.user?.fullName || "Faculty Member",
      designation: t.designation || "Assistant Professor",
      subjects: subjectNames.length > 0 ? subjectNames : [t.department || "General"],
      sectionsCount: sectionKeys.size,
      weeklyHours,
      weeklyPeriods,
      syllabusAveragePercent,
      attendanceAveragePercent,
    }
  })

  setBoundedMap(deptFacultyCache, loadKey, { data: result, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return clone(result)
}

export async function updateInternalAssessmentStatus(
  assessmentId: string,
  status: ApprovalStatus,
  correctionNote?: string
): Promise<InternalAssessment> {
  const resolved = await resolveActiveTeacher()
  requireTeacherRole(resolved, ["hod"], "updateInternalAssessmentStatus")
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const ALLOWED_STATUSES: ApprovalStatus[] = ["draft", "submitted", "approved", "returned", "locked"]
  if (!ALLOWED_STATUSES.includes(status)) {
    throw new TeacherAuthError(`Invalid approval status: '${status}'.`, "BAD_REQUEST", 400)
  }

  const allAssessments = await getInternalAssessments({ institutionId: activeTenantId })
  const current = allAssessments.find((ia) => ia.id === assessmentId)
  if (!current) {
    throw new TeacherAuthError(`Internal assessment "${assessmentId}" not found in this institution.`, "NOT_FOUND", 404)
  }
  const canReviewTransition =
    (current.status === "submitted" && (status === "approved" || status === "returned")) ||
    (current.status === "approved" && status === "locked") ||
    (Boolean(current.correctionRequested) && ["approved", "locked"].includes(current.status) && status === "returned")
  if (!canReviewTransition) {
    throw new TeacherAuthError(`Cannot change assessment from ${current.status} to ${status}.`, "BAD_REQUEST", 400)
  }
  if (status === "returned" && !correctionNote?.trim()) {
    throw new TeacherAuthError("A return reason is required.", "BAD_REQUEST", 400)
  }

  const existingApr = await findIAApprovalRequest(prisma, activeTenantId, assessmentId, current.title, { subjectId: current.subjectId, sectionId: current.sectionId })
  let priorMeta: any = {}
  try {
    priorMeta = existingApr?.requestedDataJson ? JSON.parse(existingApr.requestedDataJson) : {}
  } catch {}
  const updatedMetaJson = JSON.stringify({
    ...priorMeta,
    assessmentId,
    canonicalId: assessmentId,
    subjectId: current.subjectId,
    title: current.title,
    sectionId: current.sectionId,
    status,
    correctionRequested: false,
    updatedAt: new Date().toISOString(),
  })

  await prisma.$transaction(async (tx: any) => {
    if (existingApr) {
      await tx.approval_requests.update({
        where: { id: existingApr.id },
        data: { status: status.toUpperCase(), adminRemarks: correctionNote, reviewedByUserId: user.id, reviewedAt: new Date(), requestedDataJson: updatedMetaJson },
      })
    } else {
      await tx.approval_requests.create({
        data: {
          id: `apr-ia-${assessmentId}`, institutionId: activeTenantId, userId: existingApr?.userId || user.id,
          requestType: "INTERNAL_ASSESSMENT", title: `IA: ${current.title}`, status: status.toUpperCase(),
          adminRemarks: correctionNote, reviewedByUserId: user.id, reviewedAt: new Date(),
          requestedDataJson: updatedMetaJson,
        },
      })
    }
    const action = status === "approved" ? "APPROVE_INTERNAL_ASSESSMENT" : status === "returned" ? "RETURN_INTERNAL_ASSESSMENT" : "LOCK_INTERNAL_ASSESSMENT"
    await tx.audit_logs.create({
      data: {
        id: crypto.randomUUID(), institutionId: activeTenantId, userId: user.id, actorUserId: user.id,
        action, entityType: "INTERNAL_ASSESSMENT", entityId: assessmentId,
        oldValuesJson: JSON.stringify({ status: current.status }),
        newValuesJson: JSON.stringify({ assessmentId, title: current.title, className: current.className, section: current.section, subjectName: current.subjectName, status, correctionNote, summary: `HoD changed status from ${current.status} to ${status}` }),
      },
    })
  })

  if (existingApr?.userId && existingApr.userId !== user.id) {
    runInBackground("updateInternalAssessmentStatus:notifyHod", () =>
      sendNotification({
        institutionId: activeTenantId,
        title: `IA ${status === "approved" ? "Approved" : status === "locked" ? "Locked" : "Returned"}: ${current.title}`,
        message: `HoD marked "${current.title}" (${current.subjectName}) as ${status.toUpperCase()}.${correctionNote ? ` Note: ${correctionNote}` : ""}`,
        category: "ACADEMIC",
        audienceRole: "TEACHER",
        recipientUserIds: [existingApr.userId],
      })
    )
  }

  if (status === "locked" && current.marks?.length > 0) {
    runInBackground("updateInternalAssessmentStatus:notifyStudents", () =>
      notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: current.marks.map((m) => m.studentId).filter(Boolean),
        title: `Internal Assessment Published: ${current.title}`,
        message: `Marks for "${current.title}" (${current.subjectName}) have been finalized and published.`,
        category: "ACADEMIC",
      })
    )
  }

  const updated: InternalAssessment = {
    ...current,
    status,
    correctionRequested: false,
    correctionNote:
      correctionNote !== undefined ? correctionNote : current.correctionNote,
    publishedToStudents:
      status === "locked" || status === "approved" ? true : false,
    marks: current.marks.map((m) => ({ ...m, status })),
  }
  clearCacheForInst(assessmentsCache, activeTenantId)
  await invalidateTeacherDashboardCache(activeTenantId)
  return clone(updated)
}

// ---------------------------------------------------------------------------
// Consolidated Single-Roundtrip Page Loaders (Eliminates client waterfalls)
// ---------------------------------------------------------------------------
export async function getLmsPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [materials, subjectAllocs] = await Promise.all([
      getLearningMaterials(),
      getSubjectAllocations(),
    ])
    const activity = await getTeacherActivityEvents("LMS_MATERIAL", materials.map((item) => ({
      id: item.id, title: item.title, className: item.className, section: item.section, subjectName: item.subjectName, createdAt: item.uploadedAt, status: item.isPublished ? "published" : "draft",
    })))
    return { materials, subjectAllocs, activity }
  })
}

async function getTeacherActivityEvents(
  entityType: "ASSIGNMENT" | "INTERNAL_ASSESSMENT" | "QUIZ" | "LMS_MATERIAL",
  records: Array<{ id: string; title: string; className: string; section: string; subjectName: string; createdAt?: string; status?: string }>
): Promise<TeacherActivityEvent[]> {
  if (records.length === 0) return []
  const resolved = await resolveActiveTeacher()
  const recordMap = new Map(records.map((record) => [record.id, record]))
  const auditRows = await prisma.audit_logs.findMany({
    where: {
      institutionId: resolved.institutionId,
      entityType,
      entityId: { in: records.map((record) => record.id) },
    },
    include: { actorUser: { select: { fullName: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  }).catch((err: unknown) => {
    console.warn(`[getTeacherActivityEvents:${entityType}] audit query error:`, err)
    return []
  })

  const seenRecordIds = new Set<string>()
  const events: TeacherActivityEvent[] = auditRows.map((row: any) => {
    seenRecordIds.add(row.entityId)
    const context = recordMap.get(row.entityId)
    let meta: any = {}
    try { meta = row.newValuesJson ? JSON.parse(row.newValuesJson) : {} } catch {}
    return {
      id: row.id,
      action: row.action,
      actorName: row.actorUser?.fullName || row.actorUser?.name || "Faculty",
      occurredAt: new Date(row.createdAt).toISOString(),
      className: meta.className || context?.className,
      section: meta.section || context?.section,
      subjectName: meta.subjectName || context?.subjectName,
      relatedRecord: meta.title || context?.title || row.entityId,
      summary: meta.summary || meta.status || undefined,
    }
  })

  // Fallback baseline activity for records created/seeded without audit_logs rows
  const missingRecords = records.filter((r) => !seenRecordIds.has(r.id))
  if (missingRecords.length > 0) {
    const metaType =
      entityType === "LMS_MATERIAL"
        ? "LMS_MATERIAL_META"
        : entityType === "QUIZ"
          ? "QUIZ_META"
          : entityType === "ASSIGNMENT"
            ? "ASSIGNMENT_META"
            : "INTERNAL_ASSESSMENT"
    const metaIds = missingRecords.map((r) =>
      entityType === "LMS_MATERIAL"
        ? `lms-meta-${r.id}`
        : entityType === "QUIZ"
          ? `qz-meta-${r.id}`
          : entityType === "ASSIGNMENT"
            ? `asg-meta-${r.id}`
            : `apr-ia-${r.id}`
    )
    const metaRows = await prisma.approval_requests.findMany({
      where: {
        institutionId: resolved.institutionId,
        requestType: metaType,
        id: { in: metaIds },
      },
      include: { user: { select: { fullName: true, name: true } } },
    }).catch(() => [])
    const metaByRecordId = new Map<string, any>()
    for (const mr of metaRows as any[]) {
      const recId = mr.id.replace(/^(lms-meta-|qz-meta-|asg-meta-|apr-ia-)/, "")
      metaByRecordId.set(recId, mr)
    }

    for (const rec of missingRecords) {
      const mr = metaByRecordId.get(rec.id)
      const occurredAt = mr?.createdAt
        ? new Date(mr.createdAt).toISOString()
        : rec.createdAt
          ? new Date(rec.createdAt).toISOString()
          : new Date().toISOString()
      const actorName = mr?.user?.fullName || mr?.user?.name || resolved.user.fullName || "Faculty"
      const isPublished = rec.status === "published" || rec.status === "approved"
      const action =
        entityType === "LMS_MATERIAL"
          ? (isPublished ? "PUBLISH_LMS_MATERIAL" : "CREATE_LMS_MATERIAL")
          : entityType === "QUIZ"
            ? (isPublished ? "PUBLISH_QUIZ" : "CREATE_QUIZ")
            : entityType === "ASSIGNMENT"
              ? (isPublished ? "PUBLISH_ASSIGNMENT" : "CREATE_ASSIGNMENT")
              : (isPublished ? "PUBLISH_INTERNAL_ASSESSMENT" : "CREATE_INTERNAL_ASSESSMENT")
      events.push({
        id: `baseline-${entityType.toLowerCase()}-${rec.id}`,
        action,
        actorName,
        occurredAt,
        className: rec.className,
        section: rec.section,
        subjectName: rec.subjectName,
        relatedRecord: rec.title,
        summary: isPublished ? "Published to students" : "Created in workspace",
      })
    }
  }
  if (entityType === "ASSIGNMENT") {
    const submissionRows = await prisma.assignmentSubmission.findMany({
      where: { institutionId: resolved.institutionId, assignmentId: { in: records.map((record) => record.id) }, status: { not: "PENDING" } },
      include: { student: { select: { fullName: true, firstName: true, lastName: true } }, assignment: { select: { dueDate: true } } },
      orderBy: { submittedAt: "desc" },
      take: 200,
    }).catch(() => [])
    for (const submission of submissionRows as any[]) {
      const record = recordMap.get(submission.assignmentId)
      const isLate = Boolean(submission.assignment?.dueDate && submission.submittedAt > submission.assignment.dueDate)
      const student = submission.student
      events.push({
        id: `submission-${submission.id}`,
        action: isLate ? "LATE_ASSIGNMENT_SUBMISSION" : "SUBMIT_ASSIGNMENT",
        actorName: student?.fullName || [student?.firstName, student?.lastName].filter(Boolean).join(" ") || "Student",
        occurredAt: new Date(submission.submittedAt).toISOString(),
        className: record?.className,
        section: record?.section,
        subjectName: record?.subjectName,
        relatedRecord: record?.title || submission.assignmentId,
        summary: submission.status === "GRADED" ? "Submission graded" : isLate ? "Submitted after due date" : "Submitted",
      })
    }
  }
  return events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 200)
}

export async function getAssignmentsPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [assignments, subjectAllocs] = await Promise.all([
      getAssignments(),
      getSubjectAllocations(),
    ])
    const activity = await getTeacherActivityEvents("ASSIGNMENT", assignments.map((item) => ({
      id: item.id, title: item.title, className: item.className, section: item.section, subjectName: item.subjectName, createdAt: item.dueDate, status: item.status,
    })))
    return { assignments, subjectAllocs, activity }
  })
}

export async function getQuizzesPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [quizzes, subjectAllocs] = await Promise.all([
      getQuizzes(),
      getSubjectAllocations(),
    ])
    const firstQuizId = quizzes[0]?.id ?? ""
    const [firstSubmissions, activity] = await Promise.all([
      firstQuizId ? getQuizSubmissions(firstQuizId) : Promise.resolve([]),
      getTeacherActivityEvents("QUIZ", quizzes.map((item) => ({
        id: item.id, title: item.title, className: item.className, section: item.section, subjectName: item.subjectName, createdAt: item.scheduledAt, status: item.status,
      }))),
    ])
    return { quizzes, subjectAllocs, firstQuizId, firstSubmissions, activity }
  })
}

export async function getAssessmentsPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [assessments, subjectAllocs] = await Promise.all([
      getInternalAssessments(),
      getSubjectAllocations(),
    ])
    const activity = await getTeacherActivityEvents("INTERNAL_ASSESSMENT", assessments.map((item) => ({
      id: item.id, title: item.title, className: item.className, section: item.section, subjectName: item.subjectName, createdAt: item.conductedDate, status: item.status,
    })))
    return { assessments, subjectAllocs, activity }
  })
}

export async function getTimetablePageData(slug?: string, selectedDay?: TimetableDay) {
  return runInTeacherScope(slug, async (resolved) => {
    const isHod = resolved.activeRole === "hod"
    const isSchool = await isSchoolInstitutionId(resolved.institutionId)
    const [slots, subjectAllocs, deptRes, currentAY] = await Promise.all([
      getTimetable(),
      getSubjectAllocations(),
      isHod ? getDepartmentTimetableAndAttendance(selectedDay).catch(() => null) : Promise.resolve(null),
      getScopedCurrentAcademicYear(resolved.institutionId).catch(() => null),
    ])
    const calendarConfig = isSchool
      ? await loadInstitutionCalendarExclusions(
          resolved.institutionId,
          currentAY?.id
        ).catch(() => ({ holidayDates: [], weekendDays: [], workingDays: [], holidayTitlesByDate: {} }))
      : { holidayDates: [], weekendDays: [], workingDays: [], holidayTitlesByDate: {} }
    let periods: Array<{ periodNumber: number; name: string; startTime: string; endTime: string; isBreak: boolean; type: string }> = []
    if (isSchool && isUuid(resolved.institutionId) && currentAY?.id && isUuid(currentAY.id)) {
      try {
        periods = await prisma.periodConfig.findMany({
          where: { institutionId: resolved.institutionId, academicYearId: currentAY.id, isActive: true },
          select: { periodNumber: true, name: true, startTime: true, endTime: true, isBreak: true, type: true },
          orderBy: { periodNumber: "asc" },
        })
      } catch (error) {
        console.warn("[getTimetablePageData] Period configuration is unavailable; showing stored teacher slots only:", error)
      }
    }
    return { slots, subjectAllocs, deptSchedules: deptRes?.schedules ?? [], periods, calendarConfig }
  })
}

export async function getClassesPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [classAllocs, subjectAllocs] = await Promise.all([
      getClassAllocations(),
      getSubjectAllocations(),
    ])
    const firstSectionId = classAllocs[0]?.sectionId ?? ""
    const firstRoster = firstSectionId ? await getSectionStudents(firstSectionId) : []
    return { classAllocs, subjectAllocs, firstSectionId, firstRoster }
  })
}

export async function getAttendancePageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [classes, subjects, tt, allSessions] = await Promise.all([
      getClassAllocations(),
      getSubjectAllocations(),
      getTimetable(),
      getAttendanceSessions({ take: 3000 }),
    ])
    const initialSectionId = classes[0]?.sectionId || ""
    const initialRoster = initialSectionId
      ? await getSectionStudents(initialSectionId)
      : []
    return { classes, subjects, tt, allSessions, initialRoster, initialSectionId }
  })
}

export async function getCommunicationPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [announcements, notifications, classes] = await Promise.all([
      getAnnouncements(),
      getNotifications(),
      getClassAllocations(),
    ])
    return { announcements, notifications, classes }
  })
}

export async function getMentoringPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [mentees, sessions] = await Promise.all([
      getMentees(),
      getMentoringSessions(),
    ])
    return { mentees, sessions }
  })
}

export async function getLogBookPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [entries, reviews, allocations] = await Promise.all([
      getLogBookEntries(),
      getStudentLogReviews(),
      getSubjectAllocations(),
    ])
    return { entries, reviews, allocations }
  })
}

export async function getResultsPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const entries = await getResultEntries()
    return { entries }
  })
}

export async function getProfilePageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [profile, tenantCtx] = await Promise.all([
      getTeacherProfile(),
      getInstitutionContext(slug),
    ])
    return { profile, institution: tenantCtx.institution }
  })
}

export async function getDutiesPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const campusDuties = await getCampusDuties()
    return { campusDuties }
  })
}

export async function getClassTeacherStudentsPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const students = await getSectionStudents()
    return { students }
  })
}

export async function getClassTeacherNoticesPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [roster, announcements] = await Promise.all([
      getSectionStudents().catch(() => []),
      getAnnouncements().catch(() => []),
    ])
    return { roster, announcements }
  })
}

export async function getClassTeacherLeavesPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const leaveRequests = await getStudentLeaveRequests()
    return { leaveRequests }
  })
}

export async function getHodIaApprovalsPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const assessments = await getInternalAssessments()
    const activity = await getTeacherActivityEvents("INTERNAL_ASSESSMENT", assessments.map((item) => ({
      id: item.id, title: item.title, className: item.className, section: item.section, subjectName: item.subjectName, createdAt: item.conductedDate, status: item.status,
    })))
    return { assessments, activity }
  })
}

export async function getHodFacultyLoadPageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const facultyLoad = await getDepartmentFacultyLoad()
    return { facultyLoad }
  })
}

export async function getHodFacultyAttendancePageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    return getDepartmentTimetableAndAttendance()
  })
}

/** Returns only the current authenticated teacher's attendance for today's school-local date. */
export async function getMyFacultyPresenceStatus(
  slug?: string
): Promise<TeacherOwnPresence> {
  return runInTeacherScope(slug, async (resolved) => {
    const date = getReportingDateString()
    const dateValue = new Date(`${date}T00:00:00.000Z`)
    const staffIdentity = [{ userId: resolved.user.id }]
    if (resolved.teacher.employeeId) {
      staffIdentity.push({ staffEmployeeId: resolved.teacher.employeeId } as any)
    }
    if (resolved.user.email) {
      staffIdentity.push({ email: resolved.user.email } as any)
    }
    let staff: { id: string } | null = null
    try {
      staff = await prisma.staff.findFirst({
        where: { institutionId: resolved.institutionId, OR: staffIdentity },
        select: { id: true },
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (!/public\.Staff|table .*Staff.*does not exist/i.test(msg)) {
        console.warn("[getMyFacultyPresenceStatus] Unable to resolve linked staff record:", error)
      }
    }

    if (staff) {
      let record: { status: string } | null = null
      try {
        record = await prisma.facultyAttendance.findFirst({
          where: {
            institutionId: resolved.institutionId,
            staffId: staff.id,
            date: dateValue,
          },
          select: { status: true },
        })
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        if (!/public\.FacultyAttendance|table .*FacultyAttendance.*does not exist/i.test(msg)) {
          console.warn("[getMyFacultyPresenceStatus] FacultyAttendance read failed; checking the HOD register:", error)
        }
      }

      if (record?.status) {
        const status = String(record.status).toLowerCase()
        if (["present", "absent", "on_leave", "half_day", "late"].includes(status)) {
          return { status: status as TeacherOwnPresence["status"], date, timeZone: FEE_REPORTING_TIMEZONE }
        }
      }
    }

    // The current HOD register persists manual entries in approved requests.
    // Match only this session's Teacher ID and never return directory data.
    const requests = await prisma.approval_requests.findMany({
      where: {
        institutionId: resolved.institutionId,
        requestType: "FACULTY_ATTENDANCE",
        status: "APPROVED",
      },
      select: { requestedDataJson: true },
      orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
      take: 200,
    })
    for (const request of requests) {
      try {
        const data = request.requestedDataJson ? JSON.parse(request.requestedDataJson) : null
        if (data?.date !== date || !Array.isArray(data.entries)) continue
        const ownEntry = data.entries.find((entry: any) => entry?.teacherId === resolved.teacher.id)
        const status = String(ownEntry?.status ?? "").toLowerCase()
        if (["present", "absent", "on_leave", "half_day", "late"].includes(status)) {
          return { status: status as TeacherOwnPresence["status"], date, timeZone: FEE_REPORTING_TIMEZONE }
        }
      } catch {
        // Ignore malformed legacy requests and keep searching today's entries.
      }
    }

    // Display-only default: a logged-in teacher shows Present unless explicitly marked
    // Absent / On Leave / Half Day / Late in official faculty attendance records.
    return { status: "present", date, timeZone: FEE_REPORTING_TIMEZONE }
  })
}

export async function getLeavePageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [teacherLeaves, substitutes] = await Promise.all([
      getTeacherLeaveRequests("mine"),
      getDepartmentSubstitutes(),
    ])
    return { teacherLeaves, studentLeaves: [] as StudentLeaveRequest[], substitutes }
  })
}

export async function getHodLeavePageData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [allLeaves, facultyLoad, substitutes] = await Promise.all([
      getTeacherLeaveRequests("department"),
      getDepartmentFacultyLoad(),
      getDepartmentSubstitutes(),
    ])
    return { allLeaves, facultyLoad, substitutes }
  })
}

export async function getHodDashboardData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [facultyLoad, assessments, allLeaves, sectionRes, logbookEntries] = await Promise.all([
      getDepartmentFacultyLoad(),
      getInternalAssessments(),
      getTeacherLeaveRequests("department"),
      getHodSectionResultApprovalsPageData(slug).catch(() => ({ compilations: [] })),
      getHodLogBookEntries(slug).catch(() => []),
    ])
    return {
      facultyLoad,
      assessments,
      allLeaves,
      sectionResults: sectionRes.compilations,
      logbookEntries,
    }
  })
}

export async function getClassTeacherDashboardData(slug?: string) {
  return runInTeacherScope(slug, async () => {
    const [students, leaveRequests, sectionResData] = await Promise.all([
      getSectionStudents(),
      getStudentLeaveRequests(),
      getSectionResultsWorkspaceData(slug).catch(() => null),
    ])
    return {
      students,
      leaveRequests,
      sectionResultSummary: sectionResData?.compilation
        ? {
            examName: sectionResData.compilation.examName,
            status: sectionResData.compilation.status,
            subjectsReadyCount: sectionResData.compilation.summary.subjectsReadyCount,
            totalSubjectsCount: sectionResData.compilation.summary.totalSubjectsCount,
            passRate: sectionResData.compilation.summary.passRate,
            classAveragePercent: sectionResData.compilation.summary.classAveragePercent,
          }
        : null,
    }
  })
}

// ---------------------------------------------------------------------------
// Part 2: Section Standing Tags (CT -> Student Profile & Parent Dashboard)
// ---------------------------------------------------------------------------
export async function getSectionStandingTags(): Promise<
  Record<string, StudentStandingEntry>
> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId

  const rows = await prisma.approval_requests.findMany({
    where: {
      institutionId: activeTenantId,
      requestType: "SECTION_STANDING",
    },
    select: { requestedDataJson: true, createdAt: true },
  })

  const map: Record<string, StudentStandingEntry> = {}
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.requestedDataJson)
      if (parsed?.studentId && parsed?.standing) {
        map[parsed.studentId] = {
          studentId: parsed.studentId,
          standing: parsed.standing as StandingTag,
          remark: parsed.remark || undefined,
          sectionName: parsed.sectionName || undefined,
          updatedBy: parsed.updatedBy || undefined,
          updatedAt: parsed.updatedAt || row.createdAt?.toISOString().slice(0, 10),
        }
      }
    } catch {}
  }

  return clone(map)
}

export async function saveSectionStandingTags(input: {
  sectionName?: string
  entries: Array<{ studentId: string; standing: StandingTag; remark?: string }>
}): Promise<Record<string, StudentStandingEntry>> {
  const resolved = await resolveActiveTeacher()
  requireTeacherRole(resolved, ["class_teacher", "hod"], "saveSectionStandingTags")
  const activeTenantId = resolved.institutionId
  const { user } = resolved
  const nowIso = new Date().toISOString().slice(0, 10)
  const nowDate = new Date()

  const studentIds = input.entries.map((e) => e.studentId).filter(Boolean)
  const [validStudents, existingTags] = await Promise.all([
    studentIds.length > 0
      ? prisma.students.findMany({
          where: { institutionId: activeTenantId, id: { in: studentIds } },
          select: { id: true },
        })
      : Promise.resolve([]),
    getSectionStandingTags(),
  ])
  const validSet = new Set(validStudents.map((s: any) => s.id))

  const standingIds = input.entries
    .filter((e) => validSet.has(e.studentId))
    .map((e) => `apr-standing-${e.studentId}`)

  const existingAprRows =
    standingIds.length > 0
      ? await prisma.approval_requests.findMany({
          where: { id: { in: standingIds } },
          select: { id: true },
        })
      : []
  const existingAprSet = new Set(existingAprRows.map((r: any) => r.id))

  const alertStudentIds: string[] = []
  const toCreate: any[] = []
  const toUpdate: Array<{ id: string; title: string; requestedDataJson: string }> = []
  const mergedMap: Record<string, StudentStandingEntry> = { ...existingTags }

  for (const entry of input.entries) {
    if (!validSet.has(entry.studentId)) continue
    const prev = existingTags[entry.studentId]
    const payload: StudentStandingEntry = {
      studentId: entry.studentId,
      standing: entry.standing,
      remark: entry.remark?.trim() || undefined,
      sectionName: input.sectionName,
      updatedBy: user.fullName || "Class Teacher",
      updatedAt: nowIso,
    }
    mergedMap[entry.studentId] = payload

    const aprId = `apr-standing-${entry.studentId}`
    const requestedDataJson = JSON.stringify(payload)
    if (existingAprSet.has(aprId)) {
      toUpdate.push({
        id: aprId,
        title: `Standing: ${entry.standing}`,
        requestedDataJson,
      })
    } else {
      toCreate.push({
        id: aprId,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "SECTION_STANDING",
        title: `Standing: ${entry.standing}`,
        status: "ACTIVE",
        reviewedByUserId: user.id,
        reviewedAt: nowDate,
        requestedDataJson,
      })
    }

    if (
      (entry.standing === "Parent Meeting" || entry.standing === "Remedial Support") &&
      prev?.standing !== entry.standing
    ) {
      alertStudentIds.push(entry.studentId)
    }
  }

  await prisma.$transaction(async (tx: any) => {
    const ops: Promise<any>[] = []
    if (toCreate.length > 0) {
      ops.push(tx.approval_requests.createMany({ data: toCreate, skipDuplicates: true }))
    }
    for (const u of toUpdate) {
      ops.push(
        tx.approval_requests.update({
          where: { id: u.id },
          data: {
            status: "ACTIVE",
            title: u.title,
            reviewedByUserId: user.id,
            reviewedAt: nowDate,
            requestedDataJson: u.requestedDataJson,
          },
        })
      )
    }
    await Promise.all(ops)
  })

  if (alertStudentIds.length > 0) {
    runInBackground("saveSectionStandingTags:notify", () =>
      notifyStudentAndParents({
        institutionId: activeTenantId,
        studentIds: alertStudentIds,
        title: "Academic Standing Update from Class Teacher",
        message: `Your Class Teacher updated your term standing review in ${input.sectionName || "Homeroom"}. Please check Student/Parent Dashboard for action items.`,
        category: "ACADEMIC",
      })
    )
  }

  clearCacheForInst(sectionRosterCache, activeTenantId)
  return clone(mergedMap)
}

// ---------------------------------------------------------------------------
// Part 2: HoD Department Faculty Timetable (with Live Period) & Attendance
// ---------------------------------------------------------------------------
export async function getDepartmentTimetableAndAttendance(
  selectedDay?: TimetableDay
): Promise<{
  schedules: DepartmentFacultySchedule[]
  attendance: FacultyAttendanceEntry[]
  todayDate: string
  activeDay: TimetableDay
}> {
  const resolved = await resolveActiveTeacher()
  const activeTenantId = resolved.institutionId
  const { teacher } = resolved

  const { day: realTodayDay, minutes: nowMinutes } = getReportingDayAndMinutes()
  const activeDay = selectedDay || realTodayDay
  const activeDayUpper = activeDay.toUpperCase()
  const todayIso = getReportingDateString()

  const ttAttKey = `${activeTenantId}|att|${(teacher.department || "").toLowerCase()}|${activeDay}|${todayIso}`
  const cachedTtAtt = deptFacultyCache.get(ttAttKey)
  if (cachedTtAtt && Date.now() - cachedTtAtt.timestamp < SERVICE_CACHE_TTL_MS) {
    return clone(cachedTtAtt.data)
  }

  const isViewingToday = activeDay === realTodayDay

  const ninetyDaysAgo = new Date(Date.now() - 90 * 86400 * 1000)
  const [deptTeachers, controlRequests, staffRows] = await Promise.all([
    prisma.teachers.findMany({
      where: {
        institutionId: activeTenantId,
        ...(teacher.department
          ? { department: { equals: teacher.department, mode: "insensitive" } }
          : {}),
      },
      select: {
        id: true,
        userId: true,
        employeeId: true,
        department: true,
        designation: true,
        user: { select: { fullName: true } },
        timetableSlots: {
          select: {
            id: true,
            dayOfWeek: true,
            startTime: true,
            endTime: true,
            semester: true,
            section: true,
            roomNumber: true,
            subject: {
              select: {
                code: true,
                name: true,
                course: { select: { name: true } },
              },
            },
          },
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        },
      },
    }),
    prisma.approval_requests.findMany({
      where: {
        institutionId: activeTenantId,
        requestType: { in: ["TEACHER_LEAVE", "TIMETABLE_SUBSTITUTION", "FACULTY_ATTENDANCE"] },
        status: { in: ["APPROVED", "ACTIVE"] },
        createdAt: { gte: ninetyDaysAgo },
      },
      select: { id: true, requestType: true, status: true, requestedDataJson: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.staff.findMany({
      where: { institutionId: activeTenantId },
      select: { id: true, userId: true, staffEmployeeId: true },
    }).catch(() => []),
  ])

  const staffIdByTeacherId = new Map<string, string>()
  for (const t of deptTeachers as any[]) {
    const match = (staffRows as any[]).find(
      (s) => (t.userId && s.userId === t.userId) || (t.employeeId && s.staffEmployeeId === t.employeeId)
    )
    if (match?.id) staffIdByTeacherId.set(t.id, match.id)
  }
  const linkedStaffIds = Array.from(new Set(staffIdByTeacherId.values()))
  const staffSlots = linkedStaffIds.length > 0
    ? await prisma.timetable_slots.findMany({
        where: { institutionId: activeTenantId, staffId: { in: linkedStaffIds } },
        select: {
          id: true,
          staffId: true,
          dayOfWeek: true,
          startTime: true,
          endTime: true,
          semester: true,
          section: true,
          roomNumber: true,
          subject: {
            select: {
              code: true,
              name: true,
              course: { select: { name: true } },
            },
          },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      }).catch(() => [])
    : []

  const approvedLeaveByTeacher = new Map<string, string>()
  const subByAbsentTeacher = new Map<string, { name: string; coveredDays: Set<TimetableDay> | null }>()
  const manualAttendanceByTeacher = new Map<
    string,
    { status: FacultyAttendanceStatus; remarks?: string }
  >()

  for (const req of controlRequests) {
    try {
      const meta = req.requestedDataJson ? JSON.parse(req.requestedDataJson) : null
      if (!meta) continue

      if (
        req.requestType === "TEACHER_LEAVE" &&
        String(req.status).toUpperCase() === "APPROVED" &&
        meta.teacherId &&
        (!meta.fromDate || todayIso >= meta.fromDate) &&
        (!meta.toDate || todayIso <= meta.toDate)
      ) {
        approvedLeaveByTeacher.set(meta.teacherId, meta.leaveType || "Approved Leave")
      } else if (
        req.requestType === "TIMETABLE_SUBSTITUTION" &&
        String(req.status).toUpperCase() === "ACTIVE" &&
        meta.absentTeacherId &&
        meta.substituteTeacherName &&
        (!meta.fromDate || todayIso >= meta.fromDate) &&
        (!meta.toDate || todayIso <= meta.toDate)
      ) {
        subByAbsentTeacher.set(meta.absentTeacherId, {
          name: meta.substituteTeacherName,
          coveredDays: getDayNamesInDateRange(meta.fromDate, meta.toDate),
        })
      } else if (
        req.requestType === "FACULTY_ATTENDANCE" &&
        meta.date === todayIso &&
        Array.isArray(meta.entries)
      ) {
        for (const e of meta.entries) {
          if (e?.teacherId && e?.status && !manualAttendanceByTeacher.has(e.teacherId)) {
            manualAttendanceByTeacher.set(e.teacherId, {
              status: e.status,
              remarks: e.remarks,
            })
          }
        }
      }
    } catch {}
  }

  const PERIOD_START_MAP: Record<string, number> = {
    "08:00": 1,
    "08:30": 1,
    "09:00": 2,
    "09:15": 2,
    "10:00": 3,
    "10:15": 3,
    "11:00": 4,
    "11:45": 5,
    "12:00": 5,
    "13:15": 6,
    "14:00": 7,
  }

  const schedules: DepartmentFacultySchedule[] = []
  const attendance: FacultyAttendanceEntry[] = []

  for (const t of deptTeachers as any[]) {
    const teacherDirectSlots = t.timetableSlots ?? t.timetable_slots ?? []
    const linkedStaffId = staffIdByTeacherId.get(t.id)
    const extraStaffSlots = linkedStaffId
      ? (staffSlots as any[]).filter((s) => s.staffId === linkedStaffId)
      : []
    const seenSlotIds = new Set<string>()
    const allSlots = [...teacherDirectSlots, ...extraStaffSlots].filter((s) => {
      if (seenSlotIds.has(s.id)) return false
      seenSlotIds.add(s.id)
      return true
    })
    const dayRawSlots = allSlots.filter(
      (s: any) => String(s.dayOfWeek || "").toUpperCase() === activeDayUpper
    )
    const subInfo = subByAbsentTeacher.get(t.id)
    const substituteAppliesToday = Boolean(
      subInfo && (!subInfo.coveredDays || subInfo.coveredDays.has(activeDay))
    )
    const substituteName = substituteAppliesToday ? subInfo?.name : undefined
    const leaveReason = approvedLeaveByTeacher.get(t.id)
    const manualAtt = manualAttendanceByTeacher.get(t.id)

    const mappedDaySlots: FacultyTimetableEntry[] = dayRawSlots.map((s: any, idx: number) => {
      const stMins = parseTimeToMinutes(s.startTime)
      const enMins = parseTimeToMinutes(s.endTime)
      const isCurrentPeriod =
        isViewingToday &&
        stMins !== null &&
        enMins !== null &&
        nowMinutes >= stMins &&
        nowMinutes <= enMins

      const hhmm = String(s.startTime || "").slice(0, 5)
      const periodNum = PERIOD_START_MAP[hhmm] ?? idx + 1
      const fallbackClass = formatSectionIdentifiers(Number(s.semester ?? 1), String(s.section || "A")).className

      return {
        slotId: s.id,
        day: activeDay,
        period: periodNum,
        startTime: s.startTime,
        endTime: s.endTime,
        subjectCode: s.subject?.code || "SUB",
        subjectName: s.subject?.name || "Subject",
        className: s.subject?.course?.name || fallbackClass,
        section: s.section || "A",
        roomNumber: s.roomNumber || "Room",
        isCurrentPeriod,
        isSubstituted: Boolean(substituteName),
        substituteTeacherName: substituteName,
      }
    })

    const currentSlot = mappedDaySlots.find((s) => s.isCurrentPeriod) ?? null
    const facultyAttLabel: DepartmentFacultySchedule["attendanceStatus"] = substituteName
      ? "Substituted"
      : leaveReason || manualAtt?.status === "on_leave"
        ? "On Leave"
        : manualAtt?.status === "absent"
          ? "On Leave"
          : mappedDaySlots.length === 0 && !manualAtt
            ? "No Class"
            : "Present"

    schedules.push({
      teacherId: t.id,
      fullName: t.user?.fullName || "Faculty Member",
      designation: t.designation || "Faculty",
      todaySlots: mappedDaySlots,
      currentSlot,
      weeklyPeriods: allSlots.length,
      weeklyHours: computeWeeklyTeachingHours(allSlots),
      attendanceStatus: facultyAttLabel,
      leaveReason,
    })

    const resolvedAttStatus: FacultyAttendanceStatus =
      manualAtt?.status ??
      (leaveReason || substituteName ? "on_leave" : "present")

    attendance.push({
      teacherId: t.id,
      fullName: t.user?.fullName || "Faculty Member",
      designation: t.designation || "Faculty",
      department: t.department || teacher.department || "Department",
      date: todayIso,
      status: resolvedAttStatus,
      scheduledPeriodsToday: mappedDaySlots.length,
      coveredBy: substituteName,
      remarks: manualAtt?.remarks ?? leaveReason,
    })
  }

  const payload = {
    schedules,
    attendance,
    todayDate: todayIso,
    activeDay,
  }
  setBoundedMap(deptFacultyCache, ttAttKey, { data: payload, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= SERVICE_CACHE_TTL_MS)
  return clone(payload)
}

export async function saveFacultyAttendance(
  entries: Array<{ teacherId: string; status: FacultyAttendanceStatus; remarks?: string }>,
  date?: string
): Promise<FacultyAttendanceEntry[]> {
  const resolved = await resolveActiveTeacher()
  requireTeacherRole(resolved, ["hod"], "saveFacultyAttendance")
  const activeTenantId = resolved.institutionId
  const { user, department } = resolved
  const targetDate = date || getReportingDateString()
  const deptKey = (department || "department")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "department"

  const reqId = `apr-fatt-${activeTenantId}-${targetDate}-${deptKey}`
  await prisma.approval_requests.upsert({
    where: { id: reqId },
    update: {
      status: "APPROVED",
      reviewedByUserId: user.id,
      reviewedAt: new Date(),
      requestedDataJson: JSON.stringify({
        date: targetDate,
        department: department || "Department",
        markedBy: user.fullName || "HoD",
        entries,
      }),
    },
    create: {
      id: reqId,
      institutionId: activeTenantId,
      userId: user.id,
      requestType: "FACULTY_ATTENDANCE",
      title: `Faculty Attendance: ${department || "Department"} (${targetDate})`,
      status: "APPROVED",
      reviewedByUserId: user.id,
      reviewedAt: new Date(),
      requestedDataJson: JSON.stringify({
        date: targetDate,
        department: department || "Department",
        markedBy: user.fullName || "HoD",
        entries,
      }),
    },
  })

  clearCacheForInst(deptFacultyCache, activeTenantId)
  const updated = await getDepartmentTimetableAndAttendance()
  return updated.attendance
}

// ---------------------------------------------------------------------------
// Part 3: Section-Level Results Compilation, HoD Approval & Report Card Publish
// ---------------------------------------------------------------------------

async function resolveSectionScopeForTeacher(
  resolved: ResolvedTeacher,
  sectionIdOverride?: string
): Promise<{
  semester: number
  section: string
  classId: string
  className: string
  sectionId: string
}> {
  const activeTenantId = resolved.institutionId

  const hydrateScope = async (semester: number, section: string) => {
    const fmt = formatSectionIdentifiers(semester, section)
    const realClassName = await resolveDbClassNameForSection(
      activeTenantId,
      semester,
      fmt.cleanSection,
      fmt.className
    )
    return {
      semester,
      section: fmt.cleanSection,
      classId: fmt.classId,
      className: realClassName,
      sectionId: fmt.sectionId,
    }
  }

  if (sectionIdOverride) {
    const allowed = await checkTeacherSectionAllocation(resolved, sectionIdOverride)
    if (!allowed) {
      throw new TeacherAuthError(
        "Forbidden: You are not assigned to this homeroom section.",
        "FORBIDDEN",
        403
      )
    }
    const parsed = parseSectionId(sectionIdOverride)
    return hydrateScope(parsed.semester, parsed.section)
  }

  if (resolved.homeroomClass) {
    const parsed = parseSectionId(resolved.homeroomClass)
    return hydrateScope(parsed.semester, parsed.section)
  }

  if (isUuid(activeTenantId) && isUuid(resolved.teacher.id)) {
    try {
      const secRecord: any = await prisma.$queryRaw`
        SELECT s.id, s.name, c.semester, c.name as class_name
        FROM "Section" s
        LEFT JOIN "Class" c ON c.id = s."classId"
        WHERE s."institutionId" = ${activeTenantId}::uuid
          AND s."classTeacherStaffId" = ${resolved.teacher.id}::uuid
        LIMIT 1
      `
      if (secRecord && secRecord.length > 0) {
        const sem = Number(secRecord[0].semester ?? 1)
        const fmt = formatSectionIdentifiers(sem, String(secRecord[0].name || "A"))
        return {
          semester: sem,
          section: fmt.cleanSection,
          classId: fmt.classId,
          className: secRecord[0].class_name || fmt.className,
          sectionId: fmt.sectionId,
        }
      }
    } catch {}
  }

  const slots = await getScopedTeacherSlots(resolved.teacher.id, activeTenantId).catch(() => [])
  if (slots.length > 0) {
    const sem = Number(slots[0].semester ?? 1)
    return hydrateScope(sem, String(slots[0].section || "A"))
  }

  const firstStudent = await prisma.students
    .findFirst({
      where: { institutionId: activeTenantId, status: "ACTIVE" },
      orderBy: [{ currentSemester: "asc" }, { currentSection: "asc" }],
      select: { currentSemester: true, currentSection: true },
    })
    .catch(() => null)

  const fallbackSem = Number(firstStudent?.currentSemester ?? 1)
  return hydrateScope(fallbackSem, String(firstStudent?.currentSection || "A"))
}

async function buildSectionResultCompilation(params: {
  institutionId: string
  examSchedule: any
  semester: number
  section: string
  classId: string
  className: string
  sectionId: string
  academicYearName: string
}): Promise<SectionResultCompilation> {
  const { institutionId, examSchedule, semester, section, classId, className, sectionId, academicYearName } =
    params
  const cleanSection = String(section || "A").trim().toUpperCase()
  const key = makeSectionResultKey(examSchedule.id, semester, cleanSection)
  const aprId = deterministicApprovalUuid("apr-sec-res", key)

  const currentAY = await getScopedCurrentAcademicYear(institutionId)
  const prismaAttendance = (prisma as any).attendance_records ?? (prisma as any).attendanceRecord

  const [
    students,
    timetableSlots,
    semesterSubjects,
    examSlots,
    examResults,
    aprRequests,
    standingReqs,
    dbAuditLogs,
  ] = await Promise.all([
    prisma.students.findMany({
      where: {
        institutionId,
        currentSemester: semester,
        currentSection: { equals: cleanSection, mode: "insensitive" },
        status: "ACTIVE",
      },
      select: {
        id: true,
        rollNumber: true,
        admissionNumber: true,
        firstName: true,
        lastName: true,
      },
      orderBy: { rollNumber: "asc" },
    }),
    prisma.timetable_slots.findMany({
      where: {
        institutionId,
        semester,
        section: { equals: cleanSection, mode: "insensitive" },
      },
      include: {
        subject: { select: { id: true, code: true, name: true, credits: true } },
        teacher: { include: { user: { select: { fullName: true } } } },
      },
    }),
    prisma.subjects.findMany({
      where: { institutionId, semester },
      select: { id: true, code: true, name: true, credits: true },
      orderBy: { code: "asc" },
      take: 30,
    }),
    prisma.exam_slots.findMany({
      where: { examScheduleId: examSchedule.id },
      select: { subjectCode: true, subjectName: true },
    }),
    prisma.exam_results.findMany({
      where: {
        institutionId,
        examScheduleId: examSchedule.id,
        student: {
          currentSemester: semester,
          currentSection: { equals: cleanSection, mode: "insensitive" },
        },
      },
      include: {
        subject: { select: { id: true, code: true, name: true, credits: true } },
      },
    }),
    prisma.approval_requests.findMany({
      where: {
        institutionId,
        requestType: { in: ["RESULT_MODERATION", "RESULT_PUBLICATION", "SECTION_RESULT"] },
      },
      orderBy: { createdAt: "desc" },
      take: 400,
    }),
    prisma.approval_requests.findMany({
      where: {
        institutionId,
        requestType: "SECTION_STANDING",
      },
      select: { requestedDataJson: true },
      take: 500,
    }),
    prisma.audit_logs.findMany({
      where: {
        institutionId,
        entityType: "SECTION_RESULT",
        entityId: key,
      },
      include: {
        actorUser: { select: { fullName: true, name: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }).catch(() => []),
  ])

  const studentIds = students.map((s: any) => s.id)
  const attendanceRecords =
    studentIds.length > 0
      ? await prismaAttendance
          .findMany({
            where: {
              institutionId,
              studentId: { in: studentIds },
              date: { gte: currentAY.startDate },
            },
            select: { studentId: true, status: true, date: true, subjectId: true, periodNumber: true },
          })
          .catch(() => [])
      : []

  // Discover all subjects belonging to this section
  const subjectMap = new Map<
    string,
    { id: string; code: string | null; name: string; credits: number; teacherName?: string }
  >()

  for (const sl of timetableSlots as any[]) {
    const sub = sl.subject ?? sl.subjects
    if (!sub?.id) continue
    const tName = sl.teacher?.user?.fullName || sl.teacher?.users?.fullName
    if (!subjectMap.has(sub.id)) {
      subjectMap.set(sub.id, {
        id: sub.id,
        code: sub.code,
        name: sub.name,
        credits: Number(sub.credits || 4),
        teacherName: tName || "Subject Faculty",
      })
    } else if (tName && subjectMap.get(sub.id)!.teacherName === "Subject Faculty") {
      subjectMap.get(sub.id)!.teacherName = tName
    }
  }

  for (const sub of semesterSubjects as any[]) {
    if (!subjectMap.has(sub.id)) {
      subjectMap.set(sub.id, {
        id: sub.id,
        code: sub.code,
        name: sub.name,
        credits: Number(sub.credits || 4),
        teacherName: "Subject Faculty",
      })
    }
  }

  for (const er of examResults as any[]) {
    const sub = er.subject ?? er.subjects
    if (sub?.id && !subjectMap.has(sub.id)) {
      subjectMap.set(sub.id, {
        id: sub.id,
        code: sub.code,
        name: sub.name,
        credits: Number(sub.credits || 4),
        teacherName: "Subject Faculty",
      })
    }
  }

  // Also match ExamSlot codes/names against institution subjects if timetable/semester subjects missed any
  if ((examSlots as any[]).length > 0) {
    const allInstSubjs = await prisma.subjects
      .findMany({
        where: { institutionId },
        select: { id: true, code: true, name: true, credits: true },
      })
      .catch(() => [])
    for (const slot of examSlots as any[]) {
      const matched = (allInstSubjs as any[]).find(
        (s) =>
          (slot.subjectCode && s.code && s.code.toLowerCase() === slot.subjectCode.toLowerCase()) ||
          (slot.subjectName && s.name && s.name.toLowerCase() === slot.subjectName.toLowerCase())
      )
      if (matched && !subjectMap.has(matched.id)) {
        subjectMap.set(matched.id, {
          id: matched.id,
          code: matched.code,
          name: matched.name,
          credits: Number(matched.credits || 4),
          teacherName: "Subject Faculty",
        })
      }
    }
  }

  const modMap = new Map<string, any>()
  const pubMap = new Map<string, any>()
  let savedSectionMeta: any = null

  for (const apr of aprRequests as any[]) {
    try {
      const parsed = JSON.parse(apr.requestedDataJson || "{}")
      if (apr.requestType === "SECTION_RESULT") {
        if (
          apr.id === aprId ||
          parsed.key === key ||
          (parsed.examScheduleId === examSchedule.id &&
            Number(parsed.semester) === semester &&
            String(parsed.section || "").toUpperCase() === cleanSection)
        ) {
          if (!savedSectionMeta) {
            savedSectionMeta = {
              ...parsed,
              dbStatus: apr.status,
              reviewedAt: apr.reviewedAt?.toISOString() || parsed.reviewedAt,
              hodRemarks: apr.adminRemarks || parsed.hodRemarks,
            }
          }
        }
        continue
      }
      const entryKey = parsed.resultEntryId || apr.id.replace(/^apr-(res|pub)-/, "")
      const ts = String(parsed.updatedAt || apr.reviewedAt || apr.createdAt || "")
      if (apr.requestType === "RESULT_MODERATION") {
        const prev = modMap.get(entryKey)
        if (!prev || ts >= String(prev._ts || "")) {
          modMap.set(entryKey, { ...parsed, dbStatus: apr.status, _ts: ts })
        }
      } else if (apr.requestType === "RESULT_PUBLICATION") {
        const prev = pubMap.get(entryKey)
        if (!prev || ts >= String(prev._ts || "")) {
          pubMap.set(entryKey, { ...parsed, dbStatus: apr.status, _ts: ts })
        }
      }
    } catch {}
  }

  const standingMap = new Map<string, { standing: StandingTag; remark?: string }>()
  for (const sr of standingReqs as any[]) {
    try {
      const meta = JSON.parse(sr.requestedDataJson || "{}")
      if (meta?.studentId && meta?.standing) {
        standingMap.set(meta.studentId, {
          standing: meta.standing as StandingTag,
          remark: meta.remark || undefined,
        })
      }
    } catch {}
  }

  const subjectsList = Array.from(subjectMap.values()).sort((a, b) =>
    String(a.code || a.name).localeCompare(String(b.code || b.name))
  )

  return compileSectionResultData({
    institutionId,
    academicYearId: examSchedule.academicYearId || currentAY.id,
    academicYearName,
    examSchedule: {
      id: examSchedule.id,
      title: examSchedule.title,
      examType: examSchedule.examType || "FINAL",
      semester: Number(examSchedule.semester ?? semester),
      startDate: new Date(examSchedule.startDate),
      endDate: new Date(examSchedule.endDate),
      isPublished: Boolean(examSchedule.isPublished),
    },
    classId,
    className,
    sectionId,
    section: cleanSection,
    students,
    subjects: subjectsList,
    examResults,
    modMap,
    pubMap,
    attendanceRecords,
    standingMap,
    savedSectionMeta,
    dbAuditLogs,
  })
}

export async function getSectionResultsWorkspaceData(
  slug?: string,
  examScheduleId?: string,
  sectionIdOverride?: string
): Promise<{
  examOptions: SectionExamOption[]
  compilation: SectionResultCompilation | null
  sectionLabel: string
  canActAsHod: boolean
}> {
  return runInTeacherScope(slug, async (resolved) => {
    requireTeacherRole(resolved, ["class_teacher", "hod"], "getSectionResultsWorkspaceData")
    const activeTenantId = resolved.institutionId

    const scope = await resolveSectionScopeForTeacher(resolved, sectionIdOverride)
    const isAllocated = await checkTeacherSectionAllocation(resolved, scope.sectionId)
    if (!isAllocated) {
      throw new TeacherAuthError(
        "Forbidden: You are not assigned to this section.",
        "FORBIDDEN",
        403
      )
    }

    const [currentAY, allSchedules] = await Promise.all([
      getScopedCurrentAcademicYear(activeTenantId),
      prisma.exam_schedules.findMany({
        where: { institutionId: activeTenantId },
        orderBy: { startDate: "desc" },
        take: 25,
      }),
    ])

    const matchingSchedules = (allSchedules as any[]).filter(
      (s) => Number(s.semester ?? 1) === Number(scope.semester)
    )
    const candidateSchedules = matchingSchedules.length > 0 ? matchingSchedules : (allSchedules as any[])

    const examOptions: SectionExamOption[] = candidateSchedules.map((s) => ({
      examScheduleId: s.id,
      examName: s.title,
      examType: s.examType || "FINAL",
      semester: Number(s.semester ?? 1),
      startDate: s.startDate ? new Date(s.startDate).toISOString().slice(0, 10) : "",
      endDate: s.endDate ? new Date(s.endDate).toISOString().slice(0, 10) : "",
      isSchedulePublished: Boolean(s.isPublished),
    }))

    const selectedSchedule =
      (examScheduleId
        ? candidateSchedules.find((s) => s.id === examScheduleId)
        : null) || candidateSchedules[0] || null

    const compilation = selectedSchedule
      ? await buildSectionResultCompilation({
          institutionId: activeTenantId,
          examSchedule: selectedSchedule,
          semester: scope.semester,
          section: scope.section,
          classId: scope.classId,
          className: scope.className,
          sectionId: scope.sectionId,
          academicYearName: currentAY.name,
        })
      : null

    return {
      examOptions,
      compilation,
      sectionLabel: `${scope.className} - ${scope.section}`,
      canActAsHod: Boolean(resolved.isAdmin || resolved.availableRoles?.includes("hod")),
    }
  })
}

async function persistSectionResultChanges(params: {
  resolved: ResolvedTeacher
  examScheduleId: string
  sectionId?: string
  overallNote?: string
  entries: Array<{
    studentId: string
    standingTag: StandingTag
    classTeacherRemark: string
  }>
  targetStatus: "draft" | "submitted"
}): Promise<SectionResultCompilation> {
  const { resolved, examScheduleId, sectionId, overallNote, entries, targetStatus } = params
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const scope = await resolveSectionScopeForTeacher(resolved, sectionId)
  const isAllocated = await checkTeacherSectionAllocation(resolved, scope.sectionId)
  if (!isAllocated) {
    throw new TeacherAuthError("Forbidden: Not allocated to this section.", "FORBIDDEN", 403)
  }

  const [currentAY, schedule] = await Promise.all([
    getScopedCurrentAcademicYear(activeTenantId),
    prisma.exam_schedules.findFirst({
      where: { id: examScheduleId, institutionId: activeTenantId },
    }),
  ])
  if (!schedule) {
    throw new TeacherAuthError("Examination schedule not found in this institution.", "NOT_FOUND", 404)
  }

  const key = makeSectionResultKey(schedule.id, scope.semester, scope.section)
  const aprId = deterministicApprovalUuid("apr-sec-res", key)

  const existingApr = await prisma.approval_requests.findFirst({
    where: { id: aprId, institutionId: activeTenantId },
  })
  const prevStatus = existingApr ? normalizeSectionStatus(existingApr.status) : "draft"

  if (prevStatus === "published" || prevStatus === "locked") {
    throw new TeacherAuthError(
      "Cannot modify a section result that is already published or locked.",
      "FORBIDDEN",
      403
    )
  }

  // Re-compile live marks first to ensure marks authenticity
  const compiled = await buildSectionResultCompilation({
    institutionId: activeTenantId,
    examSchedule: schedule,
    semester: scope.semester,
    section: scope.section,
    classId: scope.classId,
    className: scope.className,
    sectionId: scope.sectionId,
    academicYearName: currentAY.name,
  })

  if (targetStatus === "submitted" && compiled.summary.evaluatedStudents === 0) {
    throw new TeacherAuthError(
      "Cannot submit to HoD: Enter marks for at least one subject in Results Tracker first.",
      "BAD_REQUEST",
      400
    )
  }

  let prevMeta: any = {}
  if (existingApr?.requestedDataJson) {
    try {
      prevMeta = JSON.parse(existingApr.requestedDataJson)
    } catch {}
  }

  const studentRemarks: Record<string, string> = { ...(prevMeta.studentRemarks || {}) }
  const standingTags: Record<string, StandingTag> = { ...(prevMeta.standingTags || {}) }
  const validStudentIds = new Set(compiled.students.map((s) => s.studentId))

  for (const e of entries) {
    if (!validStudentIds.has(e.studentId)) continue
    standingTags[e.studentId] = e.standingTag
    studentRemarks[e.studentId] = e.classTeacherRemark?.trim() || ""
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const actorName = user.fullName || "Class Teacher"
  const newDbStatus = targetStatus === "submitted" ? "SUBMITTED" : "DRAFT"

  const prevHistory: SectionResultAuditEntry[] = Array.isArray(prevMeta.statusHistory)
    ? prevMeta.statusHistory
    : []
  const newHistEntry: SectionResultAuditEntry = {
    id: crypto.randomUUID(),
    timestamp: nowIso,
    actorId: user.id,
    actorName,
    actorRole: resolved.activeRole || "class_teacher",
    action: targetStatus === "submitted" ? "SUBMIT_TO_HOD" : "SAVE_DRAFT",
    previousStatus: prevStatus,
    newStatus: targetStatus,
    note: overallNote?.trim() || undefined,
  }

  const payload = {
    key,
    examScheduleId: schedule.id,
    examName: schedule.title,
    semester: scope.semester,
    classId: scope.classId,
    className: scope.className,
    sectionId: scope.sectionId,
    section: scope.section,
    overallNote: overallNote !== undefined ? overallNote.trim() : prevMeta.overallNote || "",
    hodRemarks: prevMeta.hodRemarks,
    submittedAt: targetStatus === "submitted" ? nowIso : prevMeta.submittedAt,
    submittedBy: targetStatus === "submitted" ? actorName : prevMeta.submittedBy,
    submittedByUserId: targetStatus === "submitted" ? user.id : prevMeta.submittedByUserId,
    reviewedAt: prevMeta.reviewedAt,
    reviewedBy: prevMeta.reviewedBy,
    publishedAt: prevMeta.publishedAt,
    publishedBy: prevMeta.publishedBy,
    standingTags,
    studentRemarks,
    statusHistory: [newHistEntry, ...prevHistory].slice(0, 40),
    updatedAt: nowIso,
  }

  const validEntries = entries.filter((e) => validStudentIds.has(e.studentId))
  const standingIds = validEntries.map((e) => `apr-standing-${e.studentId}`)
  const existingStandings =
    standingIds.length > 0
      ? await prisma.approval_requests.findMany({
          where: { id: { in: standingIds } },
          select: { id: true, requestedDataJson: true },
        })
      : []
  const existingStandingById = new Map<string, { standing?: string; remark?: string }>()
  for (const r of existingStandings as any[]) {
    try {
      const parsed = r.requestedDataJson ? JSON.parse(r.requestedDataJson) : {}
      existingStandingById.set(r.id, {
        standing: parsed.standing,
        remark: parsed.remark || "",
      })
    } catch {
      existingStandingById.set(r.id, {})
    }
  }

  const standingToCreate: any[] = []
  const standingToUpdate: Array<{ id: string; title: string; requestedDataJson: string }> = []
  for (const e of validEntries) {
    const stAprId = `apr-standing-${e.studentId}`
    const cleanRemark = e.classTeacherRemark?.trim() || undefined
    const stPayload = JSON.stringify({
      studentId: e.studentId,
      standing: e.standingTag,
      remark: cleanRemark,
      sectionName: `${scope.className}-${scope.section}`,
      updatedBy: actorName,
      updatedAt: nowIso.slice(0, 10),
    })
    const prevStanding = existingStandingById.get(stAprId)
    if (prevStanding) {
      if (
        prevStanding.standing !== e.standingTag ||
        (prevStanding.remark || "") !== (cleanRemark || "")
      ) {
        standingToUpdate.push({
          id: stAprId,
          title: `Standing: ${e.standingTag}`,
          requestedDataJson: stPayload,
        })
      }
    } else {
      standingToCreate.push({
        id: stAprId,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "SECTION_STANDING",
        title: `Standing: ${e.standingTag}`,
        status: "ACTIVE",
        reviewedByUserId: user.id,
        reviewedAt: now,
        requestedDataJson: stPayload,
      })
    }
  }

  if (standingToCreate.length === 0 && standingToUpdate.length === 0) {
    await prisma.approval_requests.upsert({
      where: { id: aprId },
      update: {
        status: newDbStatus,
        title: `Section Result — ${scope.className}-${scope.section} (${schedule.title})`,
        requestedDataJson: JSON.stringify(payload),
      },
      create: {
        id: aprId,
        institutionId: activeTenantId,
        userId: user.id,
        requestType: "SECTION_RESULT",
        title: `Section Result — ${scope.className}-${scope.section} (${schedule.title})`,
        status: newDbStatus,
        requestedDataJson: JSON.stringify(payload),
      },
    })
  } else {
    await prisma.$transaction(
      async (tx: any) => {
        await tx.approval_requests.upsert({
          where: { id: aprId },
          update: {
            status: newDbStatus,
            title: `Section Result — ${scope.className}-${scope.section} (${schedule.title})`,
            requestedDataJson: JSON.stringify(payload),
          },
          create: {
            id: aprId,
            institutionId: activeTenantId,
            userId: user.id,
            requestType: "SECTION_RESULT",
            title: `Section Result — ${scope.className}-${scope.section} (${schedule.title})`,
            status: newDbStatus,
            requestedDataJson: JSON.stringify(payload),
          },
        })

        if (standingToCreate.length > 0) {
          await tx.approval_requests.createMany({
            data: standingToCreate,
            skipDuplicates: true,
          })
        }
        if (standingToUpdate.length > 0) {
          // Chunk sequential batches to avoid saturating the single interactive transaction connection
          for (let i = 0; i < standingToUpdate.length; i += 10) {
            const batch = standingToUpdate.slice(i, i + 10)
            await Promise.all(
              batch.map((u) =>
                tx.approval_requests.update({
                  where: { id: u.id },
                  data: {
                    status: "ACTIVE",
                    title: u.title,
                    reviewedByUserId: user.id,
                    reviewedAt: now,
                    requestedDataJson: u.requestedDataJson,
                  },
                })
              )
            )
          }
        }
      },
      { maxWait: 15000, timeout: 30000 }
    )
  }

  await recordAudit({
    institutionId: activeTenantId,
    actorUserId: user.id,
    action: targetStatus === "submitted" ? "SUBMIT_SECTION_RESULT_TO_HOD" : "SAVE_SECTION_RESULT_DRAFT",
    entityType: "SECTION_RESULT",
    entityId: key,
    oldValues: { status: prevStatus },
    newValues: {
      status: targetStatus,
      actorName,
      actorRole: resolved.activeRole || "class_teacher",
      note: overallNote?.trim() || undefined,
      studentsCount: validStudentIds.size,
    },
  })

  if (targetStatus === "submitted") {
    const hodUserIds = await resolveHodRecipientUserIds(
      activeTenantId,
      resolved.department
    ).catch(() => [])
    if (hodUserIds.length > 0) {
      await sendNotification({
        institutionId: activeTenantId,
        title: `Section Result Submitted for Approval: ${scope.className}-${scope.section}`,
        message: `${actorName} compiled and submitted ${schedule.title} results for ${scope.className}-${scope.section} (${compiled.summary.evaluatedStudents}/${compiled.summary.totalStudents} students evaluated).`,
        category: "EXAMINATION",
        audienceRole: "HOD",
        recipientUserIds: hodUserIds,
      }).catch((err) => console.warn("[submitSectionResultToHod:notify]", err))
    }
  }

  clearCacheForInst(sectionRosterCache, activeTenantId)
  clearCacheForInst(resultsCache, activeTenantId)

  return buildSectionResultCompilation({
    institutionId: activeTenantId,
    examSchedule: schedule,
    semester: scope.semester,
    section: scope.section,
    classId: scope.classId,
    className: scope.className,
    sectionId: scope.sectionId,
    academicYearName: currentAY.name,
  })
}

export async function saveSectionResultDraft(input: {
  slug?: string
  examScheduleId: string
  sectionId?: string
  overallNote?: string
  entries: Array<{
    studentId: string
    standingTag: StandingTag
    classTeacherRemark: string
  }>
}): Promise<SectionResultCompilation> {
  const resolved = await resolveActiveTeacher(undefined, undefined, input.slug)
  requireTeacherRole(resolved, ["class_teacher", "hod"], "saveSectionResultDraft")
  return persistSectionResultChanges({
    resolved,
    examScheduleId: input.examScheduleId,
    sectionId: input.sectionId,
    overallNote: input.overallNote,
    entries: input.entries,
    targetStatus: "draft",
  })
}

export async function submitSectionResultToHod(input: {
  slug?: string
  examScheduleId: string
  sectionId?: string
  overallNote?: string
  entries: Array<{
    studentId: string
    standingTag: StandingTag
    classTeacherRemark: string
  }>
}): Promise<SectionResultCompilation> {
  const resolved = await resolveActiveTeacher(undefined, undefined, input.slug)
  requireTeacherRole(resolved, ["class_teacher", "hod"], "submitSectionResultToHod")
  return persistSectionResultChanges({
    resolved,
    examScheduleId: input.examScheduleId,
    sectionId: input.sectionId,
    overallNote: input.overallNote,
    entries: input.entries,
    targetStatus: "submitted",
  })
}

export async function getHodSectionResultApprovalsPageData(slug?: string): Promise<{
  compilations: SectionResultCompilation[]
}> {
  return runInTeacherScope(slug, async (resolved) => {
    requireTeacherRole(resolved, ["hod"], "getHodSectionResultApprovalsPageData")
    const activeTenantId = resolved.institutionId

    const [currentAY, sectionReqs, allSchedules] = await Promise.all([
      getScopedCurrentAcademicYear(activeTenantId),
      prisma.approval_requests.findMany({
        where: {
          institutionId: activeTenantId,
          requestType: "SECTION_RESULT",
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.exam_schedules.findMany({
        where: { institutionId: activeTenantId },
        take: 50,
      }),
    ])

    const schedById = new Map((allSchedules as any[]).map((s) => [s.id, s]))
    const classNamesMap = await resolveDbClassNamesMap(activeTenantId)
    const compiledResults = await Promise.all(
      (sectionReqs as any[]).map(async (req) => {
        try {
          const meta = JSON.parse(req.requestedDataJson || "{}")
          const schedule = schedById.get(meta.examScheduleId)
          if (!schedule) return null
          const semNum = Number(meta.semester ?? schedule.semester ?? 1)
          const secIds = formatSectionIdentifiers(semNum, String(meta.section || "A"))
          const realClassName = lookupDbClassName(
            classNamesMap,
            semNum,
            secIds.cleanSection,
            isGenericPlaceholderClassName(meta.className) ? secIds.className : meta.className
          )
          return await buildSectionResultCompilation({
            institutionId: activeTenantId,
            examSchedule: schedule,
            semester: semNum,
            section: secIds.cleanSection,
            classId: meta.classId || secIds.classId,
            className: realClassName,
            sectionId: meta.sectionId || secIds.sectionId,
            academicYearName: currentAY.name,
          })
        } catch (err) {
          console.warn("[getHodSectionResultApprovalsPageData] compile error:", err)
          return null
        }
      })
    )

    const compilations = compiledResults.filter((c): c is SectionResultCompilation => Boolean(c))

    return { compilations }
  })
}

async function executeSectionResultPublishOrReview(params: {
  resolved: ResolvedTeacher
  sectionResultKey: string
  action: "approve" | "return" | "publish" | "lock"
  hodRemarks?: string
}): Promise<SectionResultCompilation> {
  const { resolved, sectionResultKey, action, hodRemarks } = params
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  const parsedKey = parseSectionResultKey(sectionResultKey)
  if (!parsedKey) {
    throw new TeacherAuthError("Invalid section result key.", "BAD_REQUEST", 400)
  }

  const [currentAY, schedule] = await Promise.all([
    getScopedCurrentAcademicYear(activeTenantId),
    prisma.exam_schedules.findFirst({
      where: { id: parsedKey.examScheduleId, institutionId: activeTenantId },
    }),
  ])
  if (!schedule) {
    throw new TeacherAuthError("Examination schedule not found in this institution.", "NOT_FOUND", 404)
  }

  const aprId = deterministicApprovalUuid("apr-sec-res", sectionResultKey)
  const existingApr = await prisma.approval_requests.findFirst({
    where: { id: aprId, institutionId: activeTenantId },
  })
  if (!existingApr) {
    throw new TeacherAuthError("Section result compilation not found.", "NOT_FOUND", 404)
  }

  const prevStatus = normalizeSectionStatus(existingApr.status)
  let prevMeta: any = {}
  try {
    prevMeta = JSON.parse(existingApr.requestedDataJson || "{}")
  } catch {}

  // Strict role & state-machine checks (enforce activeRole when present)
  if (action === "approve" || action === "return" || action === "lock") {
    if (!resolved.isAdmin && resolved.activeRole !== "hod") {
      throw new TeacherAuthError(
        `Forbidden: '${action}' requires active HoD role.`,
        "FORBIDDEN",
        403
      )
    }
  } else if (action === "publish") {
    const isHodOrAdmin = Boolean(resolved.isAdmin || resolved.activeRole === "hod")
    if (!isHodOrAdmin) {
      // Class teacher may publish ONLY after HoD approval
      requireTeacherRole(resolved, ["class_teacher"], "publishApprovedSectionResult")
      if (prevStatus !== "approved") {
        throw new TeacherAuthError(
          "Section results must be approved by HoD before a Class Teacher can publish them.",
          "FORBIDDEN",
          403
        )
      }
      const secIdent = formatSectionIdentifiers(parsedKey.semester, parsedKey.section)
      const isAllocated = await checkTeacherSectionAllocation(resolved, secIdent.sectionId)
      if (!isAllocated) {
        throw new TeacherAuthError("Forbidden: Not allocated to this section.", "FORBIDDEN", 403)
      }
    }
  }

  if (action === "return" && !hodRemarks?.trim()) {
    throw new TeacherAuthError("Please provide remarks explaining what needs correction.", "BAD_REQUEST", 400)
  }
  if (prevStatus === "locked") {
    throw new TeacherAuthError("This section result is permanently locked.", "FORBIDDEN", 403)
  }
  if (action === "approve" && prevStatus !== "submitted" && prevStatus !== "returned") {
    throw new TeacherAuthError(
      `Cannot approve section result from '${prevStatus}' state.`,
      "BAD_REQUEST",
      400
    )
  }
  if (action === "return" && prevStatus !== "submitted" && prevStatus !== "approved") {
    throw new TeacherAuthError(
      `Cannot return section result from '${prevStatus}' state.`,
      "BAD_REQUEST",
      400
    )
  }
  if (action === "publish" && prevStatus !== "submitted" && prevStatus !== "approved") {
    throw new TeacherAuthError(
      `Cannot publish section result from '${prevStatus}' state.`,
      "BAD_REQUEST",
      400
    )
  }
  if (action === "lock" && prevStatus !== "published") {
    throw new TeacherAuthError(
      "Only published section results can be locked.",
      "BAD_REQUEST",
      400
    )
  }

  const secIdent = formatSectionIdentifiers(parsedKey.semester, parsedKey.section)
  const resolvedClassName = await resolveDbClassNameForSection(
    activeTenantId,
    parsedKey.semester,
    parsedKey.section,
    isGenericPlaceholderClassName(prevMeta.className) ? secIdent.className : prevMeta.className
  )
  const compiled = await buildSectionResultCompilation({
    institutionId: activeTenantId,
    examSchedule: schedule,
    semester: parsedKey.semester,
    section: parsedKey.section,
    classId: prevMeta.classId || secIdent.classId,
    className: resolvedClassName,
    sectionId: prevMeta.sectionId || secIdent.sectionId,
    academicYearName: currentAY.name,
  })

  if (action === "publish" && compiled.summary.evaluatedStudents === 0) {
    throw new TeacherAuthError(
      "Cannot publish report cards with zero evaluated students.",
      "BAD_REQUEST",
      400
    )
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const actorName = user.fullName || "Head of Department"
  const nextStatus: SectionResultStatus =
    action === "approve"
      ? "approved"
      : action === "return"
        ? "returned"
        : action === "publish"
          ? "published"
          : "locked"
  const nextDbStatus = nextStatus.toUpperCase()

  const prevHistory: SectionResultAuditEntry[] = Array.isArray(prevMeta.statusHistory)
    ? prevMeta.statusHistory
    : []
  const newHistEntry: SectionResultAuditEntry = {
    id: crypto.randomUUID(),
    timestamp: nowIso,
    actorId: user.id,
    actorName,
    actorRole: resolved.activeRole || "hod",
    action: `${action.toUpperCase()}_SECTION_RESULT`,
    previousStatus: prevStatus,
    newStatus: nextStatus,
    note: hodRemarks?.trim() || undefined,
  }

  const publishedSnapshot =
    action === "publish" || action === "lock"
      ? {
          examScheduleId: schedule.id,
          examName: schedule.title,
          examType: schedule.examType || "FINAL",
          academicYearName: currentAY.name,
          className: compiled.className,
          section: compiled.section,
          semester: compiled.semester,
          classTeacherName: prevMeta.submittedBy || "Class Teacher",
          hodName: action === "publish" && resolved.activeRole === "class_teacher"
            ? prevMeta.reviewedBy || "Head of Department"
            : actorName,
          hodRemarks: hodRemarks?.trim() || prevMeta.hodRemarks,
          publishedAt: prevMeta.publishedAt || nowIso,
          students: compiled.students,
        }
      : prevMeta.publishedSnapshot

  const nextPayload = {
    ...prevMeta,
    key: sectionResultKey,
    examScheduleId: schedule.id,
    examName: schedule.title,
    semester: compiled.semester,
    classId: compiled.classId,
    className: compiled.className,
    sectionId: compiled.sectionId,
    section: compiled.section,
    hodRemarks: hodRemarks !== undefined ? hodRemarks.trim() : prevMeta.hodRemarks,
    reviewedAt: action === "approve" || action === "return" ? nowIso : prevMeta.reviewedAt || nowIso,
    reviewedBy: action === "approve" || action === "return" ? actorName : prevMeta.reviewedBy || actorName,
    publishedAt: action === "publish" ? nowIso : prevMeta.publishedAt,
    publishedBy: action === "publish" ? actorName : prevMeta.publishedBy,
    lockedAt: action === "lock" ? nowIso : prevMeta.lockedAt,
    publishedSnapshot,
    statusHistory: [newHistEntry, ...prevHistory].slice(0, 40),
    updatedAt: nowIso,
  }

  await prisma.$transaction(
    async (tx: any) => {
      await tx.approval_requests.update({
        where: { id: aprId },
        data: {
          status: nextDbStatus,
          adminRemarks: hodRemarks?.trim() || null,
          reviewedByUserId: user.id,
          reviewedAt: now,
          requestedDataJson: JSON.stringify(nextPayload),
        },
      })

      if (action === "approve" || action === "publish" || action === "lock") {
        const targetSubModStatus = action === "lock" ? "LOCKED" : "APPROVED"
        const activeSubs = compiled.subjects.filter((s) => s.enteredCount > 0)
        await Promise.all(
          activeSubs.map(async (sub) => {
            const modAprId = deterministicApprovalUuid("apr-res", sub.resultEntryId)
            await tx.approval_requests.upsert({
              where: { id: modAprId },
              update: {
                status: targetSubModStatus,
                reviewedByUserId: user.id,
                reviewedAt: now,
              },
              create: {
                id: modAprId,
                institutionId: activeTenantId,
                userId: user.id,
                requestType: "RESULT_MODERATION",
                title: `Exam Marks Entry — ${sub.subjectName} (${compiled.className})`,
                status: targetSubModStatus,
                reviewedByUserId: user.id,
                reviewedAt: now,
                requestedDataJson: JSON.stringify({
                  resultEntryId: sub.resultEntryId,
                  examScheduleId: schedule.id,
                  subjectId: sub.subjectId,
                  sectionId: compiled.sectionId,
                  section: compiled.section,
                  maxTheoryMarks: sub.maxTheoryMarks,
                  maxPracticalMarks: sub.maxPracticalMarks,
                  updatedAt: nowIso,
                }),
              },
            })

            if (action === "publish" || action === "lock") {
              const pubAprId = deterministicApprovalUuid("apr-pub", sub.resultEntryId)
              const pubStr = action === "lock" ? "locked" : "published"
              await tx.approval_requests.upsert({
                where: { id: pubAprId },
                update: {
                  status: targetSubModStatus,
                  reviewedByUserId: user.id,
                  reviewedAt: now,
                  requestedDataJson: JSON.stringify({
                    resultEntryId: sub.resultEntryId,
                    publicationStatus: pubStr,
                    updatedAt: nowIso,
                  }),
                },
                create: {
                  id: pubAprId,
                  institutionId: activeTenantId,
                  userId: user.id,
                  requestType: "RESULT_PUBLICATION",
                  title: `Result Publication — ${sub.subjectName}`,
                  status: targetSubModStatus,
                  reviewedByUserId: user.id,
                  reviewedAt: now,
                  requestedDataJson: JSON.stringify({
                    resultEntryId: sub.resultEntryId,
                    publicationStatus: pubStr,
                    updatedAt: nowIso,
                  }),
                },
              })
            }
          })
        )
      }

      if (action === "publish" || action === "lock") {
        await tx.exam_schedules.updateMany({
          where: { id: schedule.id, institutionId: activeTenantId },
          data: { isPublished: true },
        })

        const secStudentIds = compiled.students.map((s) => s.studentId)
        if (secStudentIds.length > 0) {
          await tx.exam_results.updateMany({
            where: {
              institutionId: activeTenantId,
              examScheduleId: schedule.id,
              studentId: { in: secStudentIds },
            },
            data: { publishedAt: now },
          })
        }
      }
    },
    { timeout: 20000 }
  )

  await recordAudit({
    institutionId: activeTenantId,
    actorUserId: user.id,
    action: `${action.toUpperCase()}_SECTION_RESULT`,
    entityType: "SECTION_RESULT",
    entityId: sectionResultKey,
    oldValues: { status: prevStatus },
    newValues: {
      status: nextStatus,
      actorName,
      actorRole: resolved.activeRole || "hod",
      hodRemarks: hodRemarks?.trim() || undefined,
    },
  })

  // Notify submitting Class Teacher on approve / return / publish / lock
  if (prevMeta.submittedByUserId) {
    const notifTitle =
      action === "approve"
        ? `Section Result Approved: ${compiled.className}-${compiled.section}`
        : action === "return"
          ? `Section Result Returned: ${compiled.className}-${compiled.section}`
          : action === "publish"
            ? `Section Result Published: ${compiled.className}-${compiled.section}`
            : `Section Result Finalized & Locked: ${compiled.className}-${compiled.section}`
    const notifVerb =
      action === "approve"
        ? "approved"
        : action === "return"
          ? "returned for corrections"
          : action === "publish"
            ? "published report cards for"
            : "finalized and locked official records for"
    await sendNotification({
      institutionId: activeTenantId,
      title: notifTitle,
      message: `${actorName} ${notifVerb} ${schedule.title} (${compiled.className}-${compiled.section}).${hodRemarks ? ` Note: ${hodRemarks.trim()}` : ""}`,
      category: "EXAMINATION",
      audienceRole: "CLASS_TEACHER",
      recipientUserIds: [prevMeta.submittedByUserId],
    }).catch((err) => console.warn("[reviewSectionResult:notifyCT]", err))
  }

  // Notify every student and verified parent when report cards are published
  if (action === "publish" && compiled.students.length > 0) {
    await notifyStudentAndParents({
      institutionId: activeTenantId,
      studentIds: compiled.students.map((s) => s.studentId),
      title: `Report Card Published: ${schedule.title}`,
      message: `Your complete ${schedule.title} report card for ${compiled.className}-${compiled.section} is now available with subject marks, Class Teacher remarks, and official PDF download.`,
      category: "EXAMINATION",
    }).catch((err) => console.warn("[publishSectionResult:notifyStudents]", err))
  }

  clearCacheForInst(resultsCache, activeTenantId)
  clearCacheForInst(sectionRosterCache, activeTenantId)

  return buildSectionResultCompilation({
    institutionId: activeTenantId,
    examSchedule: { ...schedule, isPublished: action === "publish" || action === "lock" ? true : schedule.isPublished },
    semester: compiled.semester,
    section: compiled.section,
    classId: compiled.classId,
    className: compiled.className,
    sectionId: compiled.sectionId,
    academicYearName: currentAY.name,
  })
}

export async function reviewSectionResultAsHod(input: {
  slug?: string
  sectionResultKey: string
  action: "approve" | "return" | "publish" | "lock"
  hodRemarks?: string
}): Promise<SectionResultCompilation> {
  const resolved = await resolveActiveTeacher(undefined, undefined, input.slug)
  if (!resolved.isAdmin && resolved.activeRole !== "hod") {
    throw new TeacherAuthError(
      `Forbidden: 'reviewSectionResultAsHod' requires active HoD role.`,
      "FORBIDDEN",
      403
    )
  }
  return executeSectionResultPublishOrReview({
    resolved,
    sectionResultKey: input.sectionResultKey,
    action: input.action,
    hodRemarks: input.hodRemarks,
  })
}

export async function publishApprovedSectionResult(input: {
  slug?: string
  sectionResultKey: string
  note?: string
}): Promise<SectionResultCompilation> {
  const resolved = await resolveActiveTeacher(undefined, undefined, input.slug)
  requireTeacherRole(resolved, ["class_teacher", "hod"], "publishApprovedSectionResult")
  return executeSectionResultPublishOrReview({
    resolved,
    sectionResultKey: input.sectionResultKey,
    action: "publish",
    hodRemarks: input.note,
  })
}

export async function getClassTeacherDefaultersPageData(slug?: string) {
  return runInTeacherScope(slug, async (resolved) => {
    requireTeacherRole(resolved, ["class_teacher", "hod"], "getClassTeacherDefaultersPageData")
    const students = await getSectionStudents()
    return { students }
  })
}

export async function setStudentAttendanceDefaulterFlag(input: {
  studentId: string
  status: "defaulter" | "shortage" | "clear"
  reason?: string
  slug?: string
}): Promise<{
  studentId: string
  manualDefaulterStatus?: "defaulter" | "shortage"
  manualDefaulterReason?: string
  manualDefaulterUpdatedBy?: string
}> {
  const resolved = await resolveActiveTeacher(undefined, undefined, input.slug)
  requireTeacherRole(resolved, ["class_teacher", "hod"], "setStudentAttendanceDefaulterFlag")
  const activeTenantId = resolved.institutionId
  const { user } = resolved

  if (!input.studentId) {
    throw new TeacherAuthError("Student ID is required.", "BAD_REQUEST", 400)
  }

  const student = await prisma.students.findFirst({
    where: { id: input.studentId, institutionId: activeTenantId, status: "ACTIVE" },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      currentSemester: true,
      currentSection: true,
    },
  })
  if (!student) {
    throw new TeacherAuthError("Student not found in this institution.", "NOT_FOUND", 404)
  }

  const secIdent = formatSectionIdentifiers(
    Number(student.currentSemester ?? 1),
    String(student.currentSection || "A")
  )
  const allowed = await checkTeacherSectionAllocation(resolved, secIdent.sectionId)
  if (!allowed) {
    throw new TeacherAuthError(
      "Forbidden: You can only manage attendance defaulters for your assigned section.",
      "FORBIDDEN",
      403
    )
  }

  const reqId = deterministicApprovalUuid("att-def", `${activeTenantId}:${student.id}`)
  const actorName = user.fullName || user.name || "Class Teacher"
  const isClear = input.status === "clear"
  const payload = {
    studentId: student.id,
    sectionId: secIdent.sectionId,
    manualStatus: isClear ? null : input.status,
    reason: isClear ? undefined : input.reason?.trim() || undefined,
    updatedBy: actorName,
    updatedAt: new Date().toISOString(),
  }

  await prisma.approval_requests.upsert({
    where: { id: reqId },
    update: {
      status: isClear ? "INACTIVE" : "ACTIVE",
      title: `Attendance ${isClear ? "Cleared" : input.status === "defaulter" ? "Defaulter" : "Shortage"}: ${student.firstName} ${student.lastName}`,
      requestedDataJson: JSON.stringify(payload),
    },
    create: {
      id: reqId,
      institutionId: activeTenantId,
      userId: user.id,
      requestType: "ATTENDANCE_DEFAULTER",
      title: `Attendance ${isClear ? "Cleared" : input.status === "defaulter" ? "Defaulter" : "Shortage"}: ${student.firstName} ${student.lastName}`,
      status: isClear ? "INACTIVE" : "ACTIVE",
      requestedDataJson: JSON.stringify(payload),
    },
  })

  clearCacheForInst(sectionRosterCache, activeTenantId)
  clearCacheForInst(dashboardCache, activeTenantId)
  clearCacheForInst(overviewCache, activeTenantId)

  return {
    studentId: student.id,
    manualDefaulterStatus: isClear
      ? undefined
      : (input.status as "defaulter" | "shortage"),
    manualDefaulterReason: payload.reason,
    manualDefaulterUpdatedBy: isClear ? undefined : actorName,
  }
}

export async function getClassTeacherDailyAttendanceReport(
  dateStr?: string,
  slug?: string
): Promise<ClassTeacherDailyAttendanceReport> {
  return runInTeacherScope(slug, async (resolved) => {
    requireTeacherRole(resolved, ["class_teacher"], "getClassTeacherDailyAttendanceReport")
    const activeTenantId = resolved.institutionId
    const explicitDateRequested = Boolean(dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr))
    let targetDate = explicitDateRequested
      ? String(dateStr)
      : getReportingDateString()

    let parsedDate = new Date(`${targetDate}T00:00:00.000Z`)
    if (isNaN(parsedDate.getTime())) {
      throw new TeacherAuthError("Invalid date format. Expected YYYY-MM-DD.", "BAD_REQUEST", 400)
    }

    const scope = await resolveSectionScopeForTeacher(resolved)
    const UTC_DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const

    const currentAY = await getScopedCurrentAcademicYear(activeTenantId)
    const isSchool = await isSchoolInstitutionId(activeTenantId)
    const prismaAttendance = (prisma as any).attendance_records ?? (prisma as any).attendanceRecord

    const [students, exclusions] = await Promise.all([
      prisma.students.findMany({
        where: {
          institutionId: activeTenantId,
          currentSemester: scope.semester,
          currentSection: { equals: scope.section, mode: "insensitive" },
          status: "ACTIVE",
        },
        select: {
          id: true,
          rollNumber: true,
          admissionNumber: true,
          firstName: true,
          lastName: true,
        },
        orderBy: { rollNumber: "asc" },
      }),
      isSchool
        ? loadInstitutionCalendarExclusions(activeTenantId, currentAY.id).catch(() => null)
        : Promise.resolve(null),
    ])

    const studentIds = students.map((s: any) => s.id)
    if (!explicitDateRequested && studentIds.length > 0 && typeof prismaAttendance.findFirst === "function") {
      const todayEnd = new Date(parsedDate.getTime() + 86400000)
      const hasToday = await prismaAttendance
        .findFirst({
          where: {
            institutionId: activeTenantId,
            studentId: { in: studentIds },
            date: { gte: parsedDate, lt: todayEnd },
          },
          select: { id: true },
        })
        .catch(() => null)
      if (!hasToday) {
        const latestRec = await prismaAttendance
          .findFirst({
            where: {
              institutionId: activeTenantId,
              studentId: { in: studentIds },
            },
            orderBy: { date: "desc" },
            select: { date: true },
          })
          .catch(() => null)
        if (latestRec?.date) {
          const latestIso = new Date(latestRec.date).toISOString().slice(0, 10)
          const latestParsed = new Date(`${latestIso}T00:00:00.000Z`)
          if (!isNaN(latestParsed.getTime())) {
            targetDate = latestIso
            parsedDate = latestParsed
          }
        }
      }
    }

    const dayUpper = UTC_DAYS[parsedDate.getUTCDay()]
    const dayLabel = dayUpper.charAt(0) + dayUpper.slice(1).toLowerCase()
    const parsedDayEnd = new Date(parsedDate.getTime() + 86400000)

    const [daySlots, dayRecords] = await Promise.all([
      prisma.timetable_slots.findMany({
        where: {
          institutionId: activeTenantId,
          semester: scope.semester,
          section: { equals: scope.section, mode: "insensitive" },
          dayOfWeek: dayUpper as any,
          status: "ACTIVE",
        },
        include: {
          subject: { select: { id: true, code: true, name: true } },
          periodConfig: { select: { periodNumber: true, startTime: true, endTime: true, isBreak: true, type: true, name: true } },
        },
      }).catch(() => []),
      studentIds.length > 0
        ? prismaAttendance
            .findMany({
              where: {
                institutionId: activeTenantId,
                studentId: { in: studentIds },
                date: { gte: parsedDate, lt: parsedDayEnd },
              },
              include: {
                subject: { select: { id: true, code: true, name: true } },
              },
            })
            .catch(() => [])
        : Promise.resolve([]),
    ])

    const holidaySet = new Set(exclusions?.holidayDates ?? [])
    const weekendSet = new Set((exclusions?.weekendDays ?? []).map((d) => d.toUpperCase()))
    const isHoliday = isSchool && (holidaySet.has(targetDate) || weekendSet.has(dayUpper))
    const holidayLabel = isHoliday
      ? holidaySet.has(targetDate)
        ? "Academic Holiday"
        : `${dayLabel} (Weekly Off)`
      : undefined

    const colMap = new Map<string, DailyPeriodAttendanceColumn>()
    const sortedSlots = [...(daySlots as any[])]
      .filter((sl) => {
        if (sl.periodConfig?.isBreak) return false
        const cfgType = String(sl.periodConfig?.type || "").toUpperCase()
        if (cfgType === "BREAK" || cfgType === "ASSEMBLY") return false
        const subName = String(sl.subject?.name || "")
        if (!sl.subject?.id || /\b(break|recess|lunch)\b/i.test(subName)) return false
        return true
      })
      .sort((a, b) => {
        const pa = Number(a.periodConfig?.periodNumber ?? 99)
        const pb = Number(b.periodConfig?.periodNumber ?? 99)
        if (pa !== pb) return pa - pb
        return String(a.startTime || a.periodConfig?.startTime || "").localeCompare(
          String(b.startTime || b.periodConfig?.startTime || "")
        )
      })

    const scheduledColsBySubject = new Map<string, DailyPeriodAttendanceColumn[]>()
    for (let slotIdx = 0; slotIdx < sortedSlots.length; slotIdx++) {
      const sl = sortedSlots[slotIdx]
      const subId = sl.subject.id
      const periodNum = Math.max(1, Number(sl.periodConfig?.periodNumber ?? (slotIdx + 1)))
      const colKey = `${subId}::p${periodNum}`
      if (!colMap.has(colKey)) {
        const col: DailyPeriodAttendanceColumn = {
          key: colKey,
          subjectId: subId,
          subjectCode: sl.subject.code || undefined,
          subjectName: sl.subject.name,
          periodNumber: periodNum,
          startTime: sl.startTime || sl.periodConfig?.startTime || undefined,
          endTime: sl.endTime || sl.periodConfig?.endTime || undefined,
          markedCount: 0,
          totalStudents: students.length,
        }
        colMap.set(colKey, col)
        const arr = scheduledColsBySubject.get(subId) ?? []
        arr.push(col)
        scheduledColsBySubject.set(subId, arr)
      }
    }

    const recordedPeriodsBySubject = new Map<string, Set<number>>()
    for (const rec of dayRecords as any[]) {
      if (!rec.subjectId) continue
      const pSet = recordedPeriodsBySubject.get(rec.subjectId) ?? new Set<number>()
      pSet.add(Math.max(1, Number(rec.periodNumber ?? 1)))
      recordedPeriodsBySubject.set(rec.subjectId, pSet)
    }

    for (const rec of dayRecords as any[]) {
      const sub = rec.subject ?? rec.subjects
      if (!rec.subjectId) continue
      const periodNum = Math.max(1, Number(rec.periodNumber ?? 1))
      const colKey = `${rec.subjectId}::p${periodNum}`
      if (colMap.has(colKey)) continue
      const scheduledCount = scheduledColsBySubject.get(rec.subjectId)?.length ?? 0
      const recordedCount = recordedPeriodsBySubject.get(rec.subjectId)?.size ?? 0
      if (scheduledCount === 1 && periodNum === 1 && recordedCount <= 1) {
        continue
      }
      colMap.set(colKey, {
        key: colKey,
        subjectId: rec.subjectId,
        subjectCode: sub?.code || undefined,
        subjectName: sub?.name || "Subject",
        periodNumber: periodNum,
        markedCount: 0,
        totalStudents: students.length,
      })
    }

    const columns = Array.from(colMap.values()).sort(
      (a, b) => (a.periodNumber ?? 99) - (b.periodNumber ?? 99)
    )

    const statusByPeriodMap = new Map<string, AttendanceStatus>()
    const statusFallbackMap = new Map<string, AttendanceStatus>()
    for (const rec of dayRecords as any[]) {
      const raw = String(rec.status || "").toUpperCase()
      const mapped: AttendanceStatus =
        raw === "ABSENT"
          ? "absent"
          : raw === "LATE"
            ? "late"
            : raw === "EXCUSED" || raw === "ON_LEAVE" || raw === "MEDICAL"
              ? "excused"
              : "present"
      const periodNum = Math.max(1, Number(rec.periodNumber ?? 1))
      statusByPeriodMap.set(`${rec.studentId}::${rec.subjectId}::p${periodNum}`, mapped)
      if (!statusFallbackMap.has(`${rec.studentId}::${rec.subjectId}`)) {
        statusFallbackMap.set(`${rec.studentId}::${rec.subjectId}`, mapped)
      }
    }

    for (const col of columns) {
      const colKey = `${col.subjectId}::p${col.periodNumber ?? 1}`
      const scheduledCount = scheduledColsBySubject.get(col.subjectId)?.length ?? 0
      const recordedCount = recordedPeriodsBySubject.get(col.subjectId)?.size ?? 0
      const allowSingleSubjectFallback = scheduledCount <= 1 && recordedCount <= 1
      col.markedCount = students.filter(
        (st: any) =>
          statusByPeriodMap.has(`${st.id}::${colKey}`) ||
          (allowSingleSubjectFallback && statusFallbackMap.has(`${st.id}::${col.subjectId}`))
      ).length
    }

    const summary = {
      totalStudents: students.length,
      presentCount: 0,
      partialCount: 0,
      absentCount: 0,
      pendingCount: 0,
      excusedCount: 0,
    }

    const sortedStudents = [...(students as any[])].sort((a, b) =>
      String(a.rollNumber || "").localeCompare(String(b.rollNumber || ""), undefined, { numeric: true })
    )

    const rows: DailyStudentAttendanceRow[] = sortedStudents.map((st: any) => {
      const cells: Record<string, DailyStudentAttendanceCell> = {}
      let presentOrLate = 0
      let absentCount = 0
      let excusedCount = 0
      let unmarkedCount = 0

      for (const col of columns) {
        const periodLookup = `${st.id}::${col.subjectId}::p${col.periodNumber ?? 1}`
        const scheduledCount = scheduledColsBySubject.get(col.subjectId)?.length ?? 0
        const recordedCount = recordedPeriodsBySubject.get(col.subjectId)?.size ?? 0
        const allowSingleSubjectFallback = scheduledCount <= 1 && recordedCount <= 1
        const stStatus =
          statusByPeriodMap.get(periodLookup) ??
          (allowSingleSubjectFallback
            ? statusFallbackMap.get(`${st.id}::${col.subjectId}`)
            : undefined) ??
          "unmarked"
        const cell: DailyStudentAttendanceCell = { subjectId: col.subjectId, status: stStatus }
        cells[col.key] = cell
        if (!cells[col.subjectId]) {
          cells[col.subjectId] = cell
        }
        if (stStatus === "present" || stStatus === "late") presentOrLate += 1
        else if (stStatus === "absent") absentCount += 1
        else if (stStatus === "excused") excusedCount += 1
        else unmarkedCount += 1
      }

      const totalClasses = columns.length
      let finalDayStatus: FinalDayAttendanceStatus = "pending"
      let finalDayLabel = "Pending"

      if (totalClasses === 0 && isHoliday) {
        finalDayStatus = "holiday"
        finalDayLabel = "Holiday"
      } else if (totalClasses === 0 || unmarkedCount > 0) {
        finalDayStatus = "pending"
        finalDayLabel = totalClasses === 0 ? "No Classes" : "Pending"
        summary.pendingCount += 1
      } else if (presentOrLate === totalClasses) {
        finalDayStatus = "present"
        finalDayLabel = "Present"
        summary.presentCount += 1
      } else if (absentCount === totalClasses) {
        finalDayStatus = "absent"
        finalDayLabel = "Absent"
        summary.absentCount += 1
      } else if (excusedCount === totalClasses) {
        finalDayStatus = "excused"
        finalDayLabel = "Approved Leave"
        summary.excusedCount += 1
      } else {
        finalDayStatus = "partial"
        finalDayLabel = `Partial (${presentOrLate}/${totalClasses})`
        summary.partialCount += 1
      }

      return {
        studentId: st.id,
        rollNo: st.rollNumber ?? "01",
        admissionNo: st.admissionNumber ?? "",
        fullName: `${st.firstName} ${st.lastName}`.trim(),
        cells,
        attendedCount: presentOrLate,
        totalClasses,
        finalDayStatus,
        finalDayLabel,
      }
    })

    return clone({
      date: targetDate,
      dayOfWeek: dayLabel,
      sectionId: scope.sectionId,
      className: scope.className,
      section: scope.section,
      isHoliday,
      holidayLabel,
      columns,
      rows,
      summary,
    })
  })
}

export async function getStaffPreviewReportCard(params: {
  institutionId: string
  studentId: string
  examScheduleId: string
  fallbackTeacherName?: string
}) {
  const { institutionId, studentId, examScheduleId, fallbackTeacherName } = params
  const [currentAY, schedule, student] = await Promise.all([
    getScopedCurrentAcademicYear(institutionId),
    prisma.exam_schedules.findFirst({
      where: { id: examScheduleId, institutionId },
    }),
    prisma.students.findFirst({
      where: { id: studentId, institutionId },
      select: {
        id: true,
        currentSemester: true,
        currentSection: true,
      },
    }),
  ])

  if (!schedule || !student) return null

  const secIdent = formatSectionIdentifiers(
    Number(student.currentSemester ?? schedule.semester ?? 1),
    String(student.currentSection || "A")
  )

  const compilation = await buildSectionResultCompilation({
    institutionId,
    examSchedule: schedule,
    semester: Number(student.currentSemester ?? schedule.semester ?? 1),
    section: secIdent.cleanSection,
    classId: secIdent.classId,
    className: secIdent.className,
    sectionId: secIdent.sectionId,
    academicYearName: currentAY.name,
  })

  const row = compilation.students.find((s) => s.studentId === studentId)
  if (!row) return null

  return {
    id: compilation.key,
    examScheduleId: compilation.examScheduleId,
    examName: compilation.examName,
    examType: compilation.examType,
    academicYearName: compilation.academicYearName,
    className: compilation.className,
    section: compilation.section,
    semester: compilation.semester,
    status: (compilation.status === "locked" ? "locked" : "published") as "locked" | "published",
    publishedAt: compilation.publishedAt || new Date().toISOString(),
    student: {
      id: row.studentId,
      fullName: row.fullName,
      rollNumber: row.rollNo,
      admissionNumber: row.admissionNo,
    },
    attendance: {
      presentDays: row.attendancePresentDays ?? 0,
      totalDays: row.attendanceTotalDays ?? 0,
      percentage: row.attendancePercent,
    },
    subjects: row.subjectMarks,
    totals: {
      obtainedMarks: row.obtainedTotal,
      maxMarks: row.maxTotal,
      percentage: row.overallPercentage,
      overallGrade: row.overallGrade,
      sgpa: row.sgpa,
      resultStatus: row.resultStatus,
      rank: row.rank,
      sectionSize: compilation.students.length,
    },
    standingTag: row.standingTag,
    classTeacherRemark: row.classTeacherRemark,
    classTeacherName: compilation.submittedBy || fallbackTeacherName || "Class Teacher",
    hodName: compilation.reviewedBy || "Head of Department",
    hodRemarks: compilation.hodRemarks,
  }
}


