import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { requireReadReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getFinancialDashboardSummary } from "@/lib/services/financial-dashboard.service";

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.REPORTS_FINANCE,
    });
    await requireReadReq(req, institutionId);

    const summary = await getFinancialDashboardSummary(institutionId);

    return NextResponse.json({
      success: true,
      institutionId,
      data: summary,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
