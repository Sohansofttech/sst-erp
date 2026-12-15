import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { getDashboardMetrics } from "@/lib/services/institution-admin.service";
import {
  finishInstitutionAdminDashboardTimer,
  startInstitutionAdminDashboardTimer,
} from "@/lib/services/institution-admin-performance";
import { requireReadReq } from "@/lib/security/support-access";
import { randomUUID } from "node:crypto";

export async function GET(req: NextRequest) {
  const correlationId = randomUUID();
  const timer = startInstitutionAdminDashboardTimer();
  let responseStatus = 500;

  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const data = await getDashboardMetrics(institutionId, correlationId);

    const response = NextResponse.json({
      success: true,
      institutionId,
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
