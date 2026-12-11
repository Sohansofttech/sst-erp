import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { deleteHostelBlock, updateHostelBlock } from "@/lib/services/institution-admin.service";
import { requireWriteReq } from "@/lib/security/support-access";

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, context: RouteContext) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const { id } = await context.params;
    const body = await req.json();

    if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim())) {
      return NextResponse.json({ success: false, error: "Block name cannot be empty." }, { status: 400 });
    }
    if (body.type !== undefined && !["BOYS", "GIRLS", "COED"].includes(body.type)) {
      return NextResponse.json({ success: false, error: "Invalid hostel block type." }, { status: 400 });
    }
    if (body.wardenUserId !== undefined && body.wardenUserId !== null && typeof body.wardenUserId !== "string") {
      return NextResponse.json({ success: false, error: "Invalid Warden assignment." }, { status: 400 });
    }
    for (const field of ["address", "phone"] as const) {
      if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string") {
        return NextResponse.json({ success: false, error: `Invalid block ${field}.` }, { status: 400 });
      }
    }

    const block = await updateHostelBlock(institutionId, id, {
      name: body.name,
      type: body.type,
      ...(Object.prototype.hasOwnProperty.call(body, "wardenUserId")
        ? { wardenUserId: body.wardenUserId || null }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(body, "address") ? { address: body.address } : {}),
      ...(Object.prototype.hasOwnProperty.call(body, "phone") ? { phone: body.phone } : {}),
      actorUserId: userId,
    });
    return NextResponse.json({ success: true, message: "Hostel block updated.", block, data: block });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const { id } = await context.params;
    const result = await deleteHostelBlock(institutionId, id, userId);
    return NextResponse.json(result);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
