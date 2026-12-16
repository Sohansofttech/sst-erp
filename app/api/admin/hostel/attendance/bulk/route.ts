import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { bulkUpdateHostelAttendanceRecords } from "@/lib/services/institution-admin.service";
import { requireWriteReq } from "@/lib/security/support-access";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

const VALID_STATUSES = ["PRESENT", "ABSENT", "ON_LEAVE", "OUT_PASS", "LATE"];

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Authenticated user identity is required." },
        { status: 401 }
      );
    }
    await requireWriteReq(req, institutionId);
    const body = await req.json().catch(() => null);
    const recordIds = body && typeof body === "object" && !Array.isArray(body) ? body.recordIds : undefined;
    const status = body && typeof body === "object" && !Array.isArray(body) ? body.status : undefined;

    if (
      !Array.isArray(recordIds) ||
      recordIds.length === 0 ||
      !recordIds.every((id) => typeof id === "string" && id) ||
      typeof status !== "string" ||
      !VALID_STATUSES.includes(status)
    ) {
      return NextResponse.json(
        { success: false, error: "At least one attendance record and a valid status are required." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const result = await bulkUpdateHostelAttendanceRecords(institutionId, recordIds, {
      status,
      markedById: userId,
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: `${result.updatedCount} hostel attendance records updated.`,
      data: result,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
