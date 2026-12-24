import "dotenv/config"
import assert from "node:assert/strict"
import crypto from "node:crypto"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import test from "node:test"
import { NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"

const ROOT = process.cwd()
const SCA_INST_ID = "9b16966d-b271-4578-a26b-ecd6a1be51b9"
const SUMIT_TEACHER_ID = "d2509a97-f344-4e3c-ba18-f4f25342d2e6"
const SUMIT_USER_ID = "1d8eb2f2-8e06-4862-884e-c45a620ec4d2"

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8")
}

let currentMockRole: "teacher" | "class_teacher" | "hod" = "teacher"
let cachedTeacherSvc: any = null

async function runWithMockTeacherRole<T>(
  activeRole: "teacher" | "class_teacher" | "hod",
  fn: (svc: any) => Promise<T>
): Promise<T> {
  currentMockRole = activeRole
  if (!cachedTeacherSvc) {
    const originalLoad = (Module as any)._load
    const [teacherRow, userRow, instRow] = await Promise.all([
      prisma.teachers.findUniqueOrThrow({ where: { id: SUMIT_TEACHER_ID } }),
      prisma.users.findUniqueOrThrow({ where: { id: SUMIT_USER_ID } }),
      prisma.institutions.findUniqueOrThrow({ where: { id: SCA_INST_ID } }),
    ])

    ;(Module as any)._load = function (request: string, ...args: unknown[]) {
      if (request === "server-only") return {}
      if (request === "@/lib/auth/teacher-session") {
        const actual = originalLoad.apply(this, [request, ...args])
        return {
          ...actual,
          verifyTeacherSession: async () => ({
            teacherId: SUMIT_TEACHER_ID,
            userId: SUMIT_USER_ID,
            institutionId: SCA_INST_ID,
            institutionSlug: instRow.slug,
            activeRole: currentMockRole,
          }),
          getTeacherSessionToken: async () => "e2e-mock-token",
          getTeacherSession: async () => ({
            teacher: teacherRow,
            user: userRow,
            institution: instRow,
            activeRole: currentMockRole,
            availableRoles: ["teacher", "class_teacher", "hod"],
            homeroomClass: "1st PUC - Section A",
          }),
        }
      }
      if (request === "@/lib/auth/session") {
        const actual = originalLoad.apply(this, [request, ...args])
        return {
          ...actual,
          getSession: async () => null,
        }
      }
      if (request === "next/headers") {
        return {
          cookies: async () => ({ get: () => undefined }),
          headers: async () => new Headers(),
        }
      }
      return originalLoad.apply(this, [request, ...args])
    }

    cachedTeacherSvc = await import(`../lib/services/teacher.service?t=${Date.now()}`)
  }

  return await fn(cachedTeacherSvc)
}

