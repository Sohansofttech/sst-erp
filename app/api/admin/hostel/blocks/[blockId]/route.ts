import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getHostelBlocks,
  updateHostelBlock,
  deleteHostelBlock,
} from "@/lib/services/institution-admin.service";
import { requireWriteReq } from "@/lib/security/support-access";
import { createWardenScopeForbiddenError, getScopedWardenUserId } from "@/lib/hostel/warden-scope";

async function ensureBlockInScope(institutionId: string, blockId: string, wardenUserId: string | undefined) {
  if (!wardenUserId) return;
  const blocks = await getHostelBlocks(institutionId, wardenUserId);
  if (!blocks.some((block: any) => block.id === blockId)) {
    throw createWardenScopeForbiddenError("Forbidden: You can only manage blocks assigned to you.");
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ blockId: string }> }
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
    const { blockId } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ success: false, error: "A valid block update payload is required." }, { status: 400 });
    }
    if (body.wardenUserId !== undefined) {
      return NextResponse.json(
        { success: false, error: "Block warden assignment must be managed from the Department warden assignment." },
        { status: 400 }
      );
    }

    const name = typeof body.name === "string" ? body.name.trim() : undefined;
    if (name !== undefined && !name) {
      return NextResponse.json({ success: false, error: "Block name cannot be empty." }, { status: 400 });
    }
    const type = typeof body.type === "string" ? body.type : undefined;
    if (type !== undefined && !["BOYS", "GIRLS", "COED"].includes(type)) {
      return NextResponse.json({ success: false, error: "Invalid block type. Must be BOYS, GIRLS, or COED." }, { status: 400 });
    }
    const address = typeof body.address === "string" && body.address.trim() ? body.address.trim() : undefined;
    const phone = typeof body.phone === "string" && body.phone.trim() ? body.phone.trim() : undefined;

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    await ensureBlockInScope(institutionId, blockId, wardenUserId);

    const updated = await updateHostelBlock(institutionId, blockId, {
      name,
      type: type as "BOYS" | "GIRLS" | "COED" | undefined,
      address,
      phone,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel block updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ blockId: string }> }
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
    const { blockId } = await params;

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    await ensureBlockInScope(institutionId, blockId, wardenUserId);

    await deleteHostelBlock(institutionId, blockId, userId);

    return NextResponse.json({
      success: true,
      message: "Hostel block deleted successfully.",
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
