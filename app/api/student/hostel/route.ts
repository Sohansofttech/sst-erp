import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import {
  getHostelAllocations,
  getHostelLeaveRequests,
  getMaintenanceTickets,
  getHostelAttendanceLogs,
  getHostelBlocks,
} from "@/lib/services/institution-admin.service";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);

    if (!session.studentId && !session.activeChildId) {
      return NextResponse.json(
        { success: false, error: "Student ID not found in session." },
        { status: 400 }
      );
    }

    const studentId = session.studentId || session.activeChildId!;
    const institutionId = session.institutionId;

    // Verify student belongs to institution
    await authorizeStudentOrParentAccess(session, studentId);

    const [allocation, leaveRequests, maintenanceTickets, attendanceLogs, blocks] = await Promise.all([
      getHostelAllocations(institutionId).then((list) => list.find((a) => a.studentId === studentId && a.status === "ACTIVE")),
      getHostelLeaveRequests(institutionId, { studentId, take: 20 }),
      getMaintenanceTickets(institutionId, { reportedById: session.userId, take: 20 }),
      getHostelAttendanceLogs(institutionId, { studentId, take: 30 }),
      getHostelBlocks(institutionId),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        allocation: allocation || null,
        leaveRequests: leaveRequests.requests,
        maintenanceTickets: maintenanceTickets.tickets,
        attendanceLogs: attendanceLogs.logs,
        blocks,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch hostel data" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}