import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  updateTransportStop,
  deleteTransportStop,
} from "@/lib/services/transport.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { requireInstitutionFeatureAccess } from "@/lib/super-admin/feature-access";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; stopId: string }> }
) {
  try {
    const { stopId } = await params;
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_READ,
    });
    await requireReadReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const stop = await dbTransportStop(stopId);
    if (!stop) {
      return NextResponse.json({ success: false, error: "Stop not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: stop });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; stopId: string }> }
) {
  try {
    const { stopId } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const body = await req.json();
    const stop = await updateTransportStop(stopId, {
      stopNumber: body.stopNumber,
      stopName: body.stopName,
      pickupTime: body.pickupTime,
      dropTime: body.dropTime,
    });
    return NextResponse.json({ success: true, data: stop, message: "Stop updated." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; stopId: string }> }
) {
  try {
    const { stopId } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    await deleteTransportStop(stopId);
    return NextResponse.json({ success: true, message: "Stop deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

async function dbTransportStop(stopId: string) {
  const { db } = await import("@/lib/db");
  return db.transportStop.findUnique({ where: { id: stopId } });
}
