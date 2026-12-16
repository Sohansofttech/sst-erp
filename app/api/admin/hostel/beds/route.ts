import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getHostelBeds, updateBedStatus } from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 200,
      maxTake: 500,
    });

    const blockId = req.nextUrl.searchParams.get("blockId");
    const roomId = req.nextUrl.searchParams.get("roomId");
    const status = req.nextUrl.searchParams.get("status");

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    let beds = await getHostelBeds(institutionId, blockId || undefined, roomId || undefined, wardenUserId);

    if (status) {
      beds = beds.filter((b: { status: string }) => b.status === status);
    }

    const total = beds.length;
    const paginatedBeds = beds.slice(skip, skip + take);

    return NextResponse.json({
      success: true,
      data: paginatedBeds,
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
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { bedId, status } = body;

    if (!bedId || !status) {
      return NextResponse.json(
        { success: false, error: "Bed ID and status are required." },
        { status: 400 }
      );
    }

    if (!["VACANT", "OCCUPIED", "MAINTENANCE", "RESERVED"].includes(status)) {
      return NextResponse.json(
        { success: false, error: "Invalid status. Must be VACANT, OCCUPIED, MAINTENANCE, or RESERVED." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const bed = await updateBedStatus(institutionId, bedId, status as any, userId, wardenUserId);

    return NextResponse.json({
      success: true,
      message: "Bed status updated successfully.",
      data: bed,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}