import { NextRequest, NextResponse } from "next/server";
import { requireAuth, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import {
  getHostelAllocations,
  getHostelLeaveRequests,
  getHostelAttendanceLogs,
} from "@/lib/services/institution-admin.service";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);

    const studentId = req.nextUrl.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!studentId) {
      return NextResponse.json(
        { success: false, error: "Student ID is required." },
        { status: 400 }
      );
    }

    const institutionId = session.institutionId;

    // Verify parent has access to this student
    await authorizeStudentOrParentAccess(session, studentId);

    const [allocation, leaveRequests, attendanceLogs] = await Promise.all([
      getHostelAllocations(institutionId).then((list) => list.find((a) => a.studentId === studentId && a.status === "ACTIVE")),
      getHostelLeaveRequests(institutionId, { studentId, take: 20 }),
      getHostelAttendanceLogs(institutionId, { studentId, take: 30 }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        allocation: allocation || null,
        leaveRequests: leaveRequests.requests,
        attendanceLogs: attendanceLogs.logs,
      },
    });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError") {
      return NextResponse.json({ success: false, error: err.message }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch hostel data" },
      { status: err instanceof ForbiddenError || err?.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}