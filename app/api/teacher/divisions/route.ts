import { NextRequest, NextResponse } from "next/server";
import { getSession, getAuthErrorStatus } from "@/lib/auth/session";
import { getTeacherAssignedDivisions, invalidateTeacherDivisionsCache } from "@/lib/auth/teacher-divisions";
import db from "@/lib/db";

const TEACHER_DIVISION_ALLOWED_ROLES = new Set([
  "TEACHER",
  "FACULTY",
  "HOD",
  "ADMIN",
  "INSTITUTION_ADMIN",
  "SUPER_ADMIN",
]);

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session || !session.institutionId) {
      return NextResponse.json({ success: false, error: "Unauthorized session" }, { status: 401 });
    }
    if (!TEACHER_DIVISION_ALLOWED_ROLES.has((session.role || "").toUpperCase())) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Faculty or administrator role required." },
        { status: 403 }
      );
    }

    const institutionId = session.institutionId;
    const userId = session.userId;
    const teacherId = (session as any).teacherId;
    const cookieDivId = req.cookies.get("sst_active_division")?.value;

    const data = await getTeacherAssignedDivisions({
      institutionId,
      userId,
      teacherId,
      activeCookieDivisionId: cookieDivId,
    });

    return NextResponse.json({
      success: true,
      ...data,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: getAuthErrorStatus(error) ?? 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session || !session.institutionId) {
      return NextResponse.json({ success: false, error: "Unauthorized session" }, { status: 401 });
    }
    if (!TEACHER_DIVISION_ALLOWED_ROLES.has((session.role || "").toUpperCase())) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Faculty or administrator role required." },
        { status: 403 }
      );
    }

    const { divisionId } = await req.json();
    if (!divisionId) {
      return NextResponse.json({ success: false, error: "divisionId is required" }, { status: 400 });
    }

    const institutionId = session.institutionId;
    const userId = session.userId;
    const teacherId = (session as any).teacherId;

    // Server-side authorization check: verify teacher has assignment or membership in target division
    const [assignment, membership, targetDiv] = await Promise.all([
      db.staffDivisionAssignment.findFirst({
        where: {
          institutionId,
          divisionId,
          staff: {
            OR: [
              { userId },
              ...(teacherId ? [{ id: teacherId }] : []),
            ],
          },
          status: "ACTIVE",
        },
      }),
      db.divisionMembership.findFirst({
        where: {
          institutionId,
          divisionId,
          userId,
          status: "ACTIVE",
        },
      }),
      db.institutionDivision.findFirst({
        where: { id: divisionId, institutionId, status: "ACTIVE" },
      }),
    ]);

    if (!targetDiv) {
      return NextResponse.json(
        { success: false, error: "Division not found or inactive in this institution." },
        { status: 404 }
      );
    }

    // If teacher has explicit assignments but not this one, reject!
    const totalAssignments = await db.staffDivisionAssignment.count({
      where: {
        institutionId,
        staff: {
          OR: [
            { userId },
            ...(teacherId ? [{ id: teacherId }] : []),
          ],
        },
        status: "ACTIVE",
      },
    });

    if (totalAssignments > 0 && !assignment && !membership) {
      return NextResponse.json(
        { success: false, error: "Security Violation: You are not assigned to this educational division." },
        { status: 403 }
      );
    }

    // Set cookie on response
    const response = NextResponse.json({
      success: true,
      message: "Active division switched successfully.",
      activeDivisionId: divisionId,
      activeDivisionName: targetDiv.name,
    });

    response.cookies.set({
      name: "sst_active_division",
      value: divisionId,
      path: "/",
      httpOnly: false,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60, // 30 days
    });

    return response;
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: getAuthErrorStatus(error) ?? 500 });
  }
}
