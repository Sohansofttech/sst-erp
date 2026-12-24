import assert from "node:assert/strict"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import { test } from "node:test"
import { NextRequest } from "next/server"
import { prisma } from "../lib/prisma"
import { signTeacherSession, TEACHER_AUTH_COOKIE } from "../lib/auth/teacher-session"
import { signToken, AUTH_COOKIE_NAME } from "../lib/auth/jwt"
import { requireSchoolTeacherPageWithDeps } from "../lib/security/portal-page-guard-core"
import {
  doesNotificationMatchTeacherRole,
  isTeacherBellExcludedNotification,
  resolveTeacherNotificationAction,
} from "../lib/notifications/teacher-role-filter"

const ROOT = process.cwd()
const SCA_INST_ID = "9b16966d-b271-4578-a26b-ecd6a1be51b9" // School: pra-gathi
const SUMIT_USER_ID = "1d8eb2f2-8e06-4862-884e-c45a620ec4d2"
const SUMIT_TEACHER_ID = "d2509a97-f344-4e3c-ba18-f4f25342d2e6"

const COLLEGE_INST_ID = "60b67d7b-908a-4e28-8e4f-06fb9084511a" // dynamically resolved below if needed
const COLLEGE_SLUG_TARGET = "aarohan-institute-test"
const COLLEGE_TEACHER_USER_ID = "60aaf69d-b37a-4aea-8aa7-69278eb4291d"

class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(`NEXT_REDIRECT:${url}`)
  }
}

async function runWithMockSessionUser<T>(
  sessionUser: Record<string, any>,
  fn: () => Promise<T>
): Promise<T> {
  const m = Module as any
  const origLoad = m._load
  m._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === "@/lib/auth/session") {
      const actual = origLoad.call(this, request, parent, isMain)
      return {
        ...actual,
        getSession: async () => sessionUser,
        requireAuth: async () => sessionUser,
      }
    }
    return origLoad.call(this, request, parent, isMain)
  }
  try {
    return await fn()
  } finally {
    m._load = origLoad
  }
}

test("Structural & UI Checks: School Teacher Portal removes Library everywhere and restricts Health & Welfare strictly to Class Teacher", () => {
  const shellSrc = fs.readFileSync(
    path.join(ROOT, "app/campus/[slug]/teacher/teacher-portal-shell.tsx"),
    "utf8"
  )

  const ctStart = shellSrc.indexOf('if (role === "class_teacher")')
  const hodStart = shellSrc.indexOf('if (role === "hod")')
  const teacherStart = shellSrc.indexOf("// Default: TEACHER Workspace")
  assert.ok(ctStart > 0 && hodStart > ctStart && teacherStart > hodStart)

  const ctBlock = shellSrc.slice(ctStart, hodStart)
  const hodBlock = shellSrc.slice(hodStart, teacherStart)
  const teacherBlock = shellSrc.slice(teacherStart)

  // Class Teacher: keeps Health & Welfare, removes Library
  assert.match(ctBlock, /\$\{base\}\/welfare/)
  assert.doesNotMatch(ctBlock, /\$\{base\}\/library/)

  // Subject Teacher: removes both Library and Health & Welfare
  assert.doesNotMatch(teacherBlock, /\$\{base\}\/library/)
  assert.doesNotMatch(teacherBlock, /\$\{base\}\/welfare/)

  // HoD: unchanged (has neither)
  assert.doesNotMatch(hodBlock, /\$\{base\}\/library/)
  assert.doesNotMatch(hodBlock, /\$\{base\}\/welfare/)
  assert.match(hodBlock, /\$\{base\}\/hod\/results/)
  assert.match(hodBlock, /\$\{base\}\/hod\/result-approvals/)

  // Welfare client hides School Referrals toggle and redirects non-class_teacher
  const welfareClientSrc = fs.readFileSync(
    path.join(ROOT, "app/campus/[slug]/teacher/welfare/teacher-welfare-client.tsx"),
    "utf8"
  )
  assert.match(welfareClientSrc, /role !== "class_teacher"/)

  const sharedWelfareSrc = fs.readFileSync(
    path.join(ROOT, "components/welfare/WelfareManagementClient.tsx"),
    "utf8"
  )
  assert.doesNotMatch(sharedWelfareSrc, /School Referrals/)

  // Layout server guard enforces both URL rules
  const layoutSrc = fs.readFileSync(
    path.join(ROOT, "app/campus/[slug]/teacher/layout.tsx"),
    "utf8"
  )
  assert.match(layoutSrc, /teacher\/library/)
  assert.match(layoutSrc, /teacher\/welfare/)
  assert.match(layoutSrc, /activeRole !== "class_teacher"/)
})

