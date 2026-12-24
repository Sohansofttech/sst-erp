import assert from "node:assert/strict"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import test from "node:test"

const ROOT = process.cwd()

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8")
}

test("Item 22 & 23: Summary cards are clickable and Timetable cards sit above matrix with slot highlighting", () => {
  const statCard = readRepoFile("components/shared/StatCard.tsx")
  assert.match(statCard, /onKeyDown=\{handleKeyDown\}/)
  assert.match(statCard, /active = false/)

  const ttClient = readRepoFile("app/campus/[slug]/teacher/timetable/timetable-client.tsx")
  const workloadIdx = ttClient.indexOf('aria-label="Workload Summary"')
  const tabsIdx = ttClient.indexOf('id="teacher-timetable-matrix-card"')
  assert.ok(workloadIdx > 0 && tabsIdx > workloadIdx, "Workload summary cards must appear above timetable")
  assert.match(ttClient, /toggleHighlightFilter\("all"\)/)
  assert.match(ttClient, /toggleHighlightFilter\("lab_mentoring"\)/)
  assert.match(ttClient, /toggleHighlightFilter\("substituted"\)/)

  // Key workspaces wire onClick on StatCards
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/class-teacher-client.tsx"), /router\.push\(`\$\{base\}\/attendance`\)/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/defaulters/defaulters-client.tsx"), /setStandingFilter/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx"), /ct-consolidated-marksheet/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/mentoring/mentoring-client.tsx"), /setRiskFilter/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/logbook/logbook-client.tsx"), /setActiveLogTab\("student-reviews"\)/)
})

test("Item 24: Specified back/dashboard/quick-jump buttons are removed across modules", () => {
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/class-teacher-client.tsx"), /Broadcast Parent Notice/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/students/students-client.tsx"), /Section Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/attendance/section-attendance-client.tsx"), /Section Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/defaulters/defaulters-client.tsx"), /Section Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/defaulters/defaulters-client.tsx"), /Full Section Roster/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/leave-approvals/leave-approvals-client.tsx"), /Section Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/notices/notices-client.tsx"), /Section Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx"), /Section Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/profile/profile-client.tsx"), /Back To Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/results/results-client.tsx"), /Back to Dashboard/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/teacher-dashboard-client.tsx"), /Take Today/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/teacher-dashboard-client.tsx"), /View Timetable/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/leave/leave-client.tsx"), /View Timetable/)
})

