import assert from "node:assert/strict"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import test from "node:test"

const ROOT = process.cwd()

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8")
}

test("Items 17, 18, 19: On-Duty removed, Timetable Slot removed, Mark All Present + Search + 5 aligned summary cards", () => {
  const attClient = readRepoFile("app/campus/[slug]/teacher/attendance/attendance-client.tsx")
  assert.doesNotMatch(attClient, /value:\s*"on_duty"/)
  assert.doesNotMatch(attClient, /Timetable Slot/)
  assert.doesNotMatch(attClient, /id="att-slot"/)
  assert.match(attClient, /resolveAutoSlots/)
  assert.match(attClient, /aria-label="Live Attendance Summary"/)
  assert.match(attClient, /Unmarked/)
  assert.match(attClient, /Present/)
  assert.match(attClient, /Absent/)
  assert.match(attClient, /Late/)

  // Mark All Present + Search placed inside Student Roll Sheet CardHeader below heading
  const cardTitleIdx = attClient.indexOf("<CardTitle className=\"flex items-center gap-2\">")
  const markAllIdx = attClient.indexOf("Mark All Present")
  const searchIdx = attClient.indexOf("placeholder=\"Search student or roll no...\"")
  assert.ok(cardTitleIdx > 0 && markAllIdx > cardTitleIdx && searchIdx > markAllIdx)

  const dashClient = readRepoFile("app/campus/[slug]/teacher/teacher-dashboard-client.tsx")
  assert.doesNotMatch(dashClient, /value:\s*"on_duty"/)

  const ctLeave = readRepoFile("app/campus/[slug]/teacher/class-teacher/leave-approvals/leave-approvals-client.tsx")
  assert.match(ctLeave, /Approved Leave \(Excused\)/)
  assert.doesNotMatch(ctLeave, /On-Duty/)
})

