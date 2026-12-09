import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId, isParent } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const [student, standingRecord, mentoringRecords] = await Promise.all([
      db.student.findUnique({
        where: { id: studentId },
        include: {
          institution: {
            select: {
              id: true,
              name: true,
              code: true,
              slug: true,
              address: true,
              phone: true,
              email: true,
              website: true,
              city: true,
              state: true,
              country: true,
            },
          },
          user: { select: { email: true, phone: true, avatarUrl: true, fullName: true } },
          currentAcademicYear: { select: { id: true, name: true } },
          currentCourse: { select: { id: true, name: true, code: true } },
          currentClass: { select: { id: true, name: true } },
          currentSectionRel: { select: { id: true, name: true } },
          currentDepartment: { select: { id: true, name: true } },
          documents: true,
          guardianLinks: {
            include: {
              guardianAccount: {
                include: { user: { select: { email: true, phone: true } } },
              },
            },
          },
          enrollments: {
            include: { course: true, academicYear: true },
            orderBy: { semester: "desc" },
          },
        },
      }),
      db.approvalRequest.findFirst({
        where: {
          id: `apr-standing-${studentId}`,
          institutionId: session.institutionId,
          requestType: "SECTION_STANDING",
        },
        select: { requestedDataJson: true },
      }),
      db.mentoringRecord.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
          ...(isParent ? { isPrivateNote: false } : {}),
        },
        include: {
          mentorTeacher: {
            include: {
              user: { select: { fullName: true } },
            },
          },
        },
        orderBy: { sessionDate: "desc" },
        take: 5,
      }),
    ]);

    let standing: { standing: string; remark?: string | null; updatedBy?: string | null; updatedAt?: string | null } | null = null;
    if (standingRecord?.requestedDataJson) {
      try {
        const parsed = JSON.parse(standingRecord.requestedDataJson);
        if (parsed?.standing) {
          standing = {
            standing: parsed.standing,
            remark: parsed.remark || null,
            updatedBy: parsed.updatedBy || null,
            updatedAt: parsed.updatedAt || null,
          };
        }
      } catch {}
    }

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    let institution: any = student.institution;
    if (!institution && (student.institutionId || session.institutionId)) {
      const instId = student.institutionId || session.institutionId;
      institution = await db.institution.findUnique({
        where: { id: instId },
        select: {
          id: true,
          name: true,
          code: true,
          slug: true,
          address: true,
          phone: true,
          email: true,
          website: true,
          city: true,
          state: true,
          country: true,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        ...student,
        institution,
        standing,
        mentoringHistory: mentoringRecords.map((m) => ({
          id: m.id,
          sessionDate: m.sessionDate,
          topicsDiscussed: m.topicsDiscussed,
          followUpDate: m.followUpDate,
          mentorName: m.mentorTeacher?.user?.fullName || "Faculty Mentor",
        })),
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch profile" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}