async function runWithMockSessionUser<T>(
  userObj: {
    userId: string
    institutionId: string
    institutionSlug: string
    role: string
    fullName: string
  },
  fn: () => Promise<T>
): Promise<T> {
  const originalLoad = (Module as any)._load
  ;(Module as any)._load = function (request: string, ...args: unknown[]) {
    if (request === "server-only") return {}
    if (request === "@/lib/auth/session") {
      const actual = originalLoad.apply(this, [request, ...args])
      return {
        ...actual,
        requireAuth: async () => ({
          userId: userObj.userId,
          institutionId: userObj.institutionId,
          institutionSlug: userObj.institutionSlug,
          role: userObj.role,
          fullName: userObj.fullName,
        }),
        getSession: async () => ({
          userId: userObj.userId,
          institutionId: userObj.institutionId,
          institutionSlug: userObj.institutionSlug,
          role: userObj.role,
          fullName: userObj.fullName,
        }),
      }
    }
    if (request === "@/lib/auth/teacher-session") {
      const actual = originalLoad.apply(this, [request, ...args])
      return {
        ...actual,
        verifyTeacherSession: async () => ({
          teacherId: SUMIT_TEACHER_ID,
          userId: SUMIT_USER_ID,
          institutionId: SCA_INST_ID,
          institutionSlug: userObj.institutionSlug,
          activeRole: "hod",
        }),
        getTeacherSession: async () => ({
          activeRole: "hod",
          availableRoles: ["teacher", "class_teacher", "hod"],
        }),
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

test("Items 1, 2, 4, 5, 6, 7, 9 (UI & Navigation): Workspace separation, HoD cleanups, Activity View More, Timetable card rule", () => {
  // 1. Teaching Hours / Week card is display-only
  const ttClient = readRepoFile("app/campus/[slug]/teacher/timetable/timetable-client.tsx")
  const hoursStart = ttClient.indexOf('label="Teaching Hours / Week"')
  const labStart = ttClient.indexOf('label="Lab & Mentoring Slots"')
  assert.ok(hoursStart > 0 && labStart > hoursStart)
  const hoursBlock = ttClient.slice(hoursStart, labStart)
  assert.doesNotMatch(hoursBlock, /onClick=/)
  assert.doesNotMatch(hoursBlock, /toggleHighlightFilter/)

  // 2. Consistent Activity View More
  const activityComp = readRepoFile("components/teacher/TeacherActivityLog.tsx")
  assert.match(activityComp, /initialLimit\s*=\s*5/)
  assert.match(activityComp, /View More/)
  assert.match(activityComp, /Show Less/)

  // 4. Subject Teacher vs Class Teacher separation
  const shell = readRepoFile("app/campus/[slug]/teacher/teacher-portal-shell.tsx")
  const ctNavStart = shell.indexOf('if (role === "class_teacher")')
  const hodNavStart = shell.indexOf('if (role === "hod")')
  assert.ok(ctNavStart > 0 && hodNavStart > ctNavStart)
  const ctNavBlock = shell.slice(ctNavStart, hodNavStart)
  assert.match(ctNavBlock, /href:\s*`\$\{base\}\/logbook`/)
  assert.match(ctNavBlock, /href:\s*`\$\{base\}\/leave`/)
  assert.doesNotMatch(ctNavBlock, /href:\s*`\$\{base\}\/library`/)
  assert.match(ctNavBlock, /href:\s*`\$\{base\}\/welfare`/)
  assert.match(ctNavBlock, /href:\s*`\$\{base\}\/communication`/)

  const commClient = readRepoFile("app/campus/[slug]/teacher/communication/communication-client.tsx")
  assert.match(commClient, /canPublishAnnouncements = role === "hod" \|\| role === "class_teacher"/)

  const secResultsClient = readRepoFile(
    "app/campus/[slug]/teacher/class-teacher/results/section-results-client.tsx"
  )
  assert.match(secResultsClient, /showAllAuditLog/)
  assert.match(secResultsClient, /View More \(\{compilation\.auditLog\.length - 5\} more\)/)
  assert.match(secResultsClient, /Show Less/)

  const leaveClient = readRepoFile("app/campus/[slug]/teacher/leave/leave-client.tsx")
  assert.doesNotMatch(leaveClient, /Student Leave Queue/)
  assert.doesNotMatch(leaveClient, /Student Leave Approvals/)
  assert.doesNotMatch(leaveClient, /You are viewing in/)

  const dashClient = readRepoFile("app/campus/[slug]/teacher/teacher-dashboard-client.tsx")
  assert.match(dashClient, /\{role !== "teacher" && \(/)

  // 5. HoD Dashboard duplicate actions removed
  const hodDash = readRepoFile("app/campus/[slug]/teacher/hod/hod-client.tsx")
  assert.doesNotMatch(hodDash, /Leadership Quick Hub/)
  assert.doesNotMatch(hodDash, /Open Result Queue/)
  assert.doesNotMatch(hodDash, /Section Results \(\{pendingSectionResults\.length\}\)/)

  // 6. HoD sidebar Subject Results Approval points to dedicated /hod/results with simple naming
  const teacherNavStart = shell.indexOf("// Default: TEACHER Workspace")
  const hodNavBlock = shell.slice(hodNavStart, teacherNavStart)
  assert.match(hodNavBlock, /label:\s*"Subject Results Approval",\s*href:\s*`\$\{base\}\/hod\/results`/)
  assert.doesNotMatch(shell, /Results Moderation/)

  const hodResultsClient = readRepoFile("app/campus/[slug]/teacher/hod/results/hod-results-client.tsx")
  assert.match(hodResultsClient, /Subject Results Approval/)

  // Guarded avatar rendering: photo shown ONLY in sidebar profile card & Profile page (never header trigger or dropdown)
  assert.match(shell, /user\.photoUrl \? \(\s*<AvatarImage/)
  const dropdownIdx = shell.indexOf("User account menu")
  assert.ok(dropdownIdx > 0)
  const headerMenuBlock = shell.slice(dropdownIdx)
  assert.doesNotMatch(headerMenuBlock, /<AvatarImage/)
  assert.doesNotMatch(headerMenuBlock, /<Avatar\b/)
  const profileClient = readRepoFile("app/campus/[slug]/teacher/profile/profile-client.tsx")
  assert.match(profileClient, /profile\.photoUrl \? \(\s*<AvatarImage/)

  // 7. HoD Section Result Approvals uses progressive actions & clear Finalize & Lock label
  const hodApprovals = readRepoFile(
    "app/campus/[slug]/teacher/hod/result-approvals/result-approvals-client.tsx"
  )
  assert.doesNotMatch(hodApprovals, /Approve & Publish/)
  assert.match(hodApprovals, /Publish to Students/)
  assert.match(hodApprovals, /Finalize &amp; Lock/)
  assert.match(hodApprovals, /isPartialCompilation/)

  // 9. No hardcoded Prof. Rajesh Verma in HoD Leave Approvals
  const hodLeaves = readRepoFile(
    "app/campus/[slug]/teacher/hod/leave-approvals/leave-approvals-client.tsx"
  )
  assert.doesNotMatch(hodLeaves, /Prof\. Rajesh Verma/)
})

test("Items 3, 4, 7, 9 (Live DB): Substitute list includes T Vidhyalakshmi, Teacher/CT workspace isolation, Real class names & partial pass rate", async () => {
  await runWithMockTeacherRole("teacher", async (svc) => {
    // Item 3: Substitute dropdown includes T Vidhyalakshmi even though her dept is dept_gene
    const leaveData = await svc.getLeavePageData("pra-gathi")
    assert.equal(leaveData.studentLeaves.length, 0, "Subject Teacher leave workspace must not return student leaves")
    assert.ok(
      leaveData.substitutes.some((s: any) => s.fullName.includes("Vidhyalakshmi")),
      "Suggested substitute list must include active colleague T Vidhyalakshmi"
    )

    // Item 4: Subject Teacher dashboard overview must not return student leave requests
    const overview = await svc.getTeacherDashboardOverview("pra-gathi")
    assert.equal(overview.data.pendingStudentLeaves.length, 0)
  })

  await runWithMockTeacherRole("class_teacher", async (svc) => {
    // Item 4: Class Teacher can load Log Book & Leave inside Class Teacher workspace
    const [logbookData, leaveData] = await Promise.all([
      svc.getLogBookPageData("pra-gathi"),
      svc.getLeavePageData("pra-gathi"),
    ])
    assert.ok(Array.isArray(logbookData.entries))
    assert.ok(Array.isArray(leaveData.teacherLeaves))
    assert.ok(leaveData.substitutes.some((s: any) => s.fullName.includes("Vidhyalakshmi")))
  })

  await runWithMockTeacherRole("hod", async (svc) => {
    // Item 7 & 9: HoD Section Result Approvals resolves real DB class name (1st PUC, never Class 10) & handles partial pass rate
    const approvals = await svc.getHodSectionResultApprovalsPageData("pra-gathi")
    assert.ok(approvals.compilations.length >= 2)
    for (const c of approvals.compilations) {
      assert.notEqual(c.className, "Class 10", `Stale Class 10 leaked on ${c.examName}`)
      assert.equal(c.className, "1st PUC")
    }
    const decExam = approvals.compilations.find((c: any) =>
      c.examName.includes("December Periodic")
    )
    assert.ok(decExam)
    if (decExam.summary.subjectsReadyCount < decExam.summary.totalSubjectsCount) {
      assert.equal(decExam.summary.isPartialCompilation, true)
      assert.ok((decExam.summary.partialPassRate ?? 0) > 0, "Partial pass rate on entered subjects should be > 0%")
    }

    // Item 9: HoD Log Book entries resolve real DB class names
    const hodLogs = await svc.getHodLogBookEntries("pra-gathi")
    for (const l of hodLogs) {
      assert.notEqual(l.className, "Class 10")
      assert.notEqual(l.className, "Class 11")
    }
  })
})

test("Items 6 & 8 (Live DB E2E): Teacher submits marks -> HoD bell notification & /hod/results -> HoD returns -> Teacher resubmits -> HoD approves & publishes", async () => {
  const createdScheduleId = crypto.randomUUID()
  const createdNotifIds: string[] = []
  let testEntryId = ""

  try {
    const [ay, phySub, students] = await Promise.all([
      prisma.academic_years.findFirstOrThrow({
        where: { institutionId: SCA_INST_ID },
        orderBy: { startDate: "desc" },
      }),
      prisma.subjects.findFirstOrThrow({
        where: { institutionId: SCA_INST_ID, name: "Physics", semester: 1 },
      }),
      prisma.students.findMany({
        where: { institutionId: SCA_INST_ID, currentSemester: 1, currentSection: "A", status: "ACTIVE" },
        orderBy: { rollNumber: "asc" },
        take: 3,
      }),
    ])
    assert.ok(students.length > 0)

    await prisma.exam_schedules.create({
      data: {
        id: createdScheduleId,
        institutionId: SCA_INST_ID,
        academicYearId: ay.id,
        semester: 1,
        title: "E2E Test Unit Exam 2026",
        examType: "UNIT_TEST",
        startDate: new Date("2026-12-20T09:00:00Z"),
        endDate: new Date("2026-12-28T17:00:00Z"),
        isPublished: false,
      },
    })

    // Step 1: Subject Teacher saves & submits marks for HoD approval
    testEntryId = `re-${createdScheduleId}-${phySub.id}`
    await runWithMockTeacherRole("teacher", async (svc) => {
      const entries = await svc.getResultEntries()
      const target = entries.find((e: any) => e.id === testEntryId)
      assert.ok(target, "New schedule entry should appear in teacher results")

      const saved = await svc.saveResultMarks({
        resultEntryId: testEntryId,
        entryStatus: "submitted",
        rows: target.rows.slice(0, 3).map((r: any, idx: number) => ({
          studentId: r.studentId,
          theoryMarks: 55 + idx,
          practicalMarks: 22,
          isAbsent: false,
          remarks: "Good progress",
        })),
      })
      assert.equal(saved.entryStatus, "submitted")

      // RBAC check: Teacher cannot call HoD reviewSubjectResultAsHod
      await assert.rejects(
        () =>
          svc.reviewSubjectResultAsHod({
            slug: "pra-gathi",
            resultEntryId: testEntryId,
            decision: "approve",
          }),
        /Forbidden/i
      )
    })

    // Step 2: Verify HoD received bell notification linking to /hod/results
    const hoDNotifs = await prisma.notifications.findMany({
      where: {
        institutionId: SCA_INST_ID,
        title: `Exam Marks Submitted: ${phySub.name}`,
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    })
    assert.ok(hoDNotifs.length > 0, "HoD bell notification must be persisted via Department.hodStaffId")
    createdNotifIds.push(...hoDNotifs.map((n: { id: string }) => n.id))

    await runWithMockSessionUser(
      {
        userId: SUMIT_USER_ID,
        institutionId: SCA_INST_ID,
        institutionSlug: "pra-gathi",
        role: "TEACHER",
        fullName: "Sumit Kumar",
      },
      async () => {
        const routeMod = await import(`../app/api/shared/notifications/route?t=${Date.now()}`)
        const req = new NextRequest("http://localhost:3000/api/shared/notifications?slug=pra-gathi")
        const res = await routeMod.GET(req)
        const json = await res.json()
        const item = json.data.find(
          (n: any) => n.title === `Exam Marks Submitted: ${phySub.name}`
        )
        assert.ok(item, "Submitted marks notification must appear in /api/shared/notifications feed")
        assert.equal(item.actionUrl, "/campus/pra-gathi/teacher/hod/results")
      }
    )

    // Step 3: HoD inspects on /hod/results and returns for correction with remarks
    await runWithMockTeacherRole("hod", async (svc) => {
      const modData = await svc.getHodResultsModerationPageData("pra-gathi")
      const queued = modData.entries.find((e: any) => e.id === testEntryId)
      assert.ok(queued && queued.entryStatus === "submitted")

      const returned = await svc.reviewSubjectResultAsHod({
        slug: "pra-gathi",
        resultEntryId: testEntryId,
        decision: "return",
        hodRemarks: "Recheck Q3 practical scoring.",
      })
      assert.equal(returned.entryStatus, "returned")
      assert.equal(returned.reviewerRemarks, "Recheck Q3 practical scoring.")
    })

    const returnNotifs = await prisma.notifications.findMany({
      where: {
        institutionId: SCA_INST_ID,
        title: `Subject Marks Returned: ${phySub.name}`,
      },
      take: 5,
    })
    assert.ok(returnNotifs.length > 0, "Teacher must receive notification when HoD returns marks")
    createdNotifIds.push(...returnNotifs.map((n: { id: string }) => n.id))

    // Step 4: Teacher sees return remark, re-submits -> HoD approves & publishes
    await runWithMockTeacherRole("teacher", async (svc) => {
      const entries = await svc.getResultEntries()
      const reopened = entries.find((e: any) => e.id === testEntryId)
      assert.equal(reopened?.entryStatus, "returned")
      assert.equal(reopened?.reviewerRemarks, "Recheck Q3 practical scoring.")

      await svc.saveResultMarks({
        resultEntryId: testEntryId,
        entryStatus: "submitted",
        rows: reopened.rows.slice(0, 3).map((r: any) => ({
          studentId: r.studentId,
          theoryMarks: 58,
          practicalMarks: 24,
          isAbsent: false,
          remarks: "Verified",
        })),
      })
    })

    await runWithMockTeacherRole("hod", async (svc) => {
      const approved = await svc.reviewSubjectResultAsHod({
        slug: "pra-gathi",
        resultEntryId: testEntryId,
        decision: "approve",
        hodRemarks: "Verified and approved.",
      })
      assert.equal(approved.entryStatus, "approved")

      const published = await svc.publishResultEntry(testEntryId, "published", "approved")
      assert.equal(published.publicationStatus, "published")
    })

    const schedAfter = await prisma.exam_schedules.findUnique({
      where: { id: createdScheduleId },
    })
    assert.equal(schedAfter?.isPublished, true, "Student portal visibility must be enabled on publish")

    const extraNotifs = await prisma.notifications.findMany({
      where: {
        institutionId: SCA_INST_ID,
        title: {
          in: [
            `Subject Marks Approved: ${phySub.name}`,
            `Subject Marks Published: ${phySub.name}`,
            `Exam Result Published: ${phySub.name}`,
          ],
        },
      },
    })
    createdNotifIds.push(...extraNotifs.map((n: { id: string }) => n.id))
  } finally {
    await prisma.exam_results.deleteMany({ where: { examScheduleId: createdScheduleId } }).catch(() => {})
    if (testEntryId) {
      await prisma.approval_requests
        .deleteMany({
          where: {
            institutionId: SCA_INST_ID,
            requestedDataJson: { contains: testEntryId },
          },
        })
        .catch(() => {})
      await prisma.audit_logs
        .deleteMany({ where: { institutionId: SCA_INST_ID, entityId: testEntryId } })
        .catch(() => {})
    }
    if (createdNotifIds.length > 0) {
      await prisma.notificationRecipient
        .deleteMany({ where: { notificationId: { in: createdNotifIds } } })
        .catch(() => {})
      await prisma.notifications
        .deleteMany({ where: { id: { in: createdNotifIds } } })
        .catch(() => {})
    }
    await prisma.exam_schedules.deleteMany({ where: { id: createdScheduleId } }).catch(() => {})
  }
})

test("Items 1, 4, 5 (Live DB E2E): Per-role Bell separation (old+new), Class Teacher Communication announcement, and Unselected Profile Photo = null", async () => {
  const createdIds: string[] = []
  try {
    // Item 5: Profile photo is null/undefined until explicitly selected/uploaded, while real uploaded photos are preserved
    const vidhyaUser = await prisma.users.findUniqueOrThrow({
      where: { id: "6c1ec4f9-9f38-4a82-b112-334963db72ca" },
      select: { avatarUrl: true },
    })
    assert.equal(vidhyaUser.avatarUrl, null, "Un-uploaded teacher avatarUrl must remain null (no default/seeded image)")

    const sumitUser = await prisma.users.findUniqueOrThrow({
      where: { id: SUMIT_USER_ID },
      select: { avatarUrl: true },
    })
    const expectedSumitPhoto = sumitUser.avatarUrl?.trim() || undefined
    if (sumitUser.avatarUrl) {
      assert.ok(
        sumitUser.avatarUrl.startsWith("https://") || sumitUser.avatarUrl.startsWith("/uploads/"),
        "Existing uploaded photo must be a real user-uploaded URL",
      )
    }

    for (const workspaceRole of ["teacher", "class_teacher", "hod"] as const) {
      await runWithMockTeacherRole(workspaceRole, async (svc) => {
        const profile = await svc.getTeacherProfile()
        assert.equal(
          profile.photoUrl,
          expectedSumitPhoto,
          `${workspaceRole} profile.photoUrl must match real user avatarUrl`,
        )
      })
    }

    // Item 1: Class Teacher can publish Department announcement to HoD & staff via Communication
    let annId = ""
    await runWithMockTeacherRole("class_teacher", async (svc) => {
      const createdAnn = await svc.createAnnouncement({
        title: "E2E Class Teacher Dept Sync",
        content: "1st PUC - Section A remedial schedule ready for HoD review.",
        audience: "Department",
        priority: "normal",
        isPinned: false,
      })
      annId = createdAnn.id
      assert.ok(annId)
      createdIds.push(annId)
    })

    // Item 4: Create role-scoped notifications (HoD, Class Teacher, Teacher + legacy) and verify strict isolation
    const [nHodId, nCtId, nTeacherId, nLegacyHodId] = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
    ]
    createdIds.push(nHodId, nCtId, nTeacherId, nLegacyHodId)

    await prisma.notifications.createMany({
      data: [
        {
          id: nHodId,
          institutionId: SCA_INST_ID,
          title: "Faculty Leave Request: E2E Check",
          message: "Leave submitted for HoD approval",
          category: "ACADEMIC",
          audienceRole: "HOD",
        },
        {
          id: nCtId,
          institutionId: SCA_INST_ID,
          title: "Section Result Approved: 1st PUC-A E2E",
          message: "HoD approved section results",
          category: "EXAMINATION",
          audienceRole: "CLASS_TEACHER",
        },
        {
          id: nTeacherId,
          institutionId: SCA_INST_ID,
          title: "Subject Marks Approved: E2E Physics",
          message: "HoD approved your Physics marks",
          category: "EXAMINATION",
          audienceRole: "TEACHER",
        },
        {
          id: nLegacyHodId,
          institutionId: SCA_INST_ID,
          title: "Lecture Log Submitted for Approval: Legacy Chemistry",
          message: "Legacy notification stored with audienceRole=TEACHER",
          category: "ACADEMIC",
          audienceRole: "TEACHER",
        },
      ],
    })
    await prisma.notificationRecipient.createMany({
      data: [nHodId, nCtId, nTeacherId, nLegacyHodId].map((nid) => ({
        id: crypto.randomUUID(),
        notificationId: nid,
        userId: SUMIT_USER_ID,
        isRead: false,
      })),
    })

    await runWithMockSessionUser(
      {
        userId: SUMIT_USER_ID,
        institutionId: SCA_INST_ID,
        institutionSlug: "pra-gathi",
        role: "TEACHER",
        fullName: "Sumit Kumar",
      },
      async () => {
        const routeMod = await import(`../app/api/shared/notifications/route?t=${Date.now()}`)

        const [resHod, resCt, resTeacher] = await Promise.all([
          routeMod.GET(new NextRequest("http://localhost:3000/api/shared/notifications?teacherRole=hod")),
          routeMod.GET(new NextRequest("http://localhost:3000/api/shared/notifications?teacherRole=class_teacher")),
          routeMod.GET(new NextRequest("http://localhost:3000/api/shared/notifications?teacherRole=teacher")),
        ])
        const [jHod, jCt, jTeacher] = await Promise.all([resHod.json(), resCt.json(), resTeacher.json()])

        const hodTitles = jHod.data.map((x: any) => x.title)
        const ctTitles = jCt.data.map((x: any) => x.title)
        const teacherTitles = jTeacher.data.map((x: any) => x.title)

        assert.ok(hodTitles.includes("Faculty Leave Request: E2E Check"))
        assert.ok(hodTitles.includes("Lecture Log Submitted for Approval: Legacy Chemistry"))
        assert.ok(!hodTitles.includes("Section Result Approved: 1st PUC-A E2E"))
        assert.ok(!hodTitles.includes("Subject Marks Approved: E2E Physics"))

        assert.ok(ctTitles.includes("Section Result Approved: 1st PUC-A E2E"))
        assert.ok(!ctTitles.includes("Faculty Leave Request: E2E Check"))
        assert.ok(!ctTitles.includes("Subject Marks Approved: E2E Physics"))

        assert.ok(teacherTitles.includes("Subject Marks Approved: E2E Physics"))
        assert.ok(!teacherTitles.includes("Faculty Leave Request: E2E Check"))
        assert.ok(!teacherTitles.includes("Section Result Approved: 1st PUC-A E2E"))
        assert.ok(!teacherTitles.includes("Lecture Log Submitted for Approval: Legacy Chemistry"))

        // Parent advisory must never appear in any workspace bell
        for (const list of [hodTitles, ctTitles, teacherTitles]) {
          assert.ok(!list.some((t: string) => t.includes("Academic & Attendance Advisory")))
        }

        // Scoped Mark All Read in Subject Teacher mode must preserve unread HoD & Class Teacher notifications
        const markRes = await routeMod.POST(
          new NextRequest("http://localhost:3000/api/shared/notifications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ markAll: true, teacherRole: "teacher" }),
          })
        )
        assert.equal(markRes.status, 200)

        const recRows = await prisma.notificationRecipient.findMany({
          where: { userId: SUMIT_USER_ID, notificationId: { in: [nHodId, nCtId, nTeacherId] } },
        })
        const byNotif = new Map(recRows.map((r: any) => [r.notificationId, r.isRead]))
        assert.equal(byNotif.get(nTeacherId), true, "Teacher notification should be marked read")
        assert.equal(byNotif.get(nHodId), false, "HoD notification must stay unread")
        assert.equal(byNotif.get(nCtId), false, "Class Teacher notification must stay unread")
      }
    )
  } finally {
    if (createdIds.length > 0) {
      await prisma.notificationRecipient
        .deleteMany({ where: { notificationId: { in: createdIds } } })
        .catch(() => {})
      await prisma.notifications
        .deleteMany({ where: { id: { in: createdIds } } })
        .catch(() => {})
    }
  }
})

test("Subject Teacher Dashboard & Role Workspaces (Live DB E2E): getTeacherDashboardOverview loads cleanly across teacher, class_teacher, and hod", async () => {
  for (const workspaceRole of ["teacher", "class_teacher", "hod"] as const) {
    await runWithMockTeacherRole(workspaceRole, async (svc) => {
      const overview = await svc.getTeacherDashboardOverview("pra-gathi")
      assert.ok(overview?.data, `${workspaceRole} dashboard overview data must load`)
      assert.equal(overview.data.profile.institutionId, SCA_INST_ID)
      assert.ok(Array.isArray(overview.slots))
      assert.ok(Array.isArray(overview.data.announcements))
      assert.ok(Array.isArray(overview.data.notifications))
    })
  }
})
