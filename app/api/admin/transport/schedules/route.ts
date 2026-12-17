import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportSchedules,
  createTransportSchedule,
} from "@/lib/services/transport.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { requireInstitutionFeatureAccess } from "@/lib/super-admin/feature-access";

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_READ,
    });
    await requireReadReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const schedules = await getTransportSchedules(institutionId, status);
    return NextResponse.json({ success: true, data: schedules });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const body = await req.json();
    const schedule = await createTransportSchedule(institutionId, {
      routeId: body.routeId,
      vehicleId: body.vehicleId,
      driverId: body.driverId,
      attendantId: body.attendantId,
      effectiveFrom: body.effectiveFrom,
      effectiveTo: body.effectiveTo,
      status: body.status,
    });
    return NextResponse.json({ success: true, data: schedule, message: "Schedule created." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
