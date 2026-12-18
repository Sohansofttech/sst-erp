import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import {
  getApprovalRequests,
  processApprovalRequest,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";


export async function GET(req: NextRequest) {
  try {
    const { institutionId, permissions, userRole, institutionType } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.APPROVALS_MANAGE,
    });
    await requireReadReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (!isSchool && !hasPermission(permissions, PERMISSIONS.ADMIN_ALL, userRole)) {
      throw new ForbiddenError("Forbidden: Approvals require administrator privileges.");
    }
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const requests = await getApprovalRequests(institutionId, status);

    return NextResponse.json({
      success: true,
      data: requests,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId, permissions, userRole, institutionType } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.APPROVALS_MANAGE,
    });
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (!isSchool && !hasPermission(permissions, PERMISSIONS.ADMIN_ALL, userRole)) {
      throw new ForbiddenError("Forbidden: Approvals require administrator privileges.");
    }
    const { id, status, adminRemarks } = await req.json();

    if (!id || !status) {
      return NextResponse.json(
        { success: false, error: "Request ID and decision status are required." },
        { status: 400 }
      );
    }

    const updated = await processApprovalRequest(
      institutionId,
      id,
      status as any,
      adminRemarks,
      userId
    );

    return NextResponse.json({
      success: true,
      message: `Approval request marked as ${status}.`,
      data: updated,
    });
  } catch (error: any) {
    console.error("[PUT /api/admin/approvals] Failed to process approval decision:", {
      name: error?.name,
      code: error?.code,
      statusCode: error?.statusCode || error?.status,
    });
    return handleAdminApiError(error);
  }
}
