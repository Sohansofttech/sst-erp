import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportDriver,
  updateTransportDriver,
  deleteTransportDriver,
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
    const driver = await getTransportDriver(institutionId, id);
    if (!driver) {
      return NextResponse.json({ success: false, error: "Driver not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: driver });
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
    const driver = await updateTransportDriver(institutionId, id, {
      staffId: body.staffId,
      employeeId: body.employeeId,
      fullName: body.fullName,
      phone: body.phone,
      email: body.email,
      licenseNumber: body.licenseNumber,
      licenseExpiry: body.licenseExpiry !== undefined ? body.licenseExpiry : null,
      badgeNumber: body.badgeNumber !== undefined ? body.badgeNumber : null,
      status: body.status,
    });
    return NextResponse.json({ success: true, data: driver, message: "Driver updated." });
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
    await deleteTransportDriver(institutionId, id);
    return NextResponse.json({ success: true, message: "Driver deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
