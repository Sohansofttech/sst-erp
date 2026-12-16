import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  submitHostelLeaveRequest,
  reviewHostelLeaveRequest,
  getHostelLeaveRequests,
  detectHostelSchemaCapabilities,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    const schema = await detectHostelSchemaCapabilities();
    if (!schema.hostelLeaveTables) {
      return NextResponse.json(
        { success: false, error: "Hostel leave data is unavailable because the required database tables are not installed." },
        { status: 503 }
      );
    }

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 50,
      maxTake: 100,
    });

    const studentId = req.nextUrl.searchParams.get("studentId") || undefined;
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const leaveType = req.nextUrl.searchParams.get("leaveType") || undefined;
    const blockParam = req.nextUrl.searchParams.get("blockId");
    const blockId = blockParam && blockParam !== "all" ? blockParam : undefined;
    const startDate = req.nextUrl.searchParams.get("startDate") ? new Date(req.nextUrl.searchParams.get("startDate")!) : undefined;
    const endDate = req.nextUrl.searchParams.get("endDate") ? new Date(req.nextUrl.searchParams.get("endDate")!) : undefined;

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const { requests, total } = await getHostelLeaveRequests(institutionId, {
      studentId,
      status,
      leaveType,
      ...(blockId ? { blockId } : {}),
      startDate,
      endDate,
      wardenUserId,
      take,
      skip,
    });

    return NextResponse.json({
      success: true,
      data: requests,
      pagination: buildPaginationMeta(page, take, total),
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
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
    const body = await req.json();

    const { leaveRequestId, status, adminRemarks } = body;

    if (!leaveRequestId || !status) {
      return NextResponse.json(
        { success: false, error: "Leave request ID and status are required." },
        { status: 400 }
      );
    }

    if (!["APPROVED", "REJECTED"].includes(status)) {
      return NextResponse.json(
        { success: false, error: "Invalid status. Must be APPROVED or REJECTED." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const updated = await reviewHostelLeaveRequest(institutionId, leaveRequestId, {
      status: status as "APPROVED" | "REJECTED",
      adminRemarks: adminRemarks?.trim() || undefined,
      adminUserId: userId,
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: `Leave request ${status.toLowerCase()} successfully.`,
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
