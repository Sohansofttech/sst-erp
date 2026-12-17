import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportAttendants,
  createTransportAttendant,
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
    const attendants = await getTransportAttendants(institutionId, status);
    return NextResponse.json({ success: true, data: attendants });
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
    const attendant = await createTransportAttendant(institutionId, {
      staffId: body.staffId,
      employeeId: body.employeeId,
      fullName: body.fullName,
      phone: body.phone,
      email: body.email,
      badgeNumber: body.badgeNumber,
      status: body.status,
    });
    return NextResponse.json({ success: true, data: attendant, message: "Attendant registered." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
