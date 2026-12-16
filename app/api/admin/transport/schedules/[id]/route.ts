import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportSchedule,
  updateTransportSchedule,
  deleteTransportSchedule,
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
    const schedule = await getTransportSchedule(institutionId, id);
    if (!schedule) {
      return NextResponse.json({ success: false, error: "Schedule not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: schedule });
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
    const schedule = await updateTransportSchedule(institutionId, id, {
      routeId: body.routeId,
      vehicleId: body.vehicleId,
      driverId: body.driverId,
      attendantId: body.attendantId,
      effectiveFrom: body.effectiveFrom,
      effectiveTo: body.effectiveTo,
      status: body.status,
    });
    return NextResponse.json({ success: true, data: schedule, message: "Schedule updated." });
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
    await deleteTransportSchedule(institutionId, id);
    return NextResponse.json({ success: true, message: "Schedule deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