test("Direct URL Guard (requireSchoolTeacherPageWithDeps): Blocks /library for all School workspaces, restricts /welfare to Class Teacher, leaves COLLEGE unaffected", async () => {
  const redirect = (url: string): never => {
    throw new RedirectSignal(url)
  }

  // School: /library blocked for teacher, class_teacher, hod
  for (const role of ["teacher", "class_teacher", "hod"] as const) {
    await assert.rejects(
      () =>
        requireSchoolTeacherPageWithDeps(
          "pra-gathi",
          {
            connection: async () => {},
            getTeacherSession: async () => ({
              institution: { type: "SCHOOL" },
              activeRole: role,
            }),
            redirect,
          },
          { blockedForAllRolesInSchool: true }
        ),
      (err: unknown) => err instanceof RedirectSignal
    )
  }

  // School: /welfare blocked for Subject Teacher & HoD, allowed for Class Teacher
  await assert.rejects(
    () =>
      requireSchoolTeacherPageWithDeps(
        "pra-gathi",
        {
          connection: async () => {},
          getTeacherSession: async () => ({ institution: { type: "SCHOOL" }, activeRole: "teacher" }),
          redirect,
        },
        { allowedRoles: ["class_teacher"] }
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/campus/pra-gathi/teacher"
  )

  await assert.rejects(
    () =>
      requireSchoolTeacherPageWithDeps(
        "pra-gathi",
        {
          connection: async () => {},
          getTeacherSession: async () => ({ institution: { type: "SCHOOL" }, activeRole: "hod" }),
          redirect,
        },
        { allowedRoles: ["class_teacher"] }
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/campus/pra-gathi/teacher/hod"
  )

  const ctOk = await requireSchoolTeacherPageWithDeps(
    "pra-gathi",
    {
      connection: async () => {},
      getTeacherSession: async () => ({ institution: { type: "SCHOOL" }, activeRole: "class_teacher" }),
      redirect,
    },
    { allowedRoles: ["class_teacher"] }
  )
  assert.equal(ctOk.activeRole, "class_teacher")

  // Non-school (COLLEGE): redirects both /library and /welfare to /campus/[slug]/teacher as before
  await assert.rejects(
    () =>
      requireSchoolTeacherPageWithDeps(
        "aarohan-institute-test",
        {
          connection: async () => {},
          getTeacherSession: async () => ({ institution: { type: "COLLEGE" }, activeRole: "class_teacher" }),
          redirect,
        },
        { allowedRoles: ["class_teacher"] }
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/campus/aarohan-institute-test/teacher"
  )
})

test("Notification Role Filter: School excludes Library notifications & isolates Welfare notifications to Class Teacher", () => {
  const libNotif = {
    category: "GENERAL",
    audienceRole: "STAFF",
    title: "Library Book Overdue Reminder",
    message: "Please return overdue reference textbook to campus library.",
  }
  const welfareNotif = {
    category: "SYSTEM",
    audienceRole: "TEACHER",
    title: "Student Health & Welfare Alert",
    message: "Infirmary visit recorded for homeroom student.",
  }

  for (const role of ["teacher", "class_teacher", "hod"] as const) {
    assert.equal(
      isTeacherBellExcludedNotification("TEACHER", libNotif, { isSchool: true }),
      true,
      `School ${role} must not see Library notifications`
    )
    assert.equal(
      doesNotificationMatchTeacherRole(role, libNotif, { isSchool: true }),
      false
    )
  }

  // Non-school retains legacy notification handling
  assert.equal(isTeacherBellExcludedNotification("TEACHER", libNotif, { isSchool: false }), false)

  // School Welfare notification goes strictly to Class Teacher
  assert.equal(doesNotificationMatchTeacherRole("class_teacher", welfareNotif, { isSchool: true }), true)
  assert.equal(doesNotificationMatchTeacherRole("teacher", welfareNotif, { isSchool: true }), false)
  assert.equal(doesNotificationMatchTeacherRole("hod", welfareNotif, { isSchool: true }), false)

  // Action URL checks
  assert.deepEqual(
    resolveTeacherNotificationAction("GENERAL", libNotif.title, "pra-gathi", "class_teacher", { isSchool: true }),
    { actionUrl: null, actionLabel: null }
  )
  assert.deepEqual(
    resolveTeacherNotificationAction("SYSTEM", welfareNotif.title, "pra-gathi", "class_teacher", { isSchool: true }),
    { actionUrl: "/campus/pra-gathi/teacher/welfare", actionLabel: "Open Health & Welfare" }
  )
  assert.deepEqual(
    resolveTeacherNotificationAction("SYSTEM", welfareNotif.title, "pra-gathi", "teacher", { isSchool: true }),
    { actionUrl: null, actionLabel: null }
  )
  assert.deepEqual(
    resolveTeacherNotificationAction("SYSTEM", welfareNotif.title, "pra-gathi", "hod", { isSchool: true }),
    { actionUrl: null, actionLabel: null }
  )
})

test("Live DB API E2E: School (Subject Teacher, Class Teacher, HoD) + Non-School (COLLEGE) for /api/teacher/welfare & /api/student/library", async () => {
  const collegeInst = await prisma.institutions.findFirstOrThrow({
    where: { slug: COLLEGE_SLUG_TARGET },
    select: { id: true, slug: true, type: true },
  })
  assert.equal(collegeInst.type, "COLLEGE")

  // Verify School students in homeroom vs outside homeroom (II PUC vs 1st PUC)
  const homeroomStudent = await prisma.students.findFirstOrThrow({
    where: {
      institutionId: SCA_INST_ID,
      currentSectionId: "bf44508e-effd-4993-ad41-02fa5abaac22",
      status: "ACTIVE",
    },
    select: { id: true },
  })
  const nonHomeroomStudent = await prisma.students.findFirstOrThrow({
    where: {
      institutionId: SCA_INST_ID,
      currentSectionId: "d3f8719b-e83a-4267-8503-6848a41e0b61",
      status: "ACTIVE",
    },
    select: { id: true },
  })

  const makeTeacherJwt = (activeRole: "teacher" | "class_teacher" | "hod") =>
    signTeacherSession({
      userId: SUMIT_USER_ID,
      teacherId: SUMIT_TEACHER_ID,
      institutionId: SCA_INST_ID,
      institutionSlug: "pra-gathi",
      email: "kumar494652@gmail.com",
      fullName: "Sumit Kumar",
      employeeId: "EMP001",
      designation: "Assistant Professor",
      department: "Science",
      homeroomClass: "1st PUC - Section A",
      activeRole,
      availableRoles: ["teacher", "class_teacher", "hod"],
      issuedAt: Date.now(),
      expiresAt: Date.now() + 3600_000,
      lastActivity: Date.now(),
    })

  const welfareRoute = await import("../app/api/teacher/welfare/route")

  // 1. School /api/teacher/welfare: Subject Teacher & HoD -> 403; Class Teacher -> 200 (homeroom only) & blocks outside student -> 403
  for (const blockedRole of ["teacher", "hod"] as const) {
    const token = await makeTeacherJwt(blockedRole)
    const getRes = await welfareRoute.GET(
      new NextRequest("http://localhost:3000/api/teacher/welfare", {
        headers: { cookie: `${TEACHER_AUTH_COOKIE}=${token}` },
      })
    )
    assert.equal(getRes.status, 403, `GET /api/teacher/welfare must 403 in ${blockedRole} workspace`)

    const postRes = await welfareRoute.POST(
      new NextRequest("http://localhost:3000/api/teacher/welfare", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${TEACHER_AUTH_COOKIE}=${token}`,
        },
        body: JSON.stringify({
          recordKind: "HEALTH",
          studentId: homeroomStudent.id,
          summary: "Unauthorized role attempt",
        }),
      })
    )
    assert.equal(postRes.status, 403, `POST /api/teacher/welfare must 403 in ${blockedRole} workspace`)
  }

  const ctToken = await makeTeacherJwt("class_teacher")
  const ctGetRes = await welfareRoute.GET(
    new NextRequest("http://localhost:3000/api/teacher/welfare", {
      headers: { cookie: `${TEACHER_AUTH_COOKIE}=${ctToken}` },
    })
  )
  assert.equal(ctGetRes.status, 200, "GET /api/teacher/welfare must succeed for Class Teacher in School")
  const ctJson = await ctGetRes.json()
  assert.ok(ctJson.success)
  const loadedStudentIds = new Set((ctJson.data.students || []).map((s: any) => s.id))
  assert.ok(loadedStudentIds.has(homeroomStudent.id), "Class Teacher sees homeroom section students")
  assert.ok(!loadedStudentIds.has(nonHomeroomStudent.id), "Class Teacher must not see students outside homeroom section")

  // Cross-section POST blocked for Class Teacher (student not in homeroom)
  const crossSecPost = await welfareRoute.POST(
    new NextRequest("http://localhost:3000/api/teacher/welfare", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${TEACHER_AUTH_COOKIE}=${ctToken}`,
      },
      body: JSON.stringify({
        recordKind: "HEALTH",
        studentId: nonHomeroomStudent.id,
        summary: "Cross-section attempt",
      }),
    })
  )
  assert.equal(crossSecPost.status, 403, "Class Teacher cannot log welfare record for non-homeroom student")

  // 2. School /api/student/library: Teacher role (all workspaces) -> 403; Student role in School -> 200
  await runWithMockSessionUser(
    {
      userId: SUMIT_USER_ID,
      institutionId: SCA_INST_ID,
      institutionSlug: "pra-gathi",
      role: "TEACHER",
      fullName: "Sumit Kumar",
    },
    async () => {
      const routePath = require.resolve("../app/api/student/library/route")
      delete require.cache[routePath]
      const libMod = require(routePath)
      const tLibGet = await libMod.GET(new NextRequest("http://localhost:3000/api/student/library?view=summary"))
      assert.equal(tLibGet.status, 403, "School Teacher GET /api/student/library must return 403")

      const tLibPost = await libMod.POST(
        new NextRequest("http://localhost:3000/api/student/library", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "RESERVE", bookId: "book-1" }),
        })
      )
      assert.equal(tLibPost.status, 403, "School Teacher POST /api/student/library must return 403")
    }
  )

  const schoolStudent = await prisma.students.findFirstOrThrow({
    where: { institutionId: SCA_INST_ID, status: "ACTIVE" },
    select: { id: true, userId: true },
  })
  await runWithMockSessionUser(
    {
      userId: schoolStudent.userId || schoolStudent.id,
      studentId: schoolStudent.id,
      institutionId: SCA_INST_ID,
      institutionSlug: "pra-gathi",
      role: "STUDENT",
      fullName: "School Student",
    },
    async () => {
      const routePath = require.resolve("../app/api/student/library/route")
      delete require.cache[routePath]
      const libMod = require(routePath)
      const sLibGet = await libMod.GET(new NextRequest("http://localhost:3000/api/student/library?view=summary"))
      assert.equal(sLibGet.status, 200, "School Student GET /api/student/library must stay working")
    }
  )

  // 3. Non-School (COLLEGE: aarohan-institute-test): completely unaffected
  const collegeToken = await signToken({
    userId: COLLEGE_TEACHER_USER_ID,
    institutionId: collegeInst.id,
    institutionName: "Aarohan Institute Of Technology",
    institutionSlug: collegeInst.slug || COLLEGE_SLUG_TARGET,
    role: "TEACHER",
    email: "sumit@junkitout.in",
    fullName: "Sumit kumar",
  })

  await runWithMockSessionUser(
    {
      userId: COLLEGE_TEACHER_USER_ID,
      institutionId: collegeInst.id,
      institutionSlug: collegeInst.slug || COLLEGE_SLUG_TARGET,
      role: "TEACHER",
      fullName: "Sumit kumar",
    },
    async () => {
      const routePath = require.resolve("../app/api/student/library/route")
      delete require.cache[routePath]
      const libMod = require(routePath)
      const cLibGet = await libMod.GET(
        new NextRequest("http://localhost:3000/api/student/library?view=summary", {
          headers: { cookie: `${AUTH_COOKIE_NAME}=${collegeToken}` },
        })
      )
      assert.equal(cLibGet.status, 200, "COLLEGE Teacher GET /api/student/library must remain unaffected (200)")
    }
  )

  // Ensure COLLEGE Teacher still gets 403 on /api/teacher/welfare (School-only check intact)
  const collegeWelfareGet = await welfareRoute.GET(
    new NextRequest("http://localhost:3000/api/teacher/welfare", {
      headers: { cookie: `${AUTH_COOKIE_NAME}=${collegeToken}` },
    })
  )
  assert.equal(collegeWelfareGet.status, 403, "COLLEGE /api/teacher/welfare remains 403")
  assert.ok(COLLEGE_INST_ID)
})
