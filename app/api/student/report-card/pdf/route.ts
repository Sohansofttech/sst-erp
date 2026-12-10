import { NextRequest, NextResponse } from "next/server"
import { getSession, requireAuth } from "@/lib/auth/session"
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize"
import { getTeacherSessionToken, verifyTeacherSession } from "@/lib/auth/teacher-session"
import {
  checkTeacherSectionAllocation,
  getStaffPreviewReportCard,
} from "@/lib/services/teacher.service"
import { getStudentPublishedReportCards } from "@/lib/services/section-results.service"
import { renderReportCardPdf } from "@/lib/services/report-card-pdf.service"
import db from "@/lib/db"
import type { StudentReportCard } from "@/types/teacher"

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url)
    const examScheduleId = url.searchParams.get("examScheduleId")?.trim()
    const download = url.searchParams.get("download") === "1"
    const requestedStudentId = url.searchParams.get("studentId")?.trim()

    if (!examScheduleId) {
      return NextResponse.json(
        { success: false, error: "examScheduleId is required." },
        { status: 400 }
      )
    }

    const erpSession = await getSession(req).catch(() => null)
    const erpRole = (erpSession?.role || "").toUpperCase()
    const shouldCheckTeacherToken =
      !erpSession || ["TEACHER", "ADMIN", "SUPER_ADMIN", "INSTITUTION_ADMIN"].includes(erpRole)

    const teacherToken = shouldCheckTeacherToken
      ? await getTeacherSessionToken(req)
      : undefined
    const teacherPayload = teacherToken
      ? await verifyTeacherSession(teacherToken).catch(() => null)
      : null

    let institutionId = ""
    let studentId = ""
    let isStaffViewer = false

    if (teacherPayload && (!erpSession || erpRole === "TEACHER")) {
      if (!requestedStudentId) {
        return NextResponse.json(
          { success: false, error: "studentId is required." },
          { status: 400 }
        )
      }
      if (
        teacherPayload.activeRole !== "class_teacher" &&
        teacherPayload.activeRole !== "hod" &&
        !teacherPayload.availableRoles?.includes("class_teacher") &&
        !teacherPayload.availableRoles?.includes("hod")
      ) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Class Teacher or HoD role required." },
          { status: 403 }
        )
      }
      const st = await db.student.findFirst({
        where: { id: requestedStudentId, institutionId: teacherPayload.institutionId },
        select: { id: true, currentSemester: true, currentSection: true },
      })
      if (!st) {
        return NextResponse.json(
          { success: false, error: "Student not found in your institution." },
          { status: 404 }
        )
      }
      const secId = `sec-${st.currentSemester === 1 ? "10" : st.currentSemester === 2 ? "11" : `sem${st.currentSemester}`}${String(st.currentSection || "A").toLowerCase()}`
      const isAllocated = await checkTeacherSectionAllocation(
        {
          teacher: { id: teacherPayload.teacherId },
          user: { id: teacherPayload.userId },
          institutionId: teacherPayload.institutionId,
          activeRole: teacherPayload.activeRole,
          availableRoles: teacherPayload.availableRoles,
          homeroomClass: teacherPayload.homeroomClass,
          department: teacherPayload.department,
        },
        secId
      )
      if (!isAllocated) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Not assigned to this student's section." },
          { status: 403 }
        )
      }
      institutionId = teacherPayload.institutionId
      studentId = st.id
      isStaffViewer = true
    } else if (erpSession) {
      const targetStudentId =
        requestedStudentId || erpSession.studentId || erpSession.activeChildId
      if (!targetStudentId) {
        return NextResponse.json(
          { success: false, error: "Missing student ID." },
          { status: 400 }
        )
      }
      const auth = await authorizeStudentOrParentAccess(erpSession, targetStudentId)
      institutionId = erpSession.institutionId
      studentId = auth.studentId
      isStaffViewer = ["ADMIN", "SUPER_ADMIN", "TEACHER", "INSTITUTION_ADMIN"].includes(erpRole)
    } else {
      await requireAuth(req)
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    // 1. Students & Parents MUST ONLY access PUBLISHED/LOCKED report cards
    const publishedCards = await getStudentPublishedReportCards(institutionId, studentId)
    let targetCard: StudentReportCard | undefined = publishedCards.find(
      (c) => c.examScheduleId === examScheduleId
    )

    // 2. Staff (Class Teacher / HoD / Admin) may preview/download an unpublished draft PDF if requested
    if (!targetCard && isStaffViewer && url.searchParams.get("preview") === "1") {
      targetCard =
        (await getStaffPreviewReportCard({
          institutionId,
          studentId,
          examScheduleId,
          fallbackTeacherName: teacherPayload?.fullName || erpSession?.fullName,
        })) ?? undefined
    }

    if (!targetCard) {
      return NextResponse.json(
        { success: false, error: "Report card is not published yet or unavailable." },
        { status: 404 }
      )
    }

    const pdf = await renderReportCardPdf({
      institutionId,
      reportCard: targetCard,
    })

    const safeRoll = targetCard.student.rollNumber.replace(/[^a-zA-Z0-9_-]/g, "_")
    const disposition = download ? "attachment" : "inline"

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="report-card-${safeRoll}.pdf"`,
        "Content-Length": pdf.length.toString(),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (err: any) {
    const status =
      err?.name === "UnauthorizedError" || err?.status === 401
        ? 401
        : err?.name === "ForbiddenError" || err?.status === 403
          ? 403
          : 500
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to generate report card PDF" },
      { status }
    )
  }
}
