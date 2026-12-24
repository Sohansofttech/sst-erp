import assert from "node:assert/strict"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import test from "node:test"
import { NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { calculateAttendance } from "@/lib/services/attendance-calculator"

const ROOT = process.cwd()
const SCA_INST_ID = "9b16966d-b271-4578-a26b-ecd6a1be51b9"
const SUMIT_TEACHER_ID = "d2509a97-f344-4e3c-ba18-f4f25342d2e6"
const SUMIT_USER_ID = "1d8eb2f2-8e06-4862-884e-c45a620ec4d2"

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8")
}

async function runWithMockTeacherRole<T>(
  activeRole: "teacher" | "class_teacher" | "hod",
  fn: () => Promise<T>
): Promise<T> {
  const originalLoad = (Module as any)._load
  const teacherRow = await prisma.teachers.findUniqueOrThrow({
    where: { id: SUMIT_TEACHER_ID },
  })
  const userRow = await prisma.users.findUniqueOrThrow({
    where: { id: SUMIT_USER_ID },
  })
  const instRow = await prisma.institutions.findUniqueOrThrow({
    where: { id: SCA_INST_ID },
  })

  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "@/lib/auth/teacher-session") {
      const actual = originalLoad.apply(this, [request, ...args])
      return {
        ...actual,
        verifyTeacherSession: async () => ({
          teacherId: SUMIT_TEACHER_ID,
          userId: SUMIT_USER_ID,
          institutionId: SCA_INST_ID,
          institutionSlug: instRow.slug,
          activeRole,
        }),
        getTeacherSessionToken: async () => "e2e-mock-token",
        getTeacherSession: async () => ({
          teacher: teacherRow,
          user: userRow,
          institution: instRow,
          activeRole,
          availableRoles: ["teacher", "class_teacher", "hod"],
          homeroomClass: "1st PUC - Section A",
        }),
      }
    }
    if (request === "@/lib/auth/session") {
      return { getSession: async () => null }
    }
    if (request === "next/headers") {
      return {
        cookies: async () => ({ get: () => undefined }),
        headers: async () => new Headers(),
      }
    }
    return originalLoad.apply(this, [request, ...args])
  }

  try {
    return await fn()
  } finally {
    ;(Module as any)._load = originalLoad
  }
}

