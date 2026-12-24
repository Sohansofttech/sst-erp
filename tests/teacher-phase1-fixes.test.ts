import assert from "node:assert/strict"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import test from "node:test"
import { NextRequest } from "next/server"

const ROOT = process.cwd()

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8")
}

test("Item 1: All Phase 1 teacher client forms use safe teacher-actions wrappers so server action errors never trigger #441", async () => {
  const clientFiles = [
    "app/campus/[slug]/teacher/assessments/assessments-client.tsx",
    "app/campus/[slug]/teacher/results/results-client.tsx",
    "app/campus/[slug]/teacher/attendance/attendance-client.tsx",
    "app/campus/[slug]/teacher/assignments/assignments-client.tsx",
    "app/campus/[slug]/teacher/quizzes/quizzes-client.tsx",
    "app/campus/[slug]/teacher/lms/lms-client.tsx",
    "app/campus/[slug]/teacher/logbook/logbook-client.tsx",
    "app/campus/[slug]/teacher/mentoring/mentoring-client.tsx",
    "app/campus/[slug]/teacher/leave/leave-client.tsx",
    "app/campus/[slug]/teacher/communication/communication-client.tsx",
    "app/campus/[slug]/teacher/teacher-dashboard-client.tsx",
    "app/campus/[slug]/teacher/class-teacher/leave-approvals/leave-approvals-client.tsx",
    "app/campus/[slug]/teacher/class-teacher/notices/notices-client.tsx",
    "app/campus/[slug]/teacher/class-teacher/defaulters/defaulters-client.tsx",
    "app/campus/[slug]/teacher/class-teacher/students/students-client.tsx",
    "app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx",
    "app/campus/[slug]/teacher/hod/leave-approvals/leave-approvals-client.tsx",
    "app/campus/[slug]/teacher/hod/result-approvals/result-approvals-client.tsx",
    "app/campus/[slug]/teacher/hod/logbook/hod-logbook-client.tsx",
  ]

  for (const file of clientFiles) {
    const src = readRepoFile(file)
    assert.match(src, /@\/lib\/services\/teacher-actions/, `${file} must use safe teacher-actions wrapper`)
    assert.match(src, /unwrapTeacherAction/, `${file} must unwrap safe action responses`)
  }

  // Test runtime error catching in teacher-actions.ts
  const originalLoad = (Module as any)._load
  const { TeacherAuthError } = await import("../lib/auth/teacher-session")
  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "@/lib/services/teacher.service" || request.endsWith("/teacher.service")) {
      return {
        submitAttendance: async () => {
          throw new TeacherAuthError("Validation error: marks exceed limit", "BAD_REQUEST", 400)
        },
        saveIAMarks: async () => {
          throw new Error("prisma invocation unique constraint violated on foo")
        },
        createLogBookEntry: async () => ({ id: "log-1", topicCovered: "Optics" }),
      }
    }
    return originalLoad.apply(this, [request, ...args])
  }

  try {
    const actions = await import(`../lib/services/teacher-actions?t=${Date.now()}`)
    const { unwrapTeacherAction } = await import("../lib/services/teacher-action-client")

    const attRes = await actions.submitAttendanceAction({} as any)
    assert.equal(attRes.ok, false)
    assert.equal(attRes.error, "Validation error: marks exceed limit")
    assert.throws(() => unwrapTeacherAction(attRes), /Validation error: marks exceed limit/)

    const iaRes = await actions.saveIAMarksAction({} as any)
    assert.equal(iaRes.ok, false)
    assert.equal(iaRes.error, "Could not save IA marks.")

    const logRes = await actions.createLogBookEntryAction({} as any)
    assert.equal(logRes.ok, true)
    assert.equal((unwrapTeacherAction(logRes) as { id: string }).id, "log-1")
  } finally {
    ;(Module as any)._load = originalLoad
  }
})

test("Item 2 (Skipped) & Item 3: Split loading states isolate Save Draft from Submit/Publish buttons", () => {
  assert.match(readRepoFile("app/campus/[slug]/teacher/assessments/assessments-client.tsx"), /savingAction === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/assessments/assessments-client.tsx"), /savingAction === "publish"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/assignments/assignments-client.tsx"), /submitMode === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/assignments/assignments-client.tsx"), /submitMode === "published"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/quizzes/quizzes-client.tsx"), /submitMode === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/quizzes/quizzes-client.tsx"), /submitMode === "published"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/lms/lms-client.tsx"), /submitMode === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/lms/lms-client.tsx"), /submitMode === "publish"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/results/results-client.tsx"), /savingAction === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/results/results-client.tsx"), /savingAction === "submitted"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/attendance/attendance-client.tsx"), /savingAction === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/attendance/attendance-client.tsx"), /savingAction === "submitted"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx"), /savingAction === "draft"/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx"), /savingAction === "submit"/)
  assert.doesNotMatch(readRepoFile("app/campus/[slug]/teacher/leave/leave-client.tsx"), /Student Leave Approvals/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/leave-approvals/leave-approvals-client.tsx"), /openDecisionModal\(leave, "approved"\)/)
  assert.match(readRepoFile("app/campus/[slug]/teacher/class-teacher/leave-approvals/leave-approvals-client.tsx"), /openDecisionModal\(leave, "rejected"\)/)
})

