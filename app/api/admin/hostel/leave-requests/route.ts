import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  submitHostelLeaveRequest,
  reviewHostelLeaveRequest,
  getHostelLeaveRequests,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 50,
      maxTake: 100,
    });

    const studentId = req.nextUrl.searchParams.get("studentId") || undefined;
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const leaveType = req.nextUrl.searchParams.get("leaveType") || undefined;
    const startDate = req.nextUrl.searchParams.get("startDate") ? new Date(req.nextUrl.searchParams.get("startDate")!) : undefined;
    const endDate = req.nextUrl.searchParams.get("endDate") ? new Date(req.nextUrl.searchParams.get("endDate")!) : undefined;

    const { requests, total } = await getHostelLeaveRequests(institutionId, {
      studentId,
      status,
      leaveType,
      startDate,
      endDate,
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
    const { institutionId, userId } = await resolveAdminContext(req, {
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

    const updated = await reviewHostelLeaveRequest(institutionId, leaveRequestId, {
      status: status as "APPROVED" | "REJECTED",
      adminRemarks: adminRemarks?.trim() || undefined,
      adminUserId: userId,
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