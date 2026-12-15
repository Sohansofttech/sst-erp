import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { requireReadReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getStudentFeeDirectory } from "@/lib/services/financial-dashboard.service";

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.REPORTS_FINANCE,
    });
    await requireReadReq(req, institutionId);

    const { searchParams } = new URL(req.url);
    const puc = searchParams.get("puc") as "1st PUC" | "2nd PUC" | null;

    const directory = await getStudentFeeDirectory(institutionId, puc || undefined);

    return NextResponse.json({
      success: true,
      institutionId,
      data: directory,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
