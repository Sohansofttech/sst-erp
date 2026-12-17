import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportAllocationsWithLifecycle,
  updateTransportAllocationLifecycle,
  withdrawTransportAllocation,
  requestTransportAllocationChange,
  approveTransportAllocationChange,
  validateVehicleCapacity,
  getTransportUtilization,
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
    const studentId = req.nextUrl.searchParams.get("studentId") || undefined;
    const allocations = await getTransportAllocationsWithLifecycle(institutionId, status, studentId);
    return NextResponse.json({ success: true, data: allocations });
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

    if (body.action === "validate_capacity") {
      const result = await validateVehicleCapacity(
        institutionId,
        body.routeNumber,
        body.vehicleNumber,
        body.excludeAllocationId
      );
      return NextResponse.json({ success: true, data: result });
    }

    if (body.action === "utilization") {
      const result = await getTransportUtilization(institutionId);
      return NextResponse.json({ success: true, data: result });
    }

    if (body.action === "update_lifecycle") {
      const allocation = await updateTransportAllocationLifecycle(institutionId, body.id, {
        startDate: body.startDate,
        endDate: body.endDate,
        status: body.status,
        changeRequestReason: body.changeRequestReason,
      });
      return NextResponse.json({ success: true, data: allocation, message: "Allocation updated." });
    }

    if (body.action === "withdraw") {
      const allocation = await withdrawTransportAllocation(institutionId, body.id);
      return NextResponse.json({ success: true, data: allocation, message: "Allocation withdrawn." });
    }

    if (body.action === "request_change") {
      const allocation = await requestTransportAllocationChange(institutionId, body.id, {
        newRouteNumber: body.newRouteNumber,
        newVehicleNumber: body.newVehicleNumber,
        newDriverName: body.newDriverName,
        reason: body.reason,
      });
      return NextResponse.json({ success: true, data: allocation, message: "Change requested." });
    }

    if (body.action === "approve_change") {
      const allocation = await approveTransportAllocationChange(institutionId, body.id, body.approvedBy);
      return NextResponse.json({ success: true, data: allocation, message: "Change approved." });
    }

    return NextResponse.json(
      { success: false, error: "Unknown action." },
      { status: 400 }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}
