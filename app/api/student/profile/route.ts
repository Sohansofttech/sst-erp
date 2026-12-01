import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import {
  buildStudentProfileProjection,
  resolveActiveStudentEnrollment,
} from "@/lib/utils/student-portal";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    let requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId && session.role === "STUDENT") {
      const studentRec = await db.student.findFirst({
        where: { userId: session.userId, institutionId: session.institutionId },
        select: { id: true },
      });
      if (studentRec) {
        requestedStudentId = studentRec.id;
        session.studentId = studentRec.id;
      }
    }

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const requestedDivisionId =
      url.searchParams.get("divisionId") ||
      req.headers.get("x-division-id") ||
      req.cookies.get("sst_active_division")?.value ||
      null;

    const [student, profileMetaSetting] = await Promise.all([
      db.student.findFirst({
        where: {
          id: studentId,
          institutionId: session.institutionId,
        },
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
              logoUrl: true,
            },
          },
          user: { select: { email: true, phone: true, avatarUrl: true, fullName: true } },
          currentCourse: true,
          currentAcademicYear: true,
          currentClass: true,
          currentDepartment: true,
          currentDivision: { select: { id: true, name: true, code: true, type: true } },
          documents: true,
          guardianLinks: {
            include: {
              guardianAccount: {
                include: { user: { select: { email: true, phone: true } } },
              },
            },
          },
          enrollments: {
            include: {
              course: true,
              academicYear: true,
              class: true,
              division: { select: { id: true, name: true, code: true, type: true } },
            },
            orderBy: { semester: "desc" },
          },
        },
      }),
      (db as any).platformSetting
        ?.findUnique({ where: { key: `student_profile_meta:${studentId}` } })
        .catch(() => null),
    ]);

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    const enrichedStudent =
      (profileMetaSetting?.value as any)?.fatherName !== undefined
        ? { ...student, fatherName: (profileMetaSetting.value as any).fatherName }
        : student;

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
          logoUrl: true,
        },
      });
    }

    const activeEnrollment = resolveActiveStudentEnrollment(
      enrichedStudent.enrollments,
      requestedDivisionId
    );
    const resolvedProfile = buildStudentProfileProjection(
      enrichedStudent,
      institution,
      requestedDivisionId
    );

    return NextResponse.json(
      {
        success: true,
        data: {
          ...enrichedStudent,
          institution,
          activeEnrollment,
          profile: resolvedProfile,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch profile" },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
