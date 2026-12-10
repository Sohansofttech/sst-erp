import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import {
  filterPublishedExamResultsForStudent,
  getStudentPublishedReportCards,
} from "@/lib/services/section-results.service";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);

    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const student = await db.student.findUnique({
      where: { id: studentId },
      include: {
        enrollments: {
          include: { course: true },
          orderBy: { enrolledDate: "desc" },
        },
      },
    });

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    const activeEnrollment =
      student.enrollments.find((e) => e.status === "ACTIVE") || student.enrollments[0];

    // 1. Upcoming exam schedules and timetables
    const examSchedules = await db.examSchedule.findMany({
      where: {
        institutionId: session.institutionId,
        semester: student.currentSemester,
        isPublished: true,
      },
      include: {
        slots: { orderBy: { examDate: "asc" } },
        admitCards: { where: { studentId } },
      },
      take: 100,
    });

    // 2. Hall Ticket (Admit card) details
    const admitCard = await db.examAdmitCard.findFirst({
      where: {
        studentId,
        institutionId: session.institutionId,
      },
      include: {
        examSchedule: {
          include: { slots: { orderBy: { examDate: "asc" } } },
        },
      },
      orderBy: { generatedAt: "desc" },
    });

    // 3. Past examination results (ONLY published examination schedules & published section results)
    const RESULTS_LIMIT = 500;
    const [rawResults, moderationRecords, reportCards] = await Promise.all([
      db.examResult.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
          examSchedule: {
            isPublished: true,
          },
        },
        include: {
          subject: true,
          examSchedule: true,
        },
        orderBy: { publishedAt: "desc" },
        take: RESULTS_LIMIT,
      }),
      db.approvalRequest.findMany({
        where: {
          institutionId: session.institutionId,
          requestType: "RESULT_MODERATION",
        },
        select: {
          requestedDataJson: true,
        },
      }),
      getStudentPublishedReportCards(session.institutionId, studentId),
    ]);

    const results = await filterPublishedExamResultsForStudent({
      institutionId: session.institutionId,
      semester: student.currentSemester,
      section: student.currentSection,
      results: rawResults,
    });
    const totalResults = results.length;

    const remarksByScheduleAndSubject = new Map<string, Record<string, string>>();
    for (const rec of moderationRecords) {
      try {
        const meta = rec.requestedDataJson ? JSON.parse(rec.requestedDataJson) : null;
        if (meta?.examScheduleId && meta?.subjectId && meta?.rowRemarks) {
          remarksByScheduleAndSubject.set(`${meta.examScheduleId}_${meta.subjectId}`, meta.rowRemarks);
        }
      } catch {
        // Ignore malformed metadata
      }
    }

    const totalCredits = results.reduce((sum, r) => sum + r.credits, 0);
    const totalWeightedPoints = results.reduce((sum, r) => sum + r.gradePoint * r.credits, 0);
    const cgpa = totalCredits > 0 ? (totalWeightedPoints / totalCredits).toFixed(2) : "0.00";

    const supplementaryResults = results.filter((r) => r.isSupplementary || !r.isPassed);

    return NextResponse.json({
      success: true,
      data: {
        institutionName: session.institutionName,
        schedules: examSchedules,
        admitCard: admitCard
          ? {
              id: admitCard.id,
              institutionName: session.institutionName,
              hallTicketNo: admitCard.hallTicketNo,
              isEligible: admitCard.isEligible,
              qrCodeData: admitCard.qrCodeData,
              examTitle: admitCard.examSchedule.title,
              startDate: admitCard.examSchedule.startDate,
              endDate: admitCard.examSchedule.endDate,
              slots: admitCard.examSchedule.slots,
              student: {
                name: `${student.firstName} ${student.lastName}`,
                rollNumber: student.rollNumber,
                admissionNumber: student.admissionNumber,
                course: activeEnrollment?.course?.name || "",
                semester: student.currentSemester,
              },
            }
          : null,
        results: results.map((r) => {
          const rowRemarks = remarksByScheduleAndSubject.get(`${r.examScheduleId}_${r.subjectId}`);
          return {
            id: r.id,
            examName: r.examSchedule.title,
            subjectCode: r.subject.code,
            subjectName: r.subject.name,
            internalMarks: r.internalMarks,
            externalMarks: r.externalMarks,
            totalMarks: r.totalMarks,
            grade: r.grade,
            gradePoint: r.gradePoint,
            credits: r.credits,
            isPassed: r.isPassed,
            isSupplementary: r.isSupplementary,
            remarks: rowRemarks?.[studentId] || null,
            publishedAt: r.publishedAt,
          };
        }),
        reportCards,
        cgpa,
        supplementaryExams: supplementaryResults,
        resultsPagination: {
          limit: RESULTS_LIMIT,
          total: totalResults,
          hasMore: totalResults > results.length,
        },
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch examinations" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}
