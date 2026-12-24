import crypto from "node:crypto"
import db from "@/lib/db"
import { calculateAttendance, type RawAttendanceRecord } from "@/lib/services/attendance-calculator"
import { resolveGradeFromScales, type DbGradingScaleBand } from "@/lib/academics/school-grading"
import { isSchoolInstitutionId } from "@/lib/security/school-gate"
import type { ApprovalStatus } from "@/types/common"
import type {
  SectionResultAuditEntry,
  SectionResultCompilation,
  SectionResultStatus,
  SectionStudentCompiledRow,
  SectionStudentSubjectMark,
  SectionSubjectStatus,
  StandingTag,
  StudentReportCard,
} from "@/types/teacher"

export function deterministicApprovalUuid(prefix: string, rawId: string): string {
  const hash = crypto.createHash("sha256").update(`${prefix}:${rawId}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x40
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export function makeSectionResultKey(
  examScheduleId: string,
  semester: number,
  section: string
): string {
  const cleanSec = String(section || "A").trim().toUpperCase() || "A"
  return `${examScheduleId}::${Number(semester || 1)}::${cleanSec}`
}

export function parseSectionResultKey(key: string): {
  examScheduleId: string
  semester: number
  section: string
} | null {
  const parts = String(key || "").split("::")
  if (parts.length !== 3) return null
  const [examScheduleId, semRaw, sectionRaw] = parts
  const semester = Number(semRaw)
  if (!examScheduleId || !Number.isFinite(semester) || !sectionRaw) return null
  return {
    examScheduleId: examScheduleId.trim(),
    semester,
    section: sectionRaw.trim().toUpperCase(),
  }
}

export function resolveGradeDetails(
  totalMarks: number | null,
  maxMarks: number,
  isAbsent: boolean,
  options?: { scales?: DbGradingScaleBand[] | null; minPassPercentage?: number }
): { grade: string; gradePoint: number; isPassed: boolean; percentage: number | null } {
  if (isAbsent) {
    return { grade: "AB", gradePoint: 0, isPassed: false, percentage: 0 }
  }
  if (totalMarks === null || maxMarks <= 0) {
    return { grade: "-", gradePoint: 0, isPassed: false, percentage: null }
  }
  const pct = Math.round((totalMarks / maxMarks) * 1000) / 10
  const matched = resolveGradeFromScales(
    pct,
    options?.scales,
    options?.minPassPercentage
  )
  return {
    grade: matched.grade,
    gradePoint: matched.gradePoint,
    isPassed: matched.isPassing,
    percentage: pct,
  }
}

/**
 * Reconciles a subject register's moderation & publication status so a register
 * can NEVER show "Moderation: Draft" and "Publication: Published" at the same time.
 */
export function reconcileRegisterStatuses(params: {
  rawModStatus?: string | null
  rawPubStatus?: string | null
  hasModRecord: boolean
  hasPubRecord: boolean
  isSchedulePublished: boolean
  hasPersistedMarks: boolean
  coveringSectionStatus?: SectionResultStatus | null
}): {
  entryStatus: ApprovalStatus
  publicationStatus: "draft" | "published" | "locked"
} {
  const modLower = String(params.rawModStatus || "").toLowerCase()
  const pubLower = String(params.rawPubStatus || "").toLowerCase()
  const secStatus = params.coveringSectionStatus

  // 1. Section-level lock or subject-level lock always wins
  if (pubLower === "locked" || modLower === "locked" || secStatus === "locked") {
    return { entryStatus: "locked", publicationStatus: "locked" }
  }

  // 2. Explicit publication (per-subject RESULT_PUBLICATION or published SECTION_RESULT)
  const isSubjectExplicitlyPublished =
    params.hasPubRecord &&
    (pubLower === "approved" || pubLower === "published")
  const isSectionPublished = secStatus === "published"

  if (isSubjectExplicitlyPublished || (isSectionPublished && params.hasPersistedMarks)) {
    return {
      entryStatus: modLower === "locked" ? "locked" : "approved",
      publicationStatus: "published",
    }
  }

  // 3. Legacy admin batch publish: schedule is published AND marks exist AND no moderation draft/submitted/returned record exists
  if (
    params.isSchedulePublished &&
    params.hasPersistedMarks &&
    !params.hasModRecord &&
    (!secStatus || isSectionPublished)
  ) {
    return { entryStatus: "approved", publicationStatus: "published" }
  }

  // 4. Otherwise NOT published — determine moderation status strictly
  let entryStatus: ApprovalStatus = "draft"
  if (modLower === "approved" || secStatus === "approved") {
    entryStatus = "approved"
  } else if (modLower === "pending" || modLower === "submitted" || modLower === "in_review") {
    entryStatus = "submitted"
  } else if (modLower === "returned" || modLower === "rejected") {
    entryStatus = "returned"
  }

  return { entryStatus, publicationStatus: "draft" }
}

export function normalizeSectionStatus(raw?: string | null): SectionResultStatus {
  const s = String(raw || "DRAFT").toUpperCase()
  if (s === "SUBMITTED" || s === "PENDING" || s === "IN_REVIEW") return "submitted"
  if (s === "RETURNED" || s === "REJECTED") return "returned"
  if (s === "APPROVED") return "approved"
  if (s === "PUBLISHED") return "published"
  if (s === "LOCKED") return "locked"
  return "draft"
}

export function suggestDefaultStanding(
  attendancePercent: number | null,
  overallPercentage: number,
  failedCount: number,
  evaluatedSubjectsCount: number
): StandingTag {
  if (
    (attendancePercent !== null && attendancePercent < 75) ||
    failedCount >= 2 ||
    (evaluatedSubjectsCount > 0 && overallPercentage < 40)
  ) {
    return "Parent Meeting"
  }
  if (failedCount === 1 || (evaluatedSubjectsCount > 0 && overallPercentage < 55)) {
    return "Remedial Support"
  }
  if (
    (attendancePercent !== null && attendancePercent < 82) ||
    (evaluatedSubjectsCount > 0 && overallPercentage < 65)
  ) {
    return "Academic Watch"
  }
  return "Good Standing"
}

export function buildSmartTeacherRemark(params: {
  studentName: string
  overallPercentage: number
  attendancePercent: number | null
  failedSubjects: string[]
  evaluatedCount: number
  totalSubjectsCount: number
  standingTag: StandingTag
}): string {
  if (params.evaluatedCount === 0) {
    return "Subject marks pending compilation."
  }
  const firstName = params.studentName.split(" ")[0] || "Student"
  const attNote =
    params.attendancePercent !== null && params.attendancePercent < 75
      ? ` Attendance (${params.attendancePercent}%) is below the 75% norm.`
      : ""

  if (params.failedSubjects.length > 0) {
    const subList = params.failedSubjects.slice(0, 2).join(", ")
    return `${firstName} needs focused remedial practice in ${subList} (${params.overallPercentage}% aggregate).${attNote}`.trim()
  }

  if (params.overallPercentage >= 85) {
    return `Excellent all-round performance by ${firstName} (${params.overallPercentage}%). Commendable consistency across subjects.${attNote}`.trim()
  }
  if (params.overallPercentage >= 70) {
    return `Good academic progress by ${firstName} (${params.overallPercentage}%). Keep up the steady effort.${attNote}`.trim()
  }
  if (params.overallPercentage >= 50) {
    return `Satisfactory performance (${params.overallPercentage}%). Consistent revision will help improve further.${attNote}`.trim()
  }
  if (params.standingTag === "Parent Meeting") {
    return `Parent conference advised to review academic progress (${params.overallPercentage}%) and support plan.${attNote}`.trim()
  }
  return `Requires closer academic supervision and regular practice (${params.overallPercentage}%).${attNote}`.trim()
}

export function compileSectionResultData(params: {
  institutionId: string
  academicYearId: string
  academicYearName: string
  examSchedule: {
    id: string
    title: string
    examType: string
    semester: number
    startDate: Date
    endDate: Date
    isPublished: boolean
  }
  classId: string
  className: string
  sectionId: string
  section: string
  students: Array<{
    id: string
    rollNumber: string
    admissionNumber: string
    firstName: string
    lastName: string
  }>
  subjects: Array<{
    id: string
    code: string | null
    name: string
    credits: number
    teacherName?: string
  }>
  examResults: Array<{
    studentId: string
    subjectId: string
    internalMarks: number
    externalMarks: number
    totalMarks: number
    maxMarks: number
    grade: string
    gradePoint: number
    credits: number
    isPassed: boolean
  }>
  modMap: Map<string, any>
  pubMap: Map<string, any>
  attendanceRecords: Array<{
    studentId: string
    status: string
    date: Date
    subjectId: string
    periodNumber?: number | null
  }>
  standingMap: Map<string, { standing: StandingTag; remark?: string }>
  savedSectionMeta: {
    dbStatus?: string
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
    studentRemarks?: Record<string, string>
    standingTags?: Record<string, StandingTag>
    statusHistory?: SectionResultAuditEntry[]
  } | null
  dbAuditLogs: Array<{
    id: string
    createdAt: Date
    actorUserId: string | null
    action: string
    oldValuesJson: string | null
    newValuesJson: string | null
    actorUser?: { fullName?: string | null; name?: string | null; role?: string | null } | null
  }>
}): SectionResultCompilation {
  const key = makeSectionResultKey(
    params.examSchedule.id,
    params.examSchedule.semester,
    params.section
  )
  const sectionStatus: SectionResultStatus = normalizeSectionStatus(
    params.savedSectionMeta?.dbStatus
  )

  const studentSet = new Set(params.students.map((s) => s.id))
  const resultsBySubject = new Map<string, typeof params.examResults>()
  const resultByStudentSubject = new Map<string, (typeof params.examResults)[number]>()

  for (const r of params.examResults) {
    if (!studentSet.has(r.studentId)) continue
    resultByStudentSubject.set(`${r.studentId}_${r.subjectId}`, r)
    const list = resultsBySubject.get(r.subjectId) || []
    list.push(r)
    resultsBySubject.set(r.subjectId, list)
  }

  const attendanceByStudent = new Map<string, RawAttendanceRecord[]>()
  for (const rec of params.attendanceRecords) {
    const arr = attendanceByStudent.get(rec.studentId) || []
    arr.push(rec)
    attendanceByStudent.set(rec.studentId, arr)
  }

  const totalStudents = params.students.length

  const subjectStatuses: SectionSubjectStatus[] = params.subjects.map((sub) => {
    const entryId = `re-${params.examSchedule.id}-${sub.id}`
    const modMeta = params.modMap.get(entryId)
    const pubMeta = params.pubMap.get(entryId)
    const subResults = resultsBySubject.get(sub.id) || []
    const enteredCount = subResults.length
    const maxTheoryMarks = Number(modMeta?.maxTheoryMarks ?? 70)
    const maxPracticalMarks = Number(modMeta?.maxPracticalMarks ?? 30)
    const maxTotalMarks = Number(subResults[0]?.maxMarks ?? maxTheoryMarks + maxPracticalMarks)

    const reconciled = reconcileRegisterStatuses({
      rawModStatus: modMeta?.dbStatus,
      rawPubStatus: pubMeta?.dbStatus,
      hasModRecord: Boolean(modMeta),
      hasPubRecord: Boolean(pubMeta),
      isSchedulePublished: params.examSchedule.isPublished,
      hasPersistedMarks: enteredCount > 0,
      coveringSectionStatus: sectionStatus,
    })

    const presentScores = subResults
      .filter((r) => r.grade !== "AB")
      .map((r) => Number(r.totalMarks || 0))
    const passedCount = subResults.filter((r) => r.isPassed && r.grade !== "AB").length

    return {
      subjectId: sub.id,
      subjectCode: sub.code || "SUB",
      subjectName: sub.name,
      credits: Number(sub.credits || 4),
      teacherName: sub.teacherName || "Subject Faculty",
      resultEntryId: entryId,
      maxTheoryMarks,
      maxPracticalMarks,
      maxTotalMarks,
      enteredCount,
      totalStudents,
      entryStatus: reconciled.entryStatus,
      publicationStatus: reconciled.publicationStatus,
      averageMarks:
        presentScores.length > 0
          ? Math.round(
              (presentScores.reduce((a, b) => a + b, 0) / presentScores.length) * 10
            ) / 10
          : null,
      passRate:
        enteredCount > 0 ? Math.round((passedCount / enteredCount) * 1000) / 10 : null,
      highestMarks: presentScores.length > 0 ? Math.max(...presentScores) : null,
    }
  })

  const subMetaById = new Map(subjectStatuses.map((s) => [s.subjectId, s]))

  // Build student rows (ranks calculated after sorting by overallPercentage)
  const rawStudentRows: SectionStudentCompiledRow[] = params.students.map((st) => {
    const fullName = `${st.firstName} ${st.lastName}`.trim()
    const attRecs = attendanceByStudent.get(st.id) || []
    const attCalc = calculateAttendance(attRecs)
    const attendancePercent = attCalc.hasData ? attCalc.percentage : null

    const subjectMarks: SectionStudentSubjectMark[] = params.subjects.map((sub) => {
      const sMeta = subMetaById.get(sub.id)!
      const res = resultByStudentSubject.get(`${st.id}_${sub.id}`)
      const entryId = sMeta.resultEntryId
      const modMeta = params.modMap.get(entryId)
      const rowRemark = modMeta?.rowRemarks?.[st.id]

      if (!res) {
        return {
          subjectId: sub.id,
          subjectCode: sMeta.subjectCode,
          subjectName: sub.name,
          credits: sMeta.credits,
          theoryMarks: null,
          practicalMarks: null,
          maxTheoryMarks: sMeta.maxTheoryMarks,
          maxPracticalMarks: sMeta.maxPracticalMarks,
          totalMarks: null,
          maxMarks: sMeta.maxTotalMarks,
          percentage: null,
          grade: "—",
          gradePoint: 0,
          isAbsent: false,
          isPassed: false,
          remarks: rowRemark || undefined,
        }
      }

      const isAbsent = res.grade === "AB"
      const totalMarks = isAbsent ? null : Number(res.totalMarks ?? 0)
      const maxMarks = Number(res.maxMarks || sMeta.maxTotalMarks || 100)
      const gradeInfo = resolveGradeDetails(totalMarks, maxMarks, isAbsent)

      return {
        subjectId: sub.id,
        subjectCode: sMeta.subjectCode,
        subjectName: sub.name,
        credits: sMeta.credits,
        theoryMarks: isAbsent ? null : Number(res.externalMarks ?? 0),
        practicalMarks: isAbsent ? null : Number(res.internalMarks ?? 0),
        maxTheoryMarks: sMeta.maxTheoryMarks,
        maxPracticalMarks: sMeta.maxPracticalMarks,
        totalMarks,
        maxMarks,
        percentage: gradeInfo.percentage,
        grade: gradeInfo.grade,
        gradePoint: gradeInfo.gradePoint,
        isAbsent,
        isPassed: gradeInfo.isPassed,
        remarks: rowRemark || (gradeInfo.isPassed ? "Pass" : isAbsent ? "Absent" : "Needs Review"),
      }
    })

    const evaluatedMarks = subjectMarks.filter((m) => m.totalMarks !== null || m.isAbsent)
    const obtainedTotal = evaluatedMarks.reduce(
      (sum, m) => sum + (m.isAbsent ? 0 : m.totalMarks || 0),
      0
    )
    const maxTotal = evaluatedMarks.reduce((sum, m) => sum + m.maxMarks, 0)
    const overallPercentage =
      maxTotal > 0 ? Math.round((obtainedTotal / maxTotal) * 1000) / 10 : 0
    const overallGradeInfo = resolveGradeDetails(obtainedTotal, maxTotal, false)

    const totalCredits = evaluatedMarks.reduce((sum, m) => sum + m.credits, 0)
    const weightedPoints = evaluatedMarks.reduce(
      (sum, m) => sum + m.gradePoint * m.credits,
      0
    )
    const sgpa =
      totalCredits > 0 ? Math.round((weightedPoints / totalCredits) * 100) / 100 : 0

    const failedSubjects = evaluatedMarks
      .filter((m) => !m.isPassed)
      .map((m) => m.subjectName)

    const resultStatus: SectionStudentCompiledRow["resultStatus"] =
      evaluatedMarks.length === 0
        ? "INCOMPLETE"
        : evaluatedMarks.length < params.subjects.length
          ? failedSubjects.length > 0
            ? "NEEDS_REVIEW"
            : "INCOMPLETE"
          : failedSubjects.length === 0
            ? "PASS"
            : "FAIL"

    const savedStanding = params.savedSectionMeta?.standingTags?.[st.id]
    const existingStanding = params.standingMap.get(st.id)
    const standingTag: StandingTag =
      savedStanding ||
      existingStanding?.standing ||
      suggestDefaultStanding(
        attendancePercent,
        overallPercentage,
        failedSubjects.length,
        evaluatedMarks.length
      )

    const savedRemark = params.savedSectionMeta?.studentRemarks?.[st.id]
    const classTeacherRemark =
      savedRemark !== undefined
        ? savedRemark
        : existingStanding?.remark ||
          buildSmartTeacherRemark({
            studentName: fullName,
            overallPercentage,
            attendancePercent,
            failedSubjects,
            evaluatedCount: evaluatedMarks.length,
            totalSubjectsCount: params.subjects.length,
            standingTag,
          })

    return {
      studentId: st.id,
      rollNo: st.rollNumber,
      admissionNo: st.admissionNumber,
      fullName,
      attendancePercent,
      attendancePresentDays: Math.round(attCalc.attendedCredits),
      attendanceTotalDays: attCalc.countableSessions,
      subjectMarks,
      obtainedTotal,
      maxTotal,
      overallPercentage,
      overallGrade: evaluatedMarks.length > 0 ? overallGradeInfo.grade : "—",
      sgpa,
      resultStatus,
      rank: null,
      standingTag,
      classTeacherRemark,
    }
  })

  // Assign dense/competition rank to students who have at least 1 evaluated subject & passed
  const rankCandidates = rawStudentRows
    .filter((r) => r.subjectMarks.some((m) => m.totalMarks !== null || m.isAbsent))
    .sort((a, b) => b.overallPercentage - a.overallPercentage || b.obtainedTotal - a.obtainedTotal)

  const rankByStudentId = new Map<string, number>()
  let currentRank = 0
  let prevPct = -1
  for (let i = 0; i < rankCandidates.length; i++) {
    const c = rankCandidates[i]
    if (c.overallPercentage !== prevPct) {
      currentRank = i + 1
      prevPct = c.overallPercentage
    }
    rankByStudentId.set(c.studentId, currentRank)
  }

  const students: SectionStudentCompiledRow[] = rawStudentRows
    .map((r) => ({
      ...r,
      rank: rankByStudentId.get(r.studentId) ?? null,
    }))
    .sort((a, b) =>
      String(a.rollNo).localeCompare(String(b.rollNo), undefined, { numeric: true })
    )

  const evaluatedStudents = students.filter((s) =>
    s.subjectMarks.some((m) => m.totalMarks !== null || m.isAbsent)
  )
  const passedStudents = evaluatedStudents.filter((s) => s.resultStatus === "PASS").length
  const failedStudents = evaluatedStudents.filter(
    (s) => s.resultStatus === "FAIL" || s.resultStatus === "NEEDS_REVIEW"
  ).length
  const incompleteStudents = students.length - evaluatedStudents.length
  const passRate =
    evaluatedStudents.length > 0
      ? Math.round((passedStudents / evaluatedStudents.length) * 1000) / 10
      : 0
  const partialPassedStudents = evaluatedStudents.filter((s) => {
    const entered = s.subjectMarks.filter((m) => m.totalMarks !== null || m.isAbsent)
    return entered.length > 0 && entered.every((m) => m.isPassed)
  }).length
  const partialPassRate =
    evaluatedStudents.length > 0
      ? Math.round((partialPassedStudents / evaluatedStudents.length) * 1000) / 10
      : 0
  const classAveragePercent =
    evaluatedStudents.length > 0
      ? Math.round(
          (evaluatedStudents.reduce((acc, s) => acc + s.overallPercentage, 0) /
            evaluatedStudents.length) *
            10
        ) / 10
      : 0
  const isPartialCompilation =
    subjectStatuses.length > 0 &&
    subjectStatuses.filter(
      (s) =>
        s.totalStudents > 0 &&
        s.enteredCount > 0 &&
        (s.entryStatus !== "draft" || s.enteredCount >= s.totalStudents)
    ).length < subjectStatuses.length
  const subjectsReadyCount = subjectStatuses.filter(
    (s) =>
      s.totalStudents > 0 &&
      s.enteredCount > 0 &&
      (s.entryStatus !== "draft" || s.enteredCount >= s.totalStudents)
  ).length

  // Merge DB audit logs and stored statusHistory
  const auditEntries: SectionResultAuditEntry[] = []
  const seenAuditIds = new Set<string>()
  for (const log of params.dbAuditLogs) {
    let oldSt: string | undefined
    let newSt = sectionStatus
    let note: string | undefined
    let actorRole = log.actorUser?.role || "TEACHER"
    let actorName = log.actorUser?.fullName || log.actorUser?.name || "Faculty"
    try {
      const ov = log.oldValuesJson ? JSON.parse(log.oldValuesJson) : null
      const nv = log.newValuesJson ? JSON.parse(log.newValuesJson) : null
      if (ov?.status) oldSt = ov.status
      if (nv?.status) newSt = nv.status
      if (nv?.note || nv?.hodRemarks) note = nv.note || nv.hodRemarks
      if (nv?.actorRole) actorRole = nv.actorRole
      if (nv?.actorName) actorName = nv.actorName
    } catch {}
    seenAuditIds.add(log.id)
    auditEntries.push({
      id: log.id,
      timestamp: log.createdAt.toISOString(),
      actorId: log.actorUserId || "",
      actorName,
      actorRole,
      action: log.action,
      previousStatus: oldSt,
      newStatus: newSt,
      note,
    })
  }
  for (const hist of params.savedSectionMeta?.statusHistory || []) {
    if (!seenAuditIds.has(hist.id)) {
      auditEntries.push(hist)
    }
  }
  auditEntries.sort((a, b) => b.timestamp.localeCompare(a.timestamp))

  return {
    key,
    institutionId: params.institutionId,
    academicYearId: params.academicYearId,
    academicYearName: params.academicYearName,
    examScheduleId: params.examSchedule.id,
    examName: params.examSchedule.title,
    examType: params.examSchedule.examType,
    semester: params.examSchedule.semester,
    classId: params.classId,
    className: params.className,
    sectionId: params.sectionId,
    section: params.section,
    status: sectionStatus,
    overallNote: params.savedSectionMeta?.overallNote,
    hodRemarks: params.savedSectionMeta?.hodRemarks,
    submittedAt: params.savedSectionMeta?.submittedAt,
    submittedBy: params.savedSectionMeta?.submittedBy,
    submittedByUserId: params.savedSectionMeta?.submittedByUserId,
    reviewedAt: params.savedSectionMeta?.reviewedAt,
    reviewedBy: params.savedSectionMeta?.reviewedBy,
    publishedAt: params.savedSectionMeta?.publishedAt,
    publishedBy: params.savedSectionMeta?.publishedBy,
    lockedAt: params.savedSectionMeta?.lockedAt,
    subjects: subjectStatuses,
    students,
    summary: {
      totalStudents: students.length,
      evaluatedStudents: evaluatedStudents.length,
      passedStudents,
      failedStudents,
      incompleteStudents,
      passRate,
      partialPassRate,
      isPartialCompilation,
      classAveragePercent,
      subjectsReadyCount,
      totalSubjectsCount: subjectStatuses.length,
    },
    auditLog: auditEntries,
  }
}

/**
 * Returns the map of examScheduleId -> SectionResultStatus for a student's
 * semester & section so student/parent portals NEVER leak unpublished results.
 */
export async function getSectionResultStatusBySchedule(
  institutionId: string,
  semester: number,
  section: string
): Promise<Map<string, SectionResultStatus>> {
  const rows = await db.approvalRequest.findMany({
    where: {
      institutionId,
      requestType: "SECTION_RESULT",
    },
    select: { status: true, requestedDataJson: true },
  })
  const map = new Map<string, SectionResultStatus>()
  const cleanSection = String(section || "A").trim().toUpperCase()
  for (const row of rows) {
    try {
      const meta = row.requestedDataJson ? JSON.parse(row.requestedDataJson) : null
      if (
        meta?.examScheduleId &&
        Number(meta.semester) === Number(semester) &&
        String(meta.section || "").trim().toUpperCase() === cleanSection
      ) {
        map.set(meta.examScheduleId, normalizeSectionStatus(row.status))
      }
    } catch {}
  }
  return map
}

/**
 * Filters raw ExamResult rows strictly so students & parents see NOTHING
 * unless the covering Section Result (or subject publication) is published/locked.
 */
export async function filterPublishedExamResultsForStudent<
  T extends {
    examScheduleId: string
    subjectId: string
    examSchedule?: { isPublished?: boolean } | null
  }
>(params: {
  institutionId: string
  semester: number
  section: string
  results: T[]
}): Promise<T[]> {
  if (!params.results.length) return []

  const aprRows = await db.approvalRequest.findMany({
    where: {
      institutionId: params.institutionId,
      requestType: { in: ["SECTION_RESULT", "RESULT_MODERATION", "RESULT_PUBLICATION"] },
    },
    select: { id: true, requestType: true, status: true, requestedDataJson: true, createdAt: true, reviewedAt: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  })

  const cleanSection = String(params.section || "A").trim().toUpperCase()
  const sectionStatusBySchedule = new Map<string, SectionResultStatus>()
  const modStatusByEntry = new Map<string, { status: string; ts: string }>()
  const pubStatusByEntry = new Map<string, { status: string; ts: string }>()

  for (const row of aprRows) {
    try {
      const meta = row.requestedDataJson ? JSON.parse(row.requestedDataJson) : null
      if (row.requestType === "SECTION_RESULT") {
        if (
          meta?.examScheduleId &&
          Number(meta.semester) === Number(params.semester) &&
          String(meta.section || "").trim().toUpperCase() === cleanSection
        ) {
          if (!sectionStatusBySchedule.has(meta.examScheduleId)) {
            sectionStatusBySchedule.set(meta.examScheduleId, normalizeSectionStatus(row.status))
          }
        }
        continue
      }
      const key = meta?.resultEntryId || row.id.replace(/^apr-(res|pub)-/, "")
      const ts = String(meta?.updatedAt || row.reviewedAt || row.createdAt || "")
      if (row.requestType === "RESULT_MODERATION") {
        const prev = modStatusByEntry.get(key)
        if (!prev || ts >= prev.ts) {
          modStatusByEntry.set(key, { status: String(row.status || "").toUpperCase(), ts })
        }
      } else if (row.requestType === "RESULT_PUBLICATION") {
        const prev = pubStatusByEntry.get(key)
        if (!prev || ts >= prev.ts) {
          pubStatusByEntry.set(key, { status: String(row.status || "").toUpperCase(), ts })
        }
      }
    } catch {}
  }

  return params.results.filter((r) => {
    const secStatus = sectionStatusBySchedule.get(r.examScheduleId)
    if (secStatus) {
      return secStatus === "published" || secStatus === "locked"
    }
    if (!r.examSchedule?.isPublished) return false
    const entryId = `re-${r.examScheduleId}-${r.subjectId}`
    const pub = pubStatusByEntry.get(entryId)
    if (pub) {
      return ["APPROVED", "PUBLISHED", "LOCKED"].includes(pub.status)
    }
    const mod = modStatusByEntry.get(entryId)
    if (mod && ["DRAFT", "SUBMITTED", "PENDING", "RETURNED", "REJECTED"].includes(mod.status)) {
      return false
    }
    return true
  })
}

/**
 * Returns ONLY published or locked Section Report Cards for a given student within their institution.
 */
export async function getStudentPublishedReportCards(
  institutionId: string,
  studentId: string
): Promise<StudentReportCard[]> {
  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      rollNumber: true,
      admissionNumber: true,
      currentSemester: true,
      currentSection: true,
    },
  })
  if (!student) return []

  const isSchool = await isSchoolInstitutionId(institutionId)
  const [publishedRequests, attendanceRecs, schoolPolicy] = await Promise.all([
    db.approvalRequest.findMany({
      where: {
        institutionId,
        requestType: "SECTION_RESULT",
        status: { in: ["PUBLISHED", "LOCKED"] },
      },
      orderBy: { reviewedAt: "desc" },
    }),
    db.attendanceRecord.findMany({
      where: { institutionId, studentId },
      select: { studentId: true, status: true, date: true, subjectId: true, periodNumber: true },
      take: 1000,
    }),
    isSchool
      ? db.schoolPolicy.findFirst({
          where: { institutionId },
          orderBy: { createdAt: "asc" },
          select: { showRankOnReportCard: true },
        })
      : Promise.resolve(null),
  ])
  const showRank = isSchool ? Boolean(schoolPolicy?.showRankOnReportCard ?? false) : true

  const attCalc = calculateAttendance(attendanceRecs as RawAttendanceRecord[])
  const liveAtt = {
    presentDays: Math.round(attCalc.attendedCredits),
    totalDays: attCalc.countableSessions,
    percentage: attCalc.hasData ? attCalc.percentage : null,
  }

  const reportCards: StudentReportCard[] = []
  for (const req of publishedRequests) {
    try {
      const meta = JSON.parse(req.requestedDataJson || "{}")
      const snapshot = meta.publishedSnapshot as
        | {
            examScheduleId: string
            examName: string
            examType: string
            academicYearName: string
            className: string
            section: string
            semester: number
            classTeacherName: string
            hodName: string
            hodRemarks?: string
            publishedAt: string
            students: SectionStudentCompiledRow[]
          }
        | undefined

      if (!snapshot || !Array.isArray(snapshot.students)) continue
      const row = snapshot.students.find((s) => s.studentId === studentId)
      if (!row) continue

      const status = String(req.status).toUpperCase() === "LOCKED" ? "locked" : "published"
      reportCards.push({
        id: meta.key || req.id,
        examScheduleId: snapshot.examScheduleId,
        examName: snapshot.examName,
        examType: snapshot.examType || "FINAL",
        academicYearName: snapshot.academicYearName || "Academic Year",
        className: snapshot.className,
        section: snapshot.section,
        semester: snapshot.semester,
        status,
        publishedAt: snapshot.publishedAt || req.reviewedAt?.toISOString() || new Date().toISOString(),
        student: {
          id: student.id,
          fullName: `${student.firstName} ${student.lastName}`.trim(),
          rollNumber: student.rollNumber,
          admissionNumber: student.admissionNumber,
        },
        attendance:
          row.attendanceTotalDays && row.attendanceTotalDays > 0
            ? {
                presentDays: row.attendancePresentDays ?? 0,
                totalDays: row.attendanceTotalDays,
                percentage: row.attendancePercent,
              }
            : liveAtt,
        subjects: row.subjectMarks || [],
        totals: {
          obtainedMarks: row.obtainedTotal,
          maxMarks: row.maxTotal,
          percentage: row.overallPercentage,
          overallGrade: row.overallGrade,
          sgpa: row.sgpa,
          resultStatus: row.resultStatus,
          rank: showRank ? row.rank : null,
          sectionSize: snapshot.students.length,
        },
        standingTag: row.standingTag || "Good Standing",
        classTeacherRemark: row.classTeacherRemark || "",
        classTeacherName: snapshot.classTeacherName || meta.submittedBy || "Class Teacher",
        hodName: snapshot.hodName || meta.reviewedBy || "Head of Department",
        hodRemarks: snapshot.hodRemarks || meta.hodRemarks,
      })
    } catch {}
  }

  return reportCards
}
