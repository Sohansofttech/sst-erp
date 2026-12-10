import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getHostelAllocations,
  createHostelAllocationV2,
  vacateHostelBedV2,
  transferHostelAllocationV2,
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

    const divisionId = req.nextUrl.searchParams.get("divisionId") || undefined;
    const allocations = await getHostelAllocations(institutionId, divisionId);

    const total = allocations.length;
    const paginatedAllocations = allocations.slice(skip, skip + take);

    return NextResponse.json({
      success: true,
      data: paginatedAllocations,
      pagination: buildPaginationMeta(page, take, total),
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { studentId, bedId } = body;

    if (!studentId || !bedId) {
      return NextResponse.json(
        { success: false, error: "Student ID and bed ID are required." },
        { status: 400 }
      );
    }

    const allocation = await createHostelAllocationV2(institutionId, {
      studentId,
      bedId,
      actorUserId: userId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel accommodation allocated successfully.",
      data: allocation,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { allocationId, newBedId } = body;

    if (!allocationId || !newBedId) {
      return NextResponse.json(
        { success: false, error: "Allocation ID and new bed ID are required." },
        { status: 400 }
      );
    }

    const transferred = await transferHostelAllocationV2(institutionId, allocationId, {
      newBedId,
      actorUserId: userId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel bed transfer completed.",
      data: transferred,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const allocationId = req.nextUrl.searchParams.get("allocationId");

    if (!allocationId) {
      return NextResponse.json(
        { success: false, error: "Allocation ID is required." },
        { status: 400 }
      );
    }

    await vacateHostelBedV2(institutionId, allocationId, userId);

    return NextResponse.json({
      success: true,
      message: "Hostel allocation vacated successfully.",
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}