test("Item 25 & 26: Classes filter menu, Class Teacher view differentiation, and Profile/Class role consistency", async () => {
  const classesSrc = readRepoFile("app/campus/[slug]/teacher/classes/classes-client.tsx")
  assert.match(classesSrc, /DropdownMenu/)
  assert.match(classesSrc, /Homeroom Class Teacher/)
  assert.match(classesSrc, /FILTER_LABELS/)

  const profileSrc = readRepoFile("app/campus/[slug]/teacher/profile/profile-client.tsx")
  assert.match(profileSrc, /Assigned classes/)
  assert.match(profileSrc, /Class Teacher section/)

  // Verify getClassAllocations resolves homeroomClass as class_teacher even when designation is "Assistant Professor"
  const originalLoad = (Module as any)._load
  const mockTeacher = {
    id: "tch-1",
    institutionId: "inst-1",
    employeeId: "FAC-7750",
    department: "Science",
    designation: "Assistant Professor",
  }
  const mockUser = {
    id: "usr-1",
    institutionId: "inst-1",
    fullName: "Sumit Kumar",
    name: "Sumit Kumar",
    email: "sumit@school.test",
    isActive: true,
  }
  const dbStub: any = {
    teachers: { findFirst: async () => ({ userId: "usr-1" }) },
    staff: { findFirst: async () => ({ id: "stf-1" }) },
    academic_years: {
      findFirst: async () => ({ id: "ay-1", name: "2026-27", startDate: new Date("2026-04-01"), endDate: new Date("2027-03-31") }),
    },
    timetable_slots: {
      findMany: async () => [
        {
          id: "sl-1",
          semester: 1,
          section: "A",
          courseId: "cls-10",
          roomNumber: "Room 101",
          subjectId: "sub-phy",
          subject: { id: "sub-phy", code: "PHY", name: "Physics", course: null },
          sectionRel: { id: "s-1", name: "A", classId: "c-10", class: { name: "1st PUC" } },
        },
        {
          id: "sl-2",
          semester: 2,
          section: "A",
          courseId: "cls-11",
          roomNumber: "Room 202",
          subjectId: "sub-phy2",
          subject: { id: "sub-phy2", code: "PHY2", name: "Physics II", course: null },
          sectionRel: { id: "s-2", name: "A", classId: "c-11", class: { name: "2nd PUC" } },
        },
      ],
    },
    students: { findMany: async () => [] },
    attendance_records: { findMany: async () => [] },
  }

  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "@/lib/prisma") return { prisma: dbStub }
    if (request === "@/lib/auth/teacher-session") {
      const actual = originalLoad.apply(this, [request, ...args])
      return {
        ...actual,
        verifyTeacherSession: async () => ({
          teacherId: mockTeacher.id,
          userId: mockUser.id,
          institutionId: "inst-1",
          institutionSlug: "sca-test",
          activeRole: "class_teacher",
        }),
        getTeacherSessionToken: async () => "mock-token",
        getTeacherSession: async () => ({
          teacher: mockTeacher,
          user: mockUser,
          institution: { id: "inst-1", slug: "sca-test", code: "SCA", name: "SCA", type: "ACADEMY" },
          activeRole: "class_teacher",
          availableRoles: ["teacher", "class_teacher"],
          profile: { classTeacherOf: "Class 10 - A" },
          homeroomClass: "Class 10 - A",
        }),
      }
    }
    if (request === "@/lib/auth/session") return { getSession: async () => null }
    if (request === "@/lib/security/school-gate") return { isSchoolInstitutionId: async () => false }
    if (request === "@/lib/services/attendance-calendar-context") return { loadInstitutionCalendarExclusions: async () => null }
    return originalLoad.apply(this, [request, ...args])
  }

  try {
    const svc = await import(`../lib/services/teacher.service?t=${Date.now()}`)
    const classes = await svc.getClassAllocations()
    assert.equal(classes.length, 2)
    assert.equal(classes[0].className, "1st PUC")
    assert.equal(classes[0].role, "class_teacher")
    assert.equal(classes[1].className, "2nd PUC")
    assert.equal(classes[1].role, "subject_teacher")
  } finally {
    ;(Module as any)._load = originalLoad
  }
})

test("Items 27, 28, 29: IA student recheck queue, min-10 title validation, and simplified labels", () => {
  const iaSrc = readRepoFile("app/campus/[slug]/teacher/assessments/assessments-client.tsx")
  assert.match(iaSrc, /flaggedStudentItems/)
  assert.match(iaSrc, /Edit &amp; Recheck Mark/)
  assert.match(iaSrc, /min\(\s*10,\s*"Assessment title must be at least 10 characters/)
  assert.doesNotMatch(iaSrc, /Pending HoD Approval to Re-open/)

  const resultsSrc = readRepoFile("app/campus/[slug]/teacher/results/results-client.tsx")
  assert.match(resultsSrc, /Finalized & Locked/)
  assert.doesNotMatch(resultsSrc, /Locked Register/)

  const logbookSrc = readRepoFile("app/campus/[slug]/teacher/logbook/logbook-client.tsx")
  assert.match(logbookSrc, /Finalized Student Logs/)
  assert.match(logbookSrc, /View Finalized Log/)
  assert.doesNotMatch(logbookSrc, /Entry Approved & Locked/)

  const mentoringSrc = readRepoFile("app/campus/[slug]/teacher/mentoring/mentoring-client.tsx")
  assert.match(mentoringSrc, /Assigned Students/)
  assert.match(mentoringSrc, /Schedule \/ Log Meeting/)
  assert.doesNotMatch(mentoringSrc, /Mentee Roster/)
})
