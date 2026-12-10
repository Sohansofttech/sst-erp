import "dotenv/config"
import assert from "node:assert/strict"
import crypto from "node:crypto"
import db from "../lib/db"
import {
  createDbSessionRecord,
  revokeDbSession,
  signTeacherSession,
  TeacherAuthError,
} from "../lib/auth/teacher-session"
import {
  getHodSectionResultApprovalsPageData,
  getResultEntries,
  getSectionResultsWorkspaceData,
  publishApprovedSectionResult,
  reviewSectionResultAsHod,
  saveResultMarks,
  saveSectionResultDraft,
  submitSectionResultToHod,
} from "../lib/services/teacher.service"
import {
  deterministicApprovalUuid,
  filterPublishedExamResultsForStudent,
  getStudentPublishedReportCards,
  makeSectionResultKey,
  reconcileRegisterStatuses,
} from "../lib/services/section-results.service"
import { renderReportCardPdf } from "../lib/services/report-card-pdf.service"
import { GET as getReportCardPdfRoute } from "../app/api/student/report-card/pdf/route"
import { AUTH_COOKIE_NAME, signToken } from "../lib/auth/jwt"
import { NextRequest } from "next/server"

async function runTests() {
  console.log("=== SECTION RESULTS & REPORT CARDS E2E TESTS (REAL DB DATA) ===")

  const createdSessionIds: string[] = []
  const createdSessionTokenHashes: string[] = []
  let createdExamScheduleId: string | null = null
  const createdExamResultIds: string[] = []
  const createdApprovalIds: string[] = []
  const createdNotificationIds: string[] = []
  let testSectionKey: string | null = null
  let instId = ""

  try {
    // 1. Unit invariant check for Bug #6 (Moderation: Draft + Publication: Published)
    const r1 = reconcileRegisterStatuses({
      rawModStatus: "DRAFT",
      rawPubStatus: null,
      hasModRecord: true,
      hasPubRecord: false,
      isSchedulePublished: true,
      hasPersistedMarks: true,
      coveringSectionStatus: null,
    })
    assert.equal(r1.entryStatus, "draft")
    assert.equal(r1.publicationStatus, "draft", "Draft moderation must NEVER show Publication: Published")

    const r2 = reconcileRegisterStatuses({
      rawModStatus: "DRAFT",
      rawPubStatus: "APPROVED",
      hasModRecord: true,
      hasPubRecord: true,
      isSchedulePublished: true,
      hasPersistedMarks: true,
      coveringSectionStatus: null,
    })
    assert.equal(r2.publicationStatus, "published")
    assert.notEqual(r2.entryStatus, "draft", "Published register must NEVER show Moderation: Draft")

    const r3 = reconcileRegisterStatuses({
      rawModStatus: null,
      rawPubStatus: null,
      hasModRecord: true,
      hasPubRecord: false,
      isSchedulePublished: true,
      hasPersistedMarks: false,
      coveringSectionStatus: null,
    })
    assert.equal(r3.entryStatus, "draft")
    assert.equal(r3.publicationStatus, "draft", "Empty register must stay Draft/Draft")
    console.log("PASS 1: Bug #6 reconciliation invariants verified.")

    // 2. Load real institution, teachers, students, parent, subjects from live DB
    const inst = await db.institution.findFirst({
      where: { id: "0772a46b-05dd-4ee7-beaa-f39e423bbf23", isActive: true },
    })
    assert.ok(inst, "Real test institution 0772a46b must exist")
    instId = inst.id

    const slug = inst.slug || inst.code || inst.id

    const [ctTeacher, subjectOnlyTeacher, otherInst, subjects, students, ay] = await Promise.all([
      db.teacher.findFirst({
        where: { institutionId: instId, employeeId: "AIT089" },
        include: { user: true },
      }),
      db.teacher.findFirst({
        where: { institutionId: instId, employeeId: "FAC-7470" },
        include: { user: true },
      }),
      db.institution.findFirst({
        where: { id: { not: instId }, isActive: true },
      }),
      db.subject.findMany({
        where: { institutionId: instId, semester: 1 },
        orderBy: { code: "asc" },
        take: 2,
      }),
      db.student.findMany({
        where: { institutionId: instId, currentSemester: 1, currentSection: "A", status: "ACTIVE" },
        include: {
          guardianLinks: {
            where: { isVerified: true, canAccessPortal: true },
            include: { guardianAccount: { include: { user: true } } },
          },
        },
        orderBy: { rollNumber: "asc" },
        take: 5,
      }),
      db.academicYear.findFirst({
        where: { institutionId: instId },
        orderBy: { startDate: "desc" },
      }),
    ])

    assert.ok(ctTeacher && ctTeacher.user, "Real CT/HoD teacher must exist")
    assert.ok(subjectOnlyTeacher && subjectOnlyTeacher.user, "Real subject teacher must exist")
    assert.ok(subjects.length >= 2, "At least 2 semester-1 subjects must exist")
    assert.ok(students.length >= 2, "At least 2 Sem-1 Section-A students must exist")
    assert.ok(ay, "AcademicYear must exist")

    const targetStudent = students.find((s) => s.userId) || students[0]
    const linkedParentUserId = targetStudent.guardianLinks?.[0]?.guardianAccount?.userId || null

    // Create a dedicated ExamSchedule for this real-data test so existing schedules remain untouched
    createdExamScheduleId = crypto.randomUUID()
    await db.examSchedule.create({
      data: {
        id: createdExamScheduleId,
        institutionId: instId,
        academicYearId: ay.id,
        semester: 1,
        title: "E2E Real-Data Unit Assessment Test",
        examType: "FINAL",
        startDate: new Date(),
        endDate: new Date(),
        isPublished: false,
      },
    })

    // Helper to switch active test session token
    const activateSession = async (
      teacherRec: any,
      activeRole: "teacher" | "class_teacher" | "hod",
      availableRoles: Array<"teacher" | "class_teacher" | "hod">,
      homeroomClass?: string
    ) => {
      const now = Date.now()
      const token = await signTeacherSession({
        userId: teacherRec.userId,
        teacherId: teacherRec.id,
        institutionId: instId,
        institutionSlug: slug,
        email: teacherRec.user.email,
        fullName: teacherRec.user.fullName || "Faculty",
        employeeId: teacherRec.employeeId,
        designation: teacherRec.designation,
        department: teacherRec.department,
        homeroomClass,
        activeRole,
        availableRoles,
        issuedAt: now,
        expiresAt: now + 3600_000,
        lastActivity: now,
      })
      const sid = crypto.randomUUID()
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex")
      createdSessionIds.push(sid)
      createdSessionTokenHashes.push(tokenHash)
      await createDbSessionRecord({
        id: sid,
        tokenHash,
        userId: teacherRec.userId,
        institutionId: instId,
        activeRole,
        expiresAt: new Date(now + 3600_000),
      })
      process.env.TEST_TEACHER_SESSION_TOKEN = token
      return token
    }

    // 3. Role Security: Subject-only teacher MUST be forbidden from CT/HoD section result actions
    await activateSession(subjectOnlyTeacher, "teacher", ["teacher"])
    try {
      await getSectionResultsWorkspaceData(slug, createdExamScheduleId)
      assert.fail("Subject-only teacher must be rejected from CT Section Results")
    } catch (err: any) {
      assert.ok(err instanceof TeacherAuthError && err.status === 403)
    }
    try {
      await getHodSectionResultApprovalsPageData(slug)
      assert.fail("Subject-only teacher must be rejected from HoD Result Approvals")
    } catch (err: any) {
      assert.ok(err instanceof TeacherAuthError && err.status === 403)
    }
    console.log("PASS 2: Role checks block subject-only teacher from CT & HoD endpoints.")

    // 4. Tenant Isolation: Wrong campus slug must fail
    if (otherInst) {
      try {
        await getSectionResultsWorkspaceData(otherInst.slug || otherInst.id, createdExamScheduleId)
        assert.fail("Cross-institution slug must be rejected")
      } catch (err: any) {
        assert.ok(err instanceof TeacherAuthError)
      }
      console.log("PASS 3: Cross-institution access blocked.")
    }

    // 5. Enter real marks for 2 subjects via Results Tracker (`saveResultMarks`)
    await activateSession(ctTeacher, "teacher", ["teacher", "class_teacher", "hod"], "Class 10-A")
    const entries = await getResultEntries()
    for (const e of entries) {
      assert.ok(
        !(e.entryStatus === "draft" && e.publicationStatus === "published"),
        `Bug #6 check failed on ${e.id}: entryStatus=${e.entryStatus}, pubStatus=${e.publicationStatus}`
      )
    }

    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const sub = subjects[sIdx]
      const entryId = `re-${createdExamScheduleId}-${sub.id}`
      createdApprovalIds.push(deterministicApprovalUuid("apr-res", entryId))
      const saved = await saveResultMarks({
        resultEntryId: entryId,
        entryStatus: "submitted",
        rows: students.map((st, idx) => {
          createdExamResultIds.push(`res-${createdExamScheduleId}-${st.id}-${sub.id}`)
          return {
            studentId: st.id,
            theoryMarks: 52 + idx * 3 + sIdx * 2,
            practicalMarks: 22 + idx,
            isAbsent: false,
            remarks: `Real test mark ${sIdx + 1}`,
          }
        }),
      })
      assert.equal(saved.entryStatus, "submitted")
      assert.equal(saved.publicationStatus, "draft")
    }
    console.log("PASS 4: Subject-level marks saved via Results Tracker with zero Draft+Published bug.")

    // 6. Verify students see NOTHING before Section Result is published
    const prePublishCards = await getStudentPublishedReportCards(instId, targetStudent.id)
    assert.equal(
      prePublishCards.some((c) => c.examScheduleId === createdExamScheduleId),
      false,
      "Students must NOT see unpublished report card"
    )
    const preRawRes = await db.examResult.findMany({
      where: { institutionId: instId, studentId: targetStudent.id, examScheduleId: createdExamScheduleId },
      include: { examSchedule: { select: { isPublished: true } } },
    })
    const preFiltered = await filterPublishedExamResultsForStudent({
      institutionId: instId,
      semester: 1,
      section: "A",
      results: preRawRes,
    })
    assert.equal(preFiltered.length, 0, "Students must see 0 ExamResult rows before publication")
    console.log("PASS 5: Student visibility gate blocks all unpublished marks & report cards.")

    // 7. Class Teacher compiles Section Results, saves draft + standing + remarks, then submits to HoD
    const ctToken = await activateSession(ctTeacher, "class_teacher", ["class_teacher"], "Class 10-A")
    const erpTeacherToken = await signToken({
      userId: ctTeacher.userId,
      email: ctTeacher.user.email,
      fullName: ctTeacher.user.fullName || "Faculty",
      role: "TEACHER",
      institutionId: instId,
      institutionName: inst.name,
      institutionSlug: slug,
      passwordHash: ctTeacher.user.passwordHash,
    })

    // Verify dual-cookie (erp_session + sst_teacher_session) staff PDF preview works BEFORE publishing
    const previewReq = new NextRequest(
      `http://localhost:3000/api/student/report-card/pdf?studentId=${encodeURIComponent(
        targetStudent.id
      )}&examScheduleId=${encodeURIComponent(createdExamScheduleId)}&download=1&preview=1`,
      {
        headers: {
          cookie: `${AUTH_COOKIE_NAME}=${erpTeacherToken}; sst_teacher_session=${ctToken}`,
        },
      }
    )
    const previewRes = await getReportCardPdfRoute(previewReq)
    assert.equal(previewRes.status, 200, "Staff PDF preview with dual cookies must return 200")
    assert.equal(previewRes.headers.get("content-type"), "application/pdf")
    const previewBytes = Buffer.from(await previewRes.arrayBuffer())
    assert.equal(previewBytes.subarray(0, 5).toString("utf8"), "%PDF-")

    // Verify STUDENT cannot fetch unpublished PDF even with preview=1
    if (targetStudent.userId) {
      const stuUser = await db.user.findUnique({ where: { id: targetStudent.userId } })
      if (stuUser) {
        const stuToken = await signToken({
          userId: stuUser.id,
          email: stuUser.email,
          fullName: stuUser.fullName || "Student",
          role: "STUDENT",
          institutionId: instId,
          institutionName: inst.name,
          studentId: targetStudent.id,
          passwordHash: stuUser.passwordHash,
        })
        const stuBlockedReq = new NextRequest(
          `http://localhost:3000/api/student/report-card/pdf?examScheduleId=${encodeURIComponent(
            createdExamScheduleId
          )}&download=1&preview=1`,
          {
            headers: { cookie: `${AUTH_COOKIE_NAME}=${stuToken}` },
          }
        )
        const stuBlockedRes = await getReportCardPdfRoute(stuBlockedReq)
        assert.equal(stuBlockedRes.status, 404, "Student must be blocked from unpublished PDF even with preview=1")
      }
    }
    const ws = await getSectionResultsWorkspaceData(slug, createdExamScheduleId)
    assert.ok(ws.compilation, "Section compilation must be returned")
    assert.equal(ws.compilation.examScheduleId, createdExamScheduleId)
    assert.ok(ws.compilation.subjects.length >= 2, "Compilation must collect multiple subjects")
    assert.ok(ws.compilation.students.length >= 2, "Compilation must include section students")

    testSectionKey = ws.compilation.key
    createdApprovalIds.push(deterministicApprovalUuid("apr-sec-res", testSectionKey))

    // Section isolation: Class Teacher of 10-A cannot access 10-B unless assigned
    try {
      await getSectionResultsWorkspaceData(slug, createdExamScheduleId, "sec-10b")
      // Note: AIT089 has timetable slots in 10-B too, so let's test sec-sem9z (unassigned section)
      await getSectionResultsWorkspaceData(slug, createdExamScheduleId, "sec-sem9z")
      assert.fail("Unassigned section must be rejected")
    } catch (err: any) {
      assert.ok(err instanceof TeacherAuthError && err.status === 403)
    }

    const draftComp = await saveSectionResultDraft({
      slug,
      examScheduleId: createdExamScheduleId,
      sectionId: ws.compilation.sectionId,
      overallNote: "Compiled 2 subjects for Unit Assessment.",
      entries: ws.compilation.students.map((st) => ({
        studentId: st.studentId,
        standingTag: st.studentId === targetStudent.id ? "Good Standing" : "Academic Watch",
        classTeacherRemark: `CT Remark for ${st.fullName}`,
      })),
    })
    assert.equal(draftComp.status, "draft")
    assert.ok(draftComp.auditLog.some((a) => a.action === "SAVE_SECTION_RESULT_DRAFT"))

    // Class Teacher CANNOT directly publish unapproved section result
    try {
      await publishApprovedSectionResult({ slug, sectionResultKey: testSectionKey })
      assert.fail("CT must not publish unapproved section result")
    } catch (err: any) {
      assert.ok(err instanceof TeacherAuthError && err.status === 403)
    }

    const submittedComp = await submitSectionResultToHod({
      slug,
      examScheduleId: createdExamScheduleId,
      sectionId: ws.compilation.sectionId,
      overallNote: "Ready for HoD review.",
      entries: ws.compilation.students.map((st) => ({
        studentId: st.studentId,
        standingTag: "Good Standing",
        classTeacherRemark: `Verified remark for ${st.fullName}`,
      })),
    })
    assert.equal(submittedComp.status, "submitted")

    // Class Teacher CANNOT run HoD review actions
    try {
      await reviewSectionResultAsHod({
        slug,
        sectionResultKey: testSectionKey,
        action: "approve",
      })
      assert.fail("CT-only session must be blocked from HoD approval")
    } catch (err: any) {
      assert.ok(err instanceof TeacherAuthError && err.status === 403)
    }

    // Student still sees NOTHING while status === "submitted"
    const midCards = await getStudentPublishedReportCards(instId, targetStudent.id)
    assert.equal(
      midCards.some((c) => c.examScheduleId === createdExamScheduleId),
      false,
      "Student must NOT see report card while pending HoD approval"
    )
    console.log("PASS 6: Class Teacher draft, submit to HoD, role gate, and audit log verified.")

    // 8. HoD returns for correction, CT re-submits, HoD approves & publishes
    await activateSession(ctTeacher, "hod", ["teacher", "class_teacher", "hod"], "Class 10-A")
    const hodQueue = await getHodSectionResultApprovalsPageData(slug)
    assert.ok(
      hodQueue.compilations.some((c) => c.key === testSectionKey && c.status === "submitted"),
      "HoD queue must show submitted section result"
    )

    const returnedComp = await reviewSectionResultAsHod({
      slug,
      sectionResultKey: testSectionKey,
      action: "return",
      hodRemarks: "Please double-check remark formatting.",
    })
    assert.equal(returnedComp.status, "returned")

    // Still hidden from student
    assert.equal(
      (await getStudentPublishedReportCards(instId, targetStudent.id)).some(
        (c) => c.examScheduleId === createdExamScheduleId
      ),
      false
    )

    // CT re-submits
    await activateSession(ctTeacher, "class_teacher", ["class_teacher"], "Class 10-A")
    await submitSectionResultToHod({
      slug,
      examScheduleId: createdExamScheduleId,
      sectionId: ws.compilation.sectionId,
      overallNote: "Remarks updated and re-submitted.",
      entries: ws.compilation.students.map((st) => ({
        studentId: st.studentId,
        standingTag: "Good Standing",
        classTeacherRemark: `Final CT Remark for ${st.fullName}`,
      })),
    })

    // HoD approves & publishes
    await activateSession(ctTeacher, "hod", ["teacher", "class_teacher", "hod"], "Class 10-A")
    const publishedComp = await reviewSectionResultAsHod({
      slug,
      sectionResultKey: testSectionKey,
      action: "publish",
      hodRemarks: "Verified and approved for publication.",
    })
    assert.equal(publishedComp.status, "published")
    assert.ok(publishedComp.auditLog.length >= 4, "Audit log must capture all status transitions")
    for (const sub of publishedComp.subjects) {
      if (sub.enteredCount > 0) {
        createdApprovalIds.push(deterministicApprovalUuid("apr-pub", sub.resultEntryId))
        assert.equal(sub.publicationStatus, "published")
        assert.equal(sub.entryStatus, "approved")
      }
    }
    console.log("PASS 7: HoD return -> CT resubmit -> HoD publish & subject sync verified.")

    // 9. Student & Parent Notifications + Published Report Card + PDF verification
    const studentCards = await getStudentPublishedReportCards(instId, targetStudent.id)
    const rc = studentCards.find((c) => c.examScheduleId === createdExamScheduleId)
    assert.ok(rc, "Student must now receive published report card")
    assert.ok(rc.subjects.length >= 2, "Report card must contain all section subjects")
    assert.equal(rc.classTeacherRemark, `Final CT Remark for ${rc.student.fullName}`)
    assert.equal(rc.standingTag, "Good Standing")

    // Check notifications for student and linked parent
    if (targetStudent.userId) {
      const stuNotif = await db.notificationRecipient.findFirst({
        where: {
          userId: targetStudent.userId,
          notification: {
            institutionId: instId,
            title: { contains: "E2E Real-Data Unit Assessment Test" },
          },
        },
        include: { notification: true },
      })
      assert.ok(stuNotif, "Student must receive report card published notification")
      createdNotificationIds.push(stuNotif.notificationId)
    }
    if (linkedParentUserId) {
      const parentNotif = await db.notificationRecipient.findFirst({
        where: {
          userId: linkedParentUserId,
          notification: {
            institutionId: instId,
            title: { contains: "E2E Real-Data Unit Assessment Test" },
          },
        },
        include: { notification: true },
      })
      assert.ok(parentNotif, "Verified parent must receive report card published notification")
      createdNotificationIds.push(parentNotif.notificationId)
    }

    // Generate Report Card PDF (direct renderer + HTTP route as Student)
    const pdfBuf = await renderReportCardPdf({ institutionId: instId, reportCard: rc })
    assert.ok(pdfBuf.length > 1000, "Generated PDF must be non-empty")
    assert.equal(pdfBuf.subarray(0, 5).toString("utf8"), "%PDF-", "Output must be a valid PDF binary")

    if (targetStudent.userId) {
      const stuUser = await db.user.findUnique({ where: { id: targetStudent.userId } })
      if (stuUser) {
        const stuToken = await signToken({
          userId: stuUser.id,
          email: stuUser.email,
          fullName: stuUser.fullName || "Student",
          role: "STUDENT",
          institutionId: instId,
          institutionName: inst.name,
          studentId: targetStudent.id,
          passwordHash: stuUser.passwordHash,
        })
        const stuPdfReq = new NextRequest(
          `http://localhost:3000/api/student/report-card/pdf?examScheduleId=${encodeURIComponent(
            createdExamScheduleId
          )}&download=1`,
          {
            headers: { cookie: `${AUTH_COOKIE_NAME}=${stuToken}` },
          }
        )
        const stuPdfRes = await getReportCardPdfRoute(stuPdfReq)
        assert.equal(stuPdfRes.status, 200, "Student must download published PDF via HTTP route")
        assert.equal(stuPdfRes.headers.get("content-type"), "application/pdf")
      }
    }
    console.log("PASS 8: Student/Parent notifications, Report Card view, and PDF route verified.")

    console.log("\nALL SECTION RESULTS & REPORT CARD E2E TESTS PASSED!")
  } finally {
    delete process.env.TEST_TEACHER_SESSION_TOKEN
    // Cleanup test records cleanly
    try {
      for (const h of createdSessionTokenHashes) {
        await revokeDbSession(h).catch(() => {})
      }
      if (createdSessionIds.length > 0) {
        await (db as any).teacherPortalSession
          .deleteMany({ where: { id: { in: createdSessionIds } } })
          .catch(() => {})
      }
      if (createdExamResultIds.length > 0) {
        await db.examResult
          .deleteMany({ where: { id: { in: createdExamResultIds } } })
          .catch(() => {})
      }
      if (createdApprovalIds.length > 0) {
        await db.approvalRequest
          .deleteMany({ where: { id: { in: createdApprovalIds } } })
          .catch(() => {})
      }
      if (createdNotificationIds.length > 0) {
        await db.notification
          .deleteMany({ where: { id: { in: createdNotificationIds } } })
          .catch(() => {})
      }
      if (testSectionKey && instId) {
        await db.auditLog
          .deleteMany({
            where: { institutionId: instId, entityType: "SECTION_RESULT", entityId: testSectionKey },
          })
          .catch(() => {})
      }
      if (createdExamScheduleId) {
        await db.examSchedule
          .deleteMany({ where: { id: createdExamScheduleId } })
          .catch(() => {})
      }
    } catch (cleanupErr) {
      console.warn("Cleanup warning:", cleanupErr)
    }
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("TEST FAILED:", err)
    process.exit(1)
  })