test("Items 4 & 5: Blank secondary buttons and hover contrast rules are enforced", () => {
  const globalsCss = readRepoFile("app/globals.css")
  const buttonTsx = readRepoFile("components/ui/button.tsx")
  const selectTsx = readRepoFile("components/ui/select.tsx")
  const dropdownTsx = readRepoFile("components/ui/dropdown-menu.tsx")
  const shellTsx = readRepoFile("app/campus/[slug]/teacher/teacher-portal-shell.tsx")

  assert.match(globalsCss, /\.sst-action-button\[data-variant="secondary"\]/)
  assert.match(buttonTsx, /secondary:\s*\n?\s*"bg-\[#123B5A\] text-white/)
  assert.match(selectTsx, /focus:bg-\[#EEF1F5\] focus:text-\[#123B5A\]/)
  assert.match(dropdownTsx, /focus:bg-\[#EEF1F5\] focus:text-\[#123B5A\]/)
  assert.match(shellTsx, /focus:bg-\[#EEF1F5\] focus:text-\[#123B5A\]/)
})

test("Items 6, 7, 8, 9: Timetable Today/arrows/dropdown, Open Register sync, Leave DB/notify, Activity baseline", () => {
  const ttSrc = readRepoFile("app/campus/[slug]/teacher/timetable/timetable-client.tsx")
  assert.match(ttSrc, /viewMode === "day" \? shiftDay\(-1\) : shiftWeek\(-1\)/)
  assert.match(ttSrc, /viewMode === "day" \? shiftDay\(1\) : shiftWeek\(1\)/)
  assert.match(ttSrc, /onClick=\{goToToday\}/)
  assert.doesNotMatch(ttSrc, /aria-label="Highlight scheduled slot"/)
  assert.match(ttSrc, /tt-slot-\$\{/)

  const resultsSrc = readRepoFile("app/campus/[slug]/teacher/results/results-client.tsx")
  assert.match(resultsSrc, /useSearchParams\(\)/)
  assert.match(resultsSrc, /searchParams\.get\("entryId"\) \?\? initialEntryId/)
  assert.match(resultsSrc, /syncSelection\(res\.entries, targetEntryId\)/)

  const teacherSvc = readRepoFile("lib/services/teacher.service.ts")
  assert.match(teacherSvc, /const resCacheKey = `\$\{activeTenantId\}\|\$\{teacher\.id\}\|\$\{resolved\.activeRole\}\|\$\{isHodOrAdmin\}`/)
  assert.match(teacherSvc, /getTeacherActivityEvents\("ASSIGNMENT"/)
  assert.match(teacherSvc, /getTeacherActivityEvents\("INTERNAL_ASSESSMENT"/)
})

test("Items 11, 12, 13: Bell notifications are clickable, exclude parent notices, and include Mentoring/Results/HoD Logbook", async () => {
  const dropdownSrc = readRepoFile("components/shared/NotificationDropdown.tsx")
  assert.match(dropdownSrc, /router\.push\(item\.actionUrl\)/)
  assert.match(dropdownSrc, /role=\{item\.actionUrl \? "button" : undefined\}/)

  const teacherSvc = readRepoFile("lib/services/teacher.service.ts")
  assert.match(teacherSvc, /export async function getTeacherUnreadNotificationCount/)
  assert.match(teacherSvc, /audienceRole:\s*\{\s*notIn:\s*\["PARENT",\s*"STUDENT"\]\s*\}/)
  const roleFilterSrc = readRepoFile("lib/notifications/teacher-role-filter.ts")
  assert.match(roleFilterSrc, /export function isTeacherBellExcludedNotification/)
  const notifRouteSrc = readRepoFile("app/api/shared/notifications/route.ts")
  assert.match(notifRouteSrc, /isTeacherBellExcludedNotification\(session\.role, n\.notification/)

  const originalLoad = (Module as any)._load
  const mockNotifs = [
    {
      id: "notif-parent-broadcast",
      isRead: false,
      notification: {
        id: "n-1",
        institutionId: "inst-1",
        title: "Notice: PTM Tomorrow",
        message: "Dear Parents, PTM starts at 9am",
        category: "ANNOUNCEMENT",
        audienceRole: "PARENT",
        createdAt: new Date("2026-12-21T08:00:00Z"),
      },
    },
    {
      id: "notif-hod-logbook",
      isRead: false,
      notification: {
        id: "n-2",
        institutionId: "inst-1",
        title: "Lecture Log Submitted: Physics",
        message: "Faculty submitted topic for verification",
        category: "ACADEMIC",
        audienceRole: "TEACHER",
        createdAt: new Date("2026-12-21T08:05:00Z"),
      },
    },
    {
      id: "notif-student-leave",
      isRead: false,
      notification: {
        id: "n-3",
        institutionId: "inst-1",
        title: "Student Leave Approved",
        message: "Leave updated",
        category: "LEAVE",
        audienceRole: "TEACHER",
        createdAt: new Date("2026-12-21T08:10:00Z"),
      },
    },
  ]

  let activeMockTeacherRole: "teacher" | "class_teacher" | "hod" = "hod"
  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "@/lib/auth/session") {
      return {
        requireAuth: async () => ({
          userId: "user-teacher-1",
          institutionId: "inst-1",
          role: "TEACHER",
        }),
        UnauthorizedError: class extends Error {},
        ForbiddenError: class extends Error {},
      }
    }
    if (request === "@/lib/auth/teacher-session") {
      const actual = originalLoad.apply(this, [request, ...args])
      return {
        ...actual,
        getTeacherSession: async () => ({
          activeRole: activeMockTeacherRole,
          availableRoles: ["teacher", "class_teacher", "hod"],
        }),
      }
    }
    if (request === "@/lib/services/notification.service") {
      return {
        getUserNotifications: async () => mockNotifs,
        markNotificationAsRead: async () => {},
        markAllNotificationsAsRead: async () => {},
      }
    }
    if (request === "@/lib/db") {
      return {
        __esModule: true,
        default: {
          institution: {
            findUnique: async () => ({ slug: "sunrise-school" }),
          },
        },
      }
    }
    return originalLoad.apply(this, [request, ...args])
  }

  try {
    const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`)

    activeMockTeacherRole = "hod"
    const resHod = await route.GET(new NextRequest("http://localhost/api/shared/notifications?teacherRole=hod"))
    assert.equal(resHod.status, 200)
    const jsonHod = await resHod.json()
    assert.equal(jsonHod.data.length, 1, "HoD bell sees only HoD notifications (excluding parent & CT)")
    assert.equal(
      jsonHod.data[0].actionUrl,
      "/campus/sunrise-school/teacher/hod/logbook",
      "HoD Lecture Log notification links to HoD Logbook page"
    )

    activeMockTeacherRole = "class_teacher"
    const resCt = await route.GET(new NextRequest("http://localhost/api/shared/notifications?teacherRole=class_teacher"))
    assert.equal(resCt.status, 200)
    const jsonCt = await resCt.json()
    assert.equal(jsonCt.data.length, 1, "Class Teacher bell sees only Class Teacher notifications")
    assert.equal(
      jsonCt.data[0].actionUrl,
      "/campus/sunrise-school/teacher/class-teacher/leave-approvals",
      "Student leave notification links to leave approvals"
    )
  } finally {
    ;(Module as any)._load = originalLoad
  }
})

test("Items 14 & 15: Direct IA publish (no HoD gate) + HoD Lecture Log Review flow exist", () => {
  const iaClient = readRepoFile("app/campus/[slug]/teacher/assessments/assessments-client.tsx")
  assert.doesNotMatch(iaClient, /Submit for HoD Approval/)
  assert.match(iaClient, /Publish to Students/)
  assert.match(iaClient, /recheckFlagged/)

  const shellSrc = readRepoFile("app/campus/[slug]/teacher/teacher-portal-shell.tsx")
  assert.match(shellSrc, /Lecture Log Reviews/)
  assert.match(shellSrc, /\/hod\/logbook/)
  assert.doesNotMatch(shellSrc, /IA Approval & Lock Queue/)

  const hodLogPage = readRepoFile("app/campus/[slug]/teacher/hod/logbook/page.tsx")
  assert.match(hodLogPage, /getHodLogBookPageData/)
  const hodLogClient = readRepoFile("app/campus/[slug]/teacher/hod/logbook/hod-logbook-client.tsx")
  assert.match(hodLogClient, /reviewTeacherLogBookEntryAction/)
})
