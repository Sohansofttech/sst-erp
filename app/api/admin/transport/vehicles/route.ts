import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportVehicles,
  createTransportVehicle,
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
    const vehicles = await getTransportVehicles(institutionId, status);
    return NextResponse.json({ success: true, data: vehicles });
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
    const vehicle = await createTransportVehicle(institutionId, {
      vehicleNumber: body.vehicleNumber,
      routeNumber: body.routeNumber,
      routeName: body.routeName,
      capacity: body.capacity ? Number(body.capacity) : undefined,
      driverId: body.driverId,
      attendantId: body.attendantId,
      status: body.status,
      insuranceExpiry: body.insuranceExpiry,
      fitnessExpiry: body.fitnessExpiry,
      registrationExpiry: body.registrationExpiry,
    });
    return NextResponse.json({ success: true, data: vehicle, message: "Vehicle registered." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
