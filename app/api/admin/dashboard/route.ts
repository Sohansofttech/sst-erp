import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { isValidUuid, resolveDivisionContext } from "@/lib/security/division-context";
import { getDashboardMetrics } from "@/lib/services/institution-admin.service";
import {
  finishInstitutionAdminDashboardTimer,
  startInstitutionAdminDashboardTimer,
} from "@/lib/services/institution-admin-performance";
import { requireReadReq } from "@/lib/security/support-access";
import { FULL_ADMIN_ROLES } from "@/lib/security/rbac";
import { randomUUID } from "node:crypto";

export async function GET(req: NextRequest) {
  const correlationId = randomUUID();
  const timer = startInstitutionAdminDashboardTimer();
  let responseStatus = 500;

  try {
    const context = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
      allowedRoles: [...FULL_ADMIN_ROLES, "PRINCIPAL", "VICE_PRINCIPAL"],
    });
    const { institutionId } = context;
    await requireReadReq(req, institutionId);
    const requestedDiv = req.nextUrl.searchParams.get("divisionId");
    const targetDivisionId =
      requestedDiv && isValidUuid(requestedDiv)
        ? requestedDiv
        : context.activeDivisionId && !context.isInstitutionWideAdmin
        ? context.activeDivisionId
        : undefined;
    const data = await getDashboardMetrics(institutionId, correlationId, targetDivisionId);
    if (context.institutionType !== "SCHOOL" && data && typeof data === "object") {
      (data as any).executiveAnalytics = null;
    }

    const response = NextResponse.json({
      success: true,
      institutionId,
      divisionId: targetDivisionId || "ALL_DIVISIONS",
      data,
    }, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      },
    });
    responseStatus = response.status;
    return response;
  } catch (error) {
    const response = handleAdminApiError(error);
    responseStatus = response.status;
    return response;
  } finally {
    finishInstitutionAdminDashboardTimer(correlationId, timer, responseStatus);
  }
}
