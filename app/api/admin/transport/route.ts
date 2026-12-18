import { NextRequest, NextResponse } from "next/server";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { ForbiddenError } from "@/lib/auth/session";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import {
  getTransportAllocations,
  createTransportAllocation,
  deleteTransportAllocation,
  getTransportCatalog,
  saveTransportCatalogItem,
  getTransportMaintenance,
  createTransportMaintenanceRecord,
} from "@/lib/services/institution-admin.service";
import {
  getTransportVehicles,
  saveTransportVehicle,
  getTransportRoutes,
  computeVehicleExpiryAlerts,
  updateTransportMaintenanceStatus,
  getRouteStudentRosters,
} from "@/lib/services/transport.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { requireInstitutionFeatureAccess } from "@/lib/super-admin/feature-access";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionType } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_READ,
    });
    await requireReadReq(req, institutionId);
    // SAF-007: billable module entitlement (institution derived from server context).
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");

    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);

    if (!isSchool) {
      const [allocations, catalog, maintenance] = await Promise.all([
        getTransportAllocations(institutionId),
        getTransportCatalog(institutionId),
        getTransportMaintenance(institutionId),
      ]);
      return NextResponse.json({
        success: true,
        data: allocations,
        catalog,
        maintenance,
      });
    }

    const withinDays = Number(req.nextUrl.searchParams.get("expiryDays") || 30);
    const [allocations, catalog, maintenance, vehicles, routes, rosters] = await Promise.all([
      getTransportAllocations(institutionId),
      getTransportCatalog(institutionId),
      getTransportMaintenance(institutionId),
      getTransportVehicles(institutionId),
      getTransportRoutes(institutionId),
      getRouteStudentRosters(institutionId),
    ]);

    const expiryAlerts = computeVehicleExpiryAlerts(vehicles, Number.isFinite(withinDays) ? withinDays : 30);

    return NextResponse.json({
      success: true,
      data: allocations,
      catalog,
      maintenance,
      vehicles,
      routes,
      expiryAlerts,
      rosters,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, institutionType } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    // SAF-007: billable module entitlement (institution derived from server context).
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    const body = await req.json();

    if (!isSchool && (body.type === "SAVE_VEHICLE" || body.type === "UPDATE_MAINTENANCE")) {
      throw new ForbiddenError(`Transport action '${body.type}' is only available for School institutions.`);
    }

    if (body.type === "SAVE_VEHICLE") {
      const vehicle = await saveTransportVehicle(institutionId, {
        ...body,
        actorUserId: userId,
      });
      return NextResponse.json({
        success: true,
        message: `Vehicle ${vehicle.vehicleNumber} saved.`,
        data: vehicle,
      });
    }

    if (body.type === "SAVE_ROUTE") {
      const saved = await saveTransportCatalogItem(institutionId, {
        id: body.id,
        routeNumber: body.routeNumber,
        routeName: body.routeName,
        vehicleNumber: body.vehicleNumber,
        capacity: Number(body.capacity || 40),
        driverName: body.driverName,
        driverContact: body.driverContact,
        ...(isSchool
          ? {
              attendantName: body.attendantName,
              attendantContact: body.attendantContact,
            }
          : {}),
        stops: body.stops,
        status: body.status,
        actorUserId: userId,
      });
      return NextResponse.json({
        success: true,
        message: `Route ${saved.routeNumber} saved.`,
        data: saved,
      });
    }

    if (body.type === "MAINTENANCE") {
      const record = await createTransportMaintenanceRecord(institutionId, {
        vehicleNumber: body.vehicleNumber,
        summary: body.summary,
        cost: body.cost,
        status: body.status,
        actorUserId: userId,
        ...(isSchool
          ? {
              vehicleId: body.vehicleId,
              maintenanceType: body.maintenanceType,
              serviceDate: body.serviceDate,
              nextServiceDate: body.nextServiceDate,
              vendorName: body.vendorName,
            }
          : {}),
      });
      return NextResponse.json({
        success: true,
        message: "Transport maintenance record saved.",
        data: record,
      });
    }

    if (body.type === "UPDATE_MAINTENANCE") {
      if (!body.id || !["SCHEDULED", "IN_PROGRESS", "COMPLETED"].includes(String(body.status || "").toUpperCase())) {
        return NextResponse.json(
          { success: false, error: "Maintenance ID and valid status required." },
          { status: 400 }
        );
      }
      const updated = await updateTransportMaintenanceStatus(
        institutionId,
        body.id,
        String(body.status).toUpperCase() as "SCHEDULED" | "IN_PROGRESS" | "COMPLETED",
        userId
      );
      return NextResponse.json({
        success: true,
        message: `Maintenance status updated to ${updated.status}.`,
        data: updated,
      });
    }

    if (!body.studentId || !body.routeName || !body.routeNumber || !body.vehicleNumber) {
      return NextResponse.json(
        {
          success: false,
          error: "Student ID, route name, route number, and vehicle number are required.",
        },
        { status: 400 }
      );
    }

    const allocation = await createTransportAllocation(institutionId, {
      studentId: body.studentId,
      routeName: body.routeName,
      routeNumber: body.routeNumber,
      vehicleNumber: body.vehicleNumber,
      driverName: body.driverName || "Fleet Driver",
      driverContact: body.driverContact || "+91 98450 22000",
      pickupPoint: body.pickupPoint || "Campus Gate",
      pickupTime: body.pickupTime || "07:30 AM",
      dropTime: body.dropTime || "05:00 PM",
      vehicleCapacity: body.vehicleCapacity ? Number(body.vehicleCapacity) : undefined,
    });

    return NextResponse.json({
      success: true,
      message: "Transport route allocated successfully.",
      data: allocation,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    // SAF-007: billable module entitlement (institution derived from server context).
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const id = req.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "Allocation ID required." }, { status: 400 });
    }

    await deleteTransportAllocation(institutionId, id);
    return NextResponse.json({ success: true, message: "Transport allocation revoked." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
