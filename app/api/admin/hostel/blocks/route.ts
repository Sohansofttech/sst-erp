import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  detectHostelSchemaCapabilities,
  getHostelBlocks,
  createHostelBlock,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { createWardenScopeForbiddenError, getScopedWardenUserId } from "@/lib/hostel/warden-scope";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    const caps = await detectHostelSchemaCapabilities();
    if (!caps.hostelInfrastructureTables) {
      return NextResponse.json(
        {
          success: false,
          error: "Hostel building, room, and bed tables are not installed on this database.",
        },
        { status: 503 },
      );
    }

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 50,
      maxTake: 100,
    });

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const blocks = await getHostelBlocks(institutionId, wardenUserId);
    const total = blocks.length;
    const paginatedBlocks = blocks.slice(skip, skip + take);

    return NextResponse.json({
      success: true,
      data: paginatedBlocks,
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
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    if (getScopedWardenUserId(userRole, userId)) {
      throw createWardenScopeForbiddenError("Forbidden: Only Institution Admins can create hostel buildings or blocks.");
    }
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { name, type, wardenUserId, address, phone } = body;

    if (!name?.trim() || !type) {
      return NextResponse.json(
        { success: false, error: "Block name and type are required." },
        { status: 400 }
      );
    }

    if (!["BOYS", "GIRLS", "COED"].includes(type)) {
      return NextResponse.json(
        { success: false, error: "Invalid block type. Must be BOYS, GIRLS, or COED." },
        { status: 400 }
      );
    }

    if (wardenUserId) {
      return NextResponse.json(
        { success: false, error: "Assign Wardens through the Institution Admin Warden Team after creating the block." },
        { status: 400 },
      );
    }

    const block = await createHostelBlock(institutionId, {
      name: name.trim(),
      type: type as "BOYS" | "GIRLS" | "COED",
      address: address?.trim() || undefined,
      phone: phone?.trim() || undefined,
      actorUserId: userId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel block created successfully.",
      data: block,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
