import { NextRequest, NextResponse } from "next/server";
import { getTeacherSession } from "@/lib/auth/teacher-session";
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const teacherSession = await getTeacherSession(slug, { req });
    if (!teacherSession) {
      return NextResponse.json(
        { success: false, authenticated: false, error: "Not authenticated" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const branding = await resolveInstitutionBranding(
      teacherSession.institution.id,
      teacherSession.institution.name,
    );
    const session = {
      userId: teacherSession.user.id,
      email: teacherSession.profile.email,
      role: "TEACHER",
      fullName: teacherSession.profile.fullName,
      institutionId: teacherSession.institution.id,
      institutionName: branding.displayName,
      institutionCode: branding.code,
      institutionSlug: branding.slug,
    };

    return NextResponse.json(
      {
        success: true,
        authenticated: true,
        data: {
          session,
          branding,
          user: {
            ...session,
            teacherId: teacherSession.teacher.id,
            employeeId: teacherSession.profile.employeeCode,
            designation: teacherSession.profile.designation,
            department: teacherSession.profile.departmentName,
          },
          slug,
        },
      },
      { headers: { "Cache-Control": "private, no-store, must-revalidate" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to retrieve session",
      },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
