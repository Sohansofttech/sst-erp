import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportVehicle,
  updateTransportVehicle,
  deleteTransportVehicle,
} from "@/lib/services/transport.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { requireInstitutionFeatureAccess } from "@/lib/super-admin/feature-access";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_READ,
    });
    await requireReadReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const vehicle = await getTransportVehicle(institutionId, id);
    if (!vehicle) {
      return NextResponse.json({ success: false, error: "Vehicle not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: vehicle });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const body = await req.json();
    const vehicle = await updateTransportVehicle(institutionId, id, {
      vehicleNumber: body.vehicleNumber,
      routeNumber: body.routeNumber,
      routeName: body.routeName,
      capacity: body.capacity ? Number(body.capacity) : undefined,
      driverId: body.driverId,
      attendantId: body.attendantId,
      status: body.status,
      insuranceExpiry: body.insuranceExpiry !== undefined ? body.insuranceExpiry : undefined,
      fitnessExpiry: body.fitnessExpiry !== undefined ? body.fitnessExpiry : undefined,
      registrationExpiry: body.registrationExpiry !== undefined ? body.registrationExpiry : undefined,
    });
    return NextResponse.json({ success: true, data: vehicle, message: "Vehicle updated." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    await deleteTransportVehicle(institutionId, id);
    return NextResponse.json({ success: true, message: "Vehicle deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
