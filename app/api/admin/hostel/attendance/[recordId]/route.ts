import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { updateHostelAttendanceRecord } from "@/lib/services/institution-admin.service";
import { requireWriteReq } from "@/lib/security/support-access";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

const VALID_STATUSES = ["PRESENT", "ABSENT", "ON_LEAVE", "OUT_PASS", "LATE"];

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ recordId: string }> }
) {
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
    const { recordId } = await params;
    const body = await req.json().catch(() => null);
    const status = body && typeof body === "object" && !Array.isArray(body) ? body.status : undefined;
    const notes = body && typeof body === "object" && !Array.isArray(body) && typeof body.notes === "string"
      ? body.notes.trim()
      : undefined;
    if (typeof status !== "string" || !VALID_STATUSES.includes(status)) {
      return NextResponse.json(
        { success: false, error: "A valid attendance status is required." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const updated = await updateHostelAttendanceRecord(institutionId, recordId, {
      status,
      markedById: userId,
      ...(notes !== undefined ? { notes } : {}),
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel attendance updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