test("Item 1 & 2 & 3 (Live DB - Teacher): Normalized Section/Subject matching, Zero rejected IA artifact, Assignment sorting & unlocked active status", async () => {
  await runWithMockTeacherRole("teacher", async () => {
    const svc = await import(`../lib/services/teacher.service?t=${Date.now()}`)

    // 1. Attendance Class & Subject dropdown alignment
    const [classAllocs, subjectAllocs] = await Promise.all([
      svc.getClassAllocations(),
      svc.getSubjectAllocations(),
    ])
    const firstPucClass = classAllocs.find(
      (c: any) => c.className === "1st PUC" && c.section === "A"
    )
    assert.ok(firstPucClass, "1st PUC - Section A should exist in getClassAllocations")
    assert.equal(firstPucClass.sectionId, "sec-10a")
    assert.ok(firstPucClass.studentCount > 0, "1st PUC - Section A should show live student count")

    const matchingSubjects = subjectAllocs.filter(
      (s: any) => s.sectionId === firstPucClass.sectionId
    )
    assert.ok(matchingSubjects.length > 0, "Subject dropdown must find subjects for 1st PUC - Section A")

    // 2. IA Recheck & Corrections: no phantom HoD returned/rejected cards
    const assessments = await svc.getInternalAssessments()
    const rejectedOrReturned = assessments.filter((a: any) => a.status === "returned" || a.status === "rejected")
    assert.equal(rejectedOrReturned.length, 0, "No legacy HoD rejected IA should appear")

    // 3. Assignments: active past-due stays published (not locked), submissions sort submitted/graded before pending
    const assignments = await svc.getAssignments()
    const newtonAsg = assignments.find((a: any) => /Newton's Laws/i.test(a.title))
    assert.ok(newtonAsg, "Newton's Laws assignment should exist")
    assert.notEqual(newtonAsg.status, "closed", "Past-due assignment must not falsely lock")

    const subs = await svc.getAssignmentSubmissions(newtonAsg.id)
    assert.ok(subs.length > 0)
    assert.notEqual(subs[0].status, "pending", "Submitted/graded rows must sort ahead of pending rows")
  })
})

test("Attendance periodNumber DB E2E: Multi-period same-subject saves without overwriting, counts accurately, shows in Full-Day Report, and cleans up", async () => {
  const testDate = "2026-12-29"
  const dateStart = new Date(`${testDate}T00:00:00.000Z`)
  const dateEnd = new Date(`${testDate}T23:59:59.999Z`)
  let physicsSubjectId = ""
  const testStudentIds: string[] = []

  try {
    await runWithMockTeacherRole("teacher", async () => {
      const svc = await import(`../lib/services/teacher.service?t=${Date.now()}`)
      const subjects = await svc.getSubjectAllocations()
      const phys = subjects.find((s: any) => s.sectionId === "sec-10a" && /physics/i.test(s.subjectName))
      assert.ok(phys, "Physics allocation for sec-10a required")
      physicsSubjectId = phys.subjectId

      const roster = await svc.getSectionStudents("sec-10a")
      assert.ok(roster.length >= 2)
      const s1 = roster[0]
      const s2 = roster[1]
      testStudentIds.push(s1.studentId, s2.studentId)

      // Save Period 1 = present for both
      const p1 = await svc.submitAttendance({
        institutionId: SCA_INST_ID,
        academicYearId: phys.academicYearId,
        classId: phys.classId,
        className: phys.className,
        sectionId: "sec-10a",
        section: "A",
        subjectId: physicsSubjectId,
        subjectName: phys.subjectName,
        date: testDate,
        period: 1,
        status: "submitted",
        records: [
          { studentId: s1.studentId, rollNo: s1.rollNo, studentName: s1.fullName, status: "present" },
          { studentId: s2.studentId, rollNo: s2.rollNo, studentName: s2.fullName, status: "present" },
        ],
      })
      assert.equal(p1.period, 1)

      // Save Period 2 on SAME date and SAME subject = s1 absent, s2 late
      const p2 = await svc.submitAttendance({
        institutionId: SCA_INST_ID,
        academicYearId: phys.academicYearId,
        classId: phys.classId,
        className: phys.className,
        sectionId: "sec-10a",
        section: "A",
        subjectId: physicsSubjectId,
        subjectName: phys.subjectName,
        date: testDate,
        period: 2,
        status: "submitted",
        records: [
          { studentId: s1.studentId, rollNo: s1.rollNo, studentName: s1.fullName, status: "absent" },
          { studentId: s2.studentId, rollNo: s2.rollNo, studentName: s2.fullName, status: "late" },
        ],
      })
      assert.equal(p2.period, 2)

      // Verify both DB rows coexist independently via periodNumber
      const dbRows = await prisma.attendance_records.findMany({
        where: {
          institutionId: SCA_INST_ID,
          studentId: { in: testStudentIds },
          subjectId: physicsSubjectId,
          date: { gte: dateStart, lte: dateEnd },
        },
        orderBy: [{ studentId: "asc" }, { periodNumber: "asc" }],
      })
      assert.equal(dbRows.length, 4, "2 students x 2 periods = 4 independent rows")
      const s1Rows = dbRows.filter((r: any) => r.studentId === s1.studentId)
      assert.equal(s1Rows.length, 2)
      assert.equal(s1Rows[0].periodNumber, 1)
      assert.equal(s1Rows[0].status, "PRESENT")
      assert.equal(s1Rows[1].periodNumber, 2)
      assert.equal(s1Rows[1].status, "ABSENT")

      // Verify attendance calculator does NOT deduplicate different periodNumbers on same date+subject
      const calcS1 = calculateAttendance(
        s1Rows.map((r: any) => ({
          studentId: r.studentId,
          subjectId: r.subjectId,
          date: r.date,
          status: r.status,
          periodNumber: r.periodNumber,
        }))
      )
      assert.equal(calcS1.countableSessions, 2)
      assert.equal(calcS1.percentage, 50)
    })

    // Verify Class Teacher Full-Day Report displays both P1 and P2 columns for Physics on that date
    await runWithMockTeacherRole("class_teacher", async () => {
      const svc = await import(`../lib/services/teacher.service?t=${Date.now()}`)
      const report = await svc.getClassTeacherDailyAttendanceReport(testDate)
      assert.equal(report.className, "1st PUC")
      const physCols = report.columns.filter((c: any) => c.subjectId === physicsSubjectId)
      assert.equal(physCols.length, 2, "Both Physics P1 and P2 columns must appear")
      const r1 = report.rows.find((r: any) => r.studentId === testStudentIds[0])!
      const r2 = report.rows.find((r: any) => r.studentId === testStudentIds[1])!
      assert.equal(r1.cells[physCols[0].key].status, "present")
      assert.equal(r1.cells[physCols[1].key].status, "absent")
      assert.equal(r2.cells[physCols[1].key].status, "late")
    })
  } finally {
    if (testStudentIds.length > 0 && physicsSubjectId) {
      await prisma.attendance_records.deleteMany({
        where: {
          institutionId: SCA_INST_ID,
          studentId: { in: testStudentIds },
          subjectId: physicsSubjectId,
          date: { gte: dateStart, lte: dateEnd },
        },
      })
      await prisma.audit_logs.deleteMany({
        where: {
          institutionId: SCA_INST_ID,
          entityType: "ATTENDANCE_SESSION",
          entityId: { contains: testDate.replace(/-/g, "") },
        },
      })
    }
  }
})

test("Items 6 & 7 (Live DB - Class Teacher & Student): Save Section Result Draft works, Full-Day Attendance reads non-midnight rows, and real 1st PUC class name shows", async () => {
  await runWithMockTeacherRole("class_teacher", async () => {
    const svc = await import(`../lib/services/teacher.service?t=${Date.now()}`)

    // Full-Day Attendance default initial load (no dateStr) falls back to latest marked date (2026-12-09)
    const defaultReport = await svc.getClassTeacherDailyAttendanceReport()
    assert.equal(defaultReport.className, "1st PUC")
    const defaultMarkedCells = defaultReport.rows.reduce(
      (sum: number, row: any) =>
        sum + Object.values(row.cells).filter((c: any) => c.status !== "unmarked").length,
      0
    )
    assert.ok(
      defaultMarkedCells > 0,
      "Default Full-Day Attendance load should fall back to latest marked date with non-empty attendance cells"
    )

    // Full-Day Attendance on 2026-12-05 (Saturday: all scheduled subjects marked -> real Present/Absent KPI counts)
    const satReport = await svc.getClassTeacherDailyAttendanceReport("2026-12-05")
    assert.ok(
      satReport.summary.presentCount > 0 && satReport.summary.absentCount > 0,
      "2026-12-05 should compute real Full-Day Present & Absent KPI totals"
    )

    // Full-Day Attendance on 2026-12-09 (seeded non-midnight timestamps)
    const pastReport = await svc.getClassTeacherDailyAttendanceReport("2026-12-09")
    assert.equal(pastReport.className, "1st PUC")
    assert.equal(pastReport.section, "A")
    assert.ok(pastReport.columns.length > 0)
    const markedCells = pastReport.rows.reduce(
      (sum: number, row: any) =>
        sum +
        Object.values(row.cells).filter((c: any) => c.status !== "unmarked").length,
      0
    )
    assert.ok(markedCells > 0, "Non-midnight attendance records on 2026-12-09 must render instead of Pending")

    // Dashboard & Section Results
    const dash = await svc.getClassTeacherDashboardData()
    assert.ok(dash.sectionResultSummary)
    assert.ok(
      dash.sectionResultSummary.subjectsReadyCount >= 2,
      `Expected >=2 ready subjects, got ${dash.sectionResultSummary.subjectsReadyCount}`
    )

    const ws = await svc.getSectionResultsWorkspaceData()
    assert.ok(ws.compilation)
    assert.equal(ws.compilation.className, "1st PUC")

    // Save Draft & Remarks without failing or polluting DB
    const saved = await svc.saveSectionResultDraft({
      examScheduleId: ws.compilation.examScheduleId,
      sectionId: ws.compilation.sectionId,
      overallNote: ws.compilation.overallNote || "",
      entries: ws.compilation.students.map((s: any) => ({
        studentId: s.studentId,
        standingTag: s.standingTag,
        classTeacherRemark: s.classTeacherRemark,
      })),
    })
    assert.equal(saved.className, "1st PUC")
  })
})

test("Items 4, 5, 8, 9 & Card Rule: UI labels, duplicate removal, and student portal attendance API", async () => {
  const resultsUi = readRepoFile("app/campus/[slug]/teacher/results/results-client.tsx")
  assert.match(resultsUi, /Send to HoD for Approval/)
  assert.match(resultsUi, /Published to Students/)
  assert.match(resultsUi, /Finalized &amp; Locked|Finalized & Locked/)
  assert.doesNotMatch(resultsUi, /Submit for Moderation/)
  assert.doesNotMatch(resultsUi, /Permitted Registers/)

  const ttUi = readRepoFile("app/campus/[slug]/teacher/timetable/timetable-client.tsx")
  assert.doesNotMatch(ttUi, /aria-label="Highlight scheduled slot"/)

  const ctDashUi = readRepoFile("app/campus/[slug]/teacher/class-teacher/class-teacher-client.tsx")
  assert.doesNotMatch(ctDashUi, /Roster Directory/)
  assert.doesNotMatch(ctDashUi, /Open Parent Broadcasts/)
  assert.doesNotMatch(ctDashUi, /label="Attendance Defaulters"/)
  assert.doesNotMatch(ctDashUi, /label="Pending Leaves"/)

  const ctStuUi = readRepoFile("app/campus/[slug]/teacher/class-teacher/students/students-client.tsx")
  assert.doesNotMatch(ctStuUi, /Shortage Watch/)
  assert.doesNotMatch(ctStuUi, /Below 80% threshold/)

  const secResUi = readRepoFile("app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx")
  assert.match(secResUi, /Marks Pending/)

  // Verify student attendance route computes accurately with periodNumber
  const student = await prisma.students.findFirstOrThrow({
    where: { institutionId: SCA_INST_ID, currentSemester: 1, currentSection: "A", status: "ACTIVE" },
    select: { id: true, userId: true },
  })
  const originalLoad = (Module as any)._load
  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "@/lib/auth/session") {
      return {
        requireAuth: async () => ({
          userId: student.userId,
          studentId: student.id,
          institutionId: SCA_INST_ID,
          role: "STUDENT",
        }),
        UnauthorizedError: class extends Error {},
        ForbiddenError: class extends Error {},
      }
    }
    return originalLoad.apply(this, [request, ...args])
  }
  try {
    const route = await import(`../app/api/student/attendance/route?t=${Date.now()}`)
    const res = await route.GET(new NextRequest("http://localhost/api/student/attendance"))
    assert.equal(res.status, 200)
    const json = await res.json()
    assert.ok(json.success)
    assert.ok(json.data.summary)
  } finally {
    ;(Module as any)._load = originalLoad
  }
})
