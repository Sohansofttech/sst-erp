import { NextRequest, NextResponse } from "next/server";
import { requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import { bulkApproveAdmissions } from "@/lib/services/institution-admin.service";

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, permissions, userRole } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);

    if (!hasPermission(permissions, PERMISSIONS.ADMISSIONS_APPROVE, userRole)) {
      throw new ForbiddenError("Forbidden: Bulk admission approval requires admissions:approve permission.");
    }

    const body = await req.json();
    const { ids } = body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json(
        { success: false, error: "A non-empty list of application IDs is required." },
        { status: 400 }
      );
    }

    const report = await bulkApproveAdmissions(institutionId, userId, ids);

    return NextResponse.json({
      success: true,
      message: `${report.approved} of ${report.total} application(s) approved.`,
      ...report,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