test("Item 17 & 20 & 21: TeacherService enforces allowed statuses, computes Final Day Status, and persists manual defaulter flags", async () => {
  const originalLoad = (Module as any)._load
  const upserts: any[] = []

  const mockTeacher = {
    id: "tch-1",
    institutionId: "inst-1",
    employeeId: "EMP-1",
    department: "Science",
    designation: "Teacher",
  }
  const mockUser = {
    id: "usr-1",
    institutionId: "inst-1",
    fullName: "Anita Rao",
    name: "Anita Rao",
    email: "anita@school.test",
    isActive: true,
  }

  const dbStub: any = {
    students: {
      findMany: async () => [
        { id: "st-1", rollNumber: "1", admissionNumber: "A1", firstName: "Aarav", lastName: "S" },
        { id: "st-2", rollNumber: "2", admissionNumber: "A2", firstName: "Bhavna", lastName: "K" },
        { id: "st-3", rollNumber: "3", admissionNumber: "A3", firstName: "Chirag", lastName: "M" },
        { id: "st-4", rollNumber: "4", admissionNumber: "A4", firstName: "Divya", lastName: "R" },
      ],
      findFirst: async () => ({
        id: "st-1",
        firstName: "Aarav",
        lastName: "S",
        currentSemester: 1,
        currentSection: "A",
      }),
    },
    timetable_slots: {
      findMany: async () => [
        {
          id: "slot-1",
          subject: { id: "sub-math", code: "MATH", name: "Mathematics" },
          periodConfig: { periodNumber: 1, startTime: "09:00", endTime: "09:45", isBreak: false, type: "TEACHING" },
        },
        {
          id: "slot-2",
          subject: { id: "sub-sci", code: "SCI", name: "Science" },
          periodConfig: { periodNumber: 2, startTime: "09:45", endTime: "10:30", isBreak: false, type: "TEACHING" },
        },
        {
          id: "slot-3",
          subject: { id: "sub-eng", code: "ENG", name: "English" },
          periodConfig: { periodNumber: 3, startTime: "10:45", endTime: "11:30", isBreak: false, type: "TEACHING" },
        },
      ],
    },
    attendance_records: {
      findMany: async () => [
        // st-1: Present + Late + Present => Final Day Status: Present (Late counts as attended)
        { studentId: "st-1", subjectId: "sub-math", status: "PRESENT" },
        { studentId: "st-1", subjectId: "sub-sci", status: "LATE" },
        { studentId: "st-1", subjectId: "sub-eng", status: "PRESENT" },
        // st-2: Absent across all 3 => Final Day Status: Absent
        { studentId: "st-2", subjectId: "sub-math", status: "ABSENT" },
        { studentId: "st-2", subjectId: "sub-sci", status: "ABSENT" },
        { studentId: "st-2", subjectId: "sub-eng", status: "ABSENT" },
        // st-3: Present + Absent + Late => Final Day Status: Partial (2/3)
        { studentId: "st-3", subjectId: "sub-math", status: "PRESENT" },
        { studentId: "st-3", subjectId: "sub-sci", status: "ABSENT" },
        { studentId: "st-3", subjectId: "sub-eng", status: "LATE" },
        // st-4: Only 2 subjects marked => Final Day Status: Pending
        { studentId: "st-4", subjectId: "sub-math", status: "PRESENT" },
        { studentId: "st-4", subjectId: "sub-sci", status: "PRESENT" },
      ],
    },
    academic_years: {
      findFirst: async () => ({
        id: "ay-1",
        name: "2026-27",
        startDate: new Date("2026-04-01"),
        endDate: new Date("2027-03-31"),
      }),
    },
    approval_requests: {
      upsert: async (args: any) => {
        upserts.push(args)
        return args.create
      },
    },
  }

  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "@/lib/prisma") {
      return { prisma: dbStub }
    }
    if (request === "@/lib/auth/teacher-session") {
      const actual = originalLoad.apply(this, [request, ...args])
      const mockSession = {
        teacher: mockTeacher,
        user: mockUser,
        institution: {
          id: "inst-1",
          slug: "school-1",
          code: "SCH1",
          name: "Test School",
          type: "SCHOOL",
        },
        activeRole: "class_teacher",
        availableRoles: ["teacher", "class_teacher"],
        homeroomClass: "Class 1 - A",
      }
      return {
        ...actual,
        verifyTeacherSession: async () => ({
          teacherId: mockTeacher.id,
          userId: mockUser.id,
          institutionId: "inst-1",
          institutionSlug: "school-1",
          activeRole: "class_teacher",
        }),
        getTeacherSessionToken: async () => "mock-token",
        getTeacherSession: async () => mockSession,
      }
    }
    if (request === "@/lib/auth/session") {
      return { getSession: async () => null }
    }
    if (request === "@/lib/security/school-gate") {
      return { isSchoolInstitutionId: async () => false }
    }
    if (request === "@/lib/services/attendance-calendar-context") {
      return { loadInstitutionCalendarExclusions: async () => null }
    }
    if (request === "@/lib/cache/layout-cache") {
      return { invalidateTeacherLayoutCache: async () => {} }
    }
    if (request === "@/lib/auth/teacher-divisions") {
      return { getTeacherAssignedDivisions: async () => [] }
    }
    return originalLoad.apply(this, [request, ...args])
  }

  try {
    const svc = await import(`../lib/services/teacher.service?t=${Date.now()}`)

    // Item 17: submitAttendance rejects on_duty
    await assert.rejects(
      () =>
        svc.submitAttendance({
          institutionId: "inst-1",
          academicYearId: "ay-1",
          classId: "cls-1",
          className: "Class 1",
          sectionId: "sec-1a",
          section: "A",
          date: "2026-12-21",
          status: "submitted",
          records: [{ studentId: "st-1", rollNo: "1", studentName: "Aarav S", status: "on_duty" as any }],
        }),
      /Invalid attendance status/
    )

    // Item 20: Final Day Status calculations + Late shown per subject and counted as attended
    const report = await svc.getClassTeacherDailyAttendanceReport("2026-12-21")
    assert.equal(report.columns.length, 3)
    const row1 = report.rows.find((r: any) => r.studentId === "st-1")!
    const row2 = report.rows.find((r: any) => r.studentId === "st-2")!
    const row3 = report.rows.find((r: any) => r.studentId === "st-3")!
    const row4 = report.rows.find((r: any) => r.studentId === "st-4")!

    assert.equal(row1.cells["sub-sci"].status, "late")
    assert.equal(row1.finalDayStatus, "present")
    assert.equal(row1.finalDayLabel, "Present")

    assert.equal(row2.finalDayStatus, "absent")
    assert.equal(row2.finalDayLabel, "Absent")

    assert.equal(row3.cells["sub-eng"].status, "late")
    assert.equal(row3.finalDayStatus, "partial")
    assert.equal(row3.finalDayLabel, "Partial (2/3)")

    assert.equal(row4.finalDayStatus, "pending")
    assert.equal(row4.finalDayLabel, "Pending")

    // Item 21: Manual Defaulter & Shortage persistence
    const defRes = await svc.setStudentAttendanceDefaulterFlag({
      studentId: "st-1",
      status: "shortage",
      reason: "Frequent late mornings",
    })
    assert.equal(defRes.manualDefaulterStatus, "shortage")
    assert.equal(upserts.length, 1)
    assert.equal(upserts[0].create.requestType, "ATTENDANCE_DEFAULTER")
  } finally {
    ;(Module as any)._load = originalLoad
  }
})
