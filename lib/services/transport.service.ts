import db from "@/lib/db";
import { notifyTransportAssignment } from "./notification.service";
import { recordAuditLog } from "./institution-admin.service";

// ============================================================================
// TRANSPORT SERVICE (Phase 1)
// Dedicated service layer for Transport Manager Portal enhancements.
// All operations are institution-scoped. Existing platformSetting-based
// catalog/maintenance/allocations are NOT modified by this service.
// ============================================================================

// ----------------------------------------------------------------------------
// VEHICLES
// ----------------------------------------------------------------------------

export async function getTransportVehicles(institutionId: string, status?: string) {
  return db.transportVehicle.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
    },
    include: {
      driver: true,
      attendant: true,
    },
    orderBy: { vehicleNumber: "asc" },
  });
}

export async function getTransportVehicle(institutionId: string, id: string) {
  return db.transportVehicle.findFirst({
    where: { id, institutionId },
    include: {
      driver: true,
      attendant: true,
      documents: true,
      schedules: true,
    },
  });
}

export async function createTransportVehicle(
  institutionId: string,
  data: {
    vehicleNumber: string;
    routeNumber?: string;
    routeName?: string;
    capacity?: number;
    driverId?: string;
    attendantId?: string;
    status?: string;
    insuranceExpiry?: Date | string;
    fitnessExpiry?: Date | string;
    registrationExpiry?: Date | string;
  }
) {
  if (!data.vehicleNumber?.trim()) {
    throw new Error("Vehicle number is required.");
  }

  const existing = await db.transportVehicle.findFirst({
    where: { institutionId, vehicleNumber: data.vehicleNumber.trim() },
  });
  if (existing) {
    throw new Error(`Vehicle '${data.vehicleNumber}' already exists for this institution.`);
  }

  return db.transportVehicle.create({
    data: {
      institutionId,
      vehicleNumber: data.vehicleNumber.trim(),
      routeNumber: data.routeNumber?.trim() || null,
      routeName: data.routeName?.trim() || null,
      capacity: data.capacity ?? 40,
      driverId: data.driverId || null,
      attendantId: data.attendantId || null,
      status: data.status || "ACTIVE",
      insuranceExpiry: data.insuranceExpiry ? new Date(data.insuranceExpiry) : null,
      fitnessExpiry: data.fitnessExpiry ? new Date(data.fitnessExpiry) : null,
      registrationExpiry: data.registrationExpiry ? new Date(data.registrationExpiry) : null,
    },
  });
}

export async function updateTransportVehicle(
  institutionId: string,
  id: string,
  data: {
    vehicleNumber?: string;
    routeNumber?: string;
    routeName?: string;
    capacity?: number;
    driverId?: string;
    attendantId?: string;
    status?: string;
    insuranceExpiry?: Date | string | null;
    fitnessExpiry?: Date | string | null;
    registrationExpiry?: Date | string | null;
  }
) {
  const vehicle = await db.transportVehicle.findFirst({
    where: { id, institutionId },
  });
  if (!vehicle) {
    throw new Error("Vehicle not found.");
  }

  if (data.vehicleNumber && data.vehicleNumber !== vehicle.vehicleNumber) {
    const duplicate = await db.transportVehicle.findFirst({
      where: { institutionId, vehicleNumber: data.vehicleNumber.trim() },
    });
    if (duplicate) {
      throw new Error(`Vehicle number '${data.vehicleNumber}' is already in use.`);
    }
  }

  return db.transportVehicle.update({
    where: { id },
    data: {
      vehicleNumber: data.vehicleNumber?.trim() ?? undefined,
      routeNumber: data.routeNumber !== undefined ? data.routeNumber.trim() || null : undefined,
      routeName: data.routeName !== undefined ? data.routeName.trim() || null : undefined,
      capacity: data.capacity !== undefined ? data.capacity : undefined,
      driverId: data.driverId !== undefined ? data.driverId || null : undefined,
      attendantId: data.attendantId !== undefined ? data.attendantId || null : undefined,
      status: data.status ?? undefined,
      insuranceExpiry:
        data.insuranceExpiry !== undefined
          ? data.insuranceExpiry === null
            ? null
            : new Date(data.insuranceExpiry)
          : undefined,
      fitnessExpiry:
        data.fitnessExpiry !== undefined
          ? data.fitnessExpiry === null
            ? null
            : new Date(data.fitnessExpiry)
          : undefined,
      registrationExpiry:
        data.registrationExpiry !== undefined
          ? data.registrationExpiry === null
            ? null
            : new Date(data.registrationExpiry)
          : undefined,
    },
  });
}

export async function deleteTransportVehicle(institutionId: string, id: string) {
  const vehicle = await db.transportVehicle.findFirst({
    where: { id, institutionId },
    include: { schedules: true },
  });
  if (!vehicle) {
    throw new Error("Vehicle not found.");
  }
  if (vehicle.schedules.length > 0) {
    throw new Error("Cannot delete vehicle with active schedules. Remove schedules first.");
  }

  return db.transportVehicle.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// VEHICLE DOCUMENTS
// ----------------------------------------------------------------------------

export async function getTransportVehicleDocuments(institutionId: string, vehicleId: string) {
  const vehicle = await db.transportVehicle.findFirst({
    where: { id: vehicleId, institutionId },
  });
  if (!vehicle) {
    throw new Error("Vehicle not found.");
  }

  return db.transportVehicleDocument.findMany({
    where: { vehicleId },
    orderBy: { uploadedAt: "desc" },
  });
}

export async function createTransportVehicleDocument(
  institutionId: string,
  vehicleId: string,
  data: {
    documentType: string;
    title?: string;
    fileName?: string;
    fileUrl?: string;
    fileSize?: number;
    expiryDate?: Date | string;
  },
  actorUserId?: string
) {
  const vehicle = await db.transportVehicle.findFirst({
    where: { id: vehicleId, institutionId },
  });
  if (!vehicle) {
    throw new Error("Vehicle not found.");
  }

  const document = await db.transportVehicleDocument.create({
    data: {
      vehicleId,
      documentType: data.documentType,
      title: data.title || null,
      fileName: data.fileName || null,
      fileUrl: data.fileUrl || null,
      fileSize: data.fileSize || null,
      expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
    },
  });

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "TRANSPORT_VEHICLE_DOCUMENT_ADDED",
    entityType: "TRANSPORT_VEHICLE_DOCUMENT",
    entityId: document.id,
    newValuesJson: JSON.stringify({ documentType: data.documentType, title: data.title }),
  });

  return document;
}

export async function updateTransportVehicleDocument(
  institutionId: string,
  documentId: string,
  data: {
    title?: string;
    fileUrl?: string;
    expiryDate?: Date | string | null;
  }
) {
  const document = await db.transportVehicleDocument.findFirst({
    where: { id: documentId },
    include: { vehicle: true },
  });
  if (!document || document.vehicle.institutionId !== institutionId) {
    throw new Error("Document not found.");
  }

  return db.transportVehicleDocument.update({
    where: { id: documentId },
    data: {
      title: data.title !== undefined ? data.title : undefined,
      fileUrl: data.fileUrl !== undefined ? data.fileUrl : undefined,
      expiryDate:
        data.expiryDate !== undefined
          ? data.expiryDate === null
            ? null
            : new Date(data.expiryDate)
          : undefined,
    },
  });
}

export async function deleteTransportVehicleDocument(institutionId: string, documentId: string) {
  const document = await db.transportVehicleDocument.findFirst({
    where: { id: documentId },
    include: { vehicle: true },
  });
  if (!document || document.vehicle.institutionId !== institutionId) {
    throw new Error("Document not found.");
  }

  return db.transportVehicleDocument.delete({ where: { id: documentId } });
}

// ----------------------------------------------------------------------------
// DRIVERS
// ----------------------------------------------------------------------------

export async function getTransportDrivers(institutionId: string, status?: string) {
  return db.transportDriver.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
    },
    orderBy: { fullName: "asc" },
  });
}

export async function getTransportDriver(institutionId: string, id: string) {
  return db.transportDriver.findFirst({
    where: { id, institutionId },
    include: { schedules: true },
  });
}

export async function createTransportDriver(
  institutionId: string,
  data: {
    staffId?: string;
    employeeId: string;
    fullName: string;
    phone: string;
    email?: string;
    licenseNumber: string;
    licenseExpiry?: Date | string;
    badgeNumber?: string;
    status?: string;
  },
  actorUserId?: string
) {
  if (!data.employeeId?.trim()) {
    throw new Error("Employee ID is required.");
  }
  if (!data.licenseNumber?.trim()) {
    throw new Error("License number is required.");
  }

  const existing = await db.transportDriver.findFirst({
    where: {
      institutionId,
      OR: [{ employeeId: data.employeeId.trim() }, { licenseNumber: data.licenseNumber.trim() }],
    },
  });
  if (existing) {
    throw new Error("Driver with this employee ID or license number already exists.");
  }

  const driver = await db.transportDriver.create({
    data: {
      institutionId,
      staffId: data.staffId || null,
      employeeId: data.employeeId.trim(),
      fullName: data.fullName.trim(),
      phone: data.phone.trim(),
      email: data.email?.trim() || null,
      licenseNumber: data.licenseNumber.trim(),
      licenseExpiry: data.licenseExpiry ? new Date(data.licenseExpiry) : null,
      badgeNumber: data.badgeNumber?.trim() || null,
      status: data.status || "ACTIVE",
    },
  });

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "TRANSPORT_DRIVER_CREATED",
    entityType: "TRANSPORT_DRIVER",
    entityId: driver.id,
    newValuesJson: JSON.stringify({ employeeId: data.employeeId, fullName: data.fullName }),
  });

  return driver;
}

export async function updateTransportDriver(
  institutionId: string,
  id: string,
  data: {
    staffId?: string;
    employeeId?: string;
    fullName?: string;
    phone?: string;
    email?: string | null;
    licenseNumber?: string;
    licenseExpiry?: Date | string | null;
    badgeNumber?: string | null;
    status?: string;
  }
) {
  const driver = await db.transportDriver.findFirst({
    where: { id, institutionId },
  });
  if (!driver) {
    throw new Error("Driver not found.");
  }

  return db.transportDriver.update({
    where: { id },
    data: {
      staffId: data.staffId !== undefined ? data.staffId || null : undefined,
      employeeId: data.employeeId?.trim() ?? undefined,
      fullName: data.fullName?.trim() ?? undefined,
      phone: data.phone?.trim() ?? undefined,
      email: data.email !== undefined ? data.email : undefined,
      licenseNumber: data.licenseNumber?.trim() ?? undefined,
      licenseExpiry:
        data.licenseExpiry !== undefined
          ? data.licenseExpiry === null
            ? null
            : new Date(data.licenseExpiry)
          : undefined,
      badgeNumber: data.badgeNumber !== undefined ? data.badgeNumber : undefined,
      status: data.status ?? undefined,
    },
  });
}

export async function deleteTransportDriver(institutionId: string, id: string) {
  const driver = await db.transportDriver.findFirst({
    where: { id, institutionId },
    include: { schedules: true },
  });
  if (!driver) {
    throw new Error("Driver not found.");
  }
  if (driver.schedules.length > 0) {
    throw new Error("Cannot delete driver with active schedules. Remove schedules first.");
  }

  return db.transportDriver.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// ATTENDANTS
// ----------------------------------------------------------------------------

export async function getTransportAttendants(institutionId: string, status?: string) {
  return db.transportAttendant.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
    },
    orderBy: { fullName: "asc" },
  });
}

export async function getTransportAttendant(institutionId: string, id: string) {
  return db.transportAttendant.findFirst({
    where: { id, institutionId },
    include: { schedules: true },
  });
}

export async function createTransportAttendant(
  institutionId: string,
  data: {
    staffId?: string;
    employeeId: string;
    fullName: string;
    phone: string;
    email?: string;
    badgeNumber?: string;
    status?: string;
  },
  actorUserId?: string
) {
  if (!data.employeeId?.trim()) {
    throw new Error("Employee ID is required.");
  }

  const existing = await db.transportAttendant.findFirst({
    where: { institutionId, employeeId: data.employeeId.trim() },
  });
  if (existing) {
    throw new Error("Attendant with this employee ID already exists.");
  }

  const attendant = await db.transportAttendant.create({
    data: {
      institutionId,
      staffId: data.staffId || null,
      employeeId: data.employeeId.trim(),
      fullName: data.fullName.trim(),
      phone: data.phone.trim(),
      email: data.email?.trim() || null,
      badgeNumber: data.badgeNumber?.trim() || null,
      status: data.status || "ACTIVE",
    },
  });

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "TRANSPORT_ATTENDANT_CREATED",
    entityType: "TRANSPORT_ATTENDANT",
    entityId: attendant.id,
    newValuesJson: JSON.stringify({ employeeId: data.employeeId, fullName: data.fullName }),
  });

  return attendant;
}

export async function updateTransportAttendant(
  institutionId: string,
  id: string,
  data: {
    staffId?: string;
    employeeId?: string;
    fullName?: string;
    phone?: string;
    email?: string | null;
    badgeNumber?: string | null;
    status?: string;
  }
) {
  const attendant = await db.transportAttendant.findFirst({
    where: { id, institutionId },
  });
  if (!attendant) {
    throw new Error("Attendant not found.");
  }

  return db.transportAttendant.update({
    where: { id },
    data: {
      staffId: data.staffId !== undefined ? data.staffId || null : undefined,
      employeeId: data.employeeId?.trim() ?? undefined,
      fullName: data.fullName?.trim() ?? undefined,
      phone: data.phone?.trim() ?? undefined,
      email: data.email !== undefined ? data.email : undefined,
      badgeNumber: data.badgeNumber !== undefined ? data.badgeNumber : undefined,
      status: data.status ?? undefined,
    },
  });
}

export async function deleteTransportAttendant(institutionId: string, id: string) {
  const attendant = await db.transportAttendant.findFirst({
    where: { id, institutionId },
    include: { schedules: true },
  });
  if (!attendant) {
    throw new Error("Attendant not found.");
  }
  if (attendant.schedules.length > 0) {
    throw new Error("Cannot delete attendant with active schedules. Remove schedules first.");
  }

  return db.transportAttendant.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// ROUTES
// ----------------------------------------------------------------------------

export async function getTransportRoutes(institutionId: string, status?: string) {
  return db.transportRoute.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
    },
    include: { stops: { orderBy: { stopNumber: "asc" } } },
    orderBy: { routeNumber: "asc" },
  });
}

export async function getTransportRoute(institutionId: string, id: string) {
  return db.transportRoute.findFirst({
    where: { id, institutionId },
    include: {
      stops: { orderBy: { stopNumber: "asc" } },
      schedules: true,
    },
  });
}

export async function createTransportRoute(
  institutionId: string,
  data: {
    routeNumber: string;
    routeName: string;
    status?: string;
    stops?: Array<{
      stopNumber: number;
      stopName: string;
      pickupTime?: string;
      dropTime?: string;
    }>;
  }
) {
  if (!data.routeNumber?.trim()) {
    throw new Error("Route number is required.");
  }
  if (!data.routeName?.trim()) {
    throw new Error("Route name is required.");
  }

  const existing = await db.transportRoute.findFirst({
    where: { institutionId, routeNumber: data.routeNumber.trim() },
  });
  if (existing) {
    throw new Error(`Route '${data.routeNumber}' already exists for this institution.`);
  }

  return db.transportRoute.create({
    data: {
      institutionId,
      routeNumber: data.routeNumber.trim(),
      routeName: data.routeName.trim(),
      status: data.status || "ACTIVE",
      stops:
        data.stops && data.stops.length > 0
          ? {
              create: data.stops.map((s) => ({
                stopNumber: s.stopNumber,
                stopName: s.stopName.trim(),
                pickupTime: s.pickupTime || null,
                dropTime: s.dropTime || null,
              })),
            }
          : undefined,
    },
    include: { stops: { orderBy: { stopNumber: "asc" } } },
  });
}

export async function updateTransportRoute(
  institutionId: string,
  id: string,
  data: {
    routeNumber?: string;
    routeName?: string;
    status?: string;
  }
) {
  const route = await db.transportRoute.findFirst({
    where: { id, institutionId },
  });
  if (!route) {
    throw new Error("Route not found.");
  }

  if (data.routeNumber && data.routeNumber !== route.routeNumber) {
    const duplicate = await db.transportRoute.findFirst({
      where: { institutionId, routeNumber: data.routeNumber.trim() },
    });
    if (duplicate) {
      throw new Error(`Route number '${data.routeNumber}' is already in use.`);
    }
  }

  return db.transportRoute.update({
    where: { id },
    data: {
      routeNumber: data.routeNumber?.trim() ?? undefined,
      routeName: data.routeName?.trim() ?? undefined,
      status: data.status ?? undefined,
    },
  });
}

export async function deleteTransportRoute(institutionId: string, id: string) {
  const route = await db.transportRoute.findFirst({
    where: { id, institutionId },
    include: { stops: true, schedules: true },
  });
  if (!route) {
    throw new Error("Route not found.");
  }
  if (route.stops.length > 0 || route.schedules.length > 0) {
    throw new Error("Cannot delete route with stops or schedules. Remove them first.");
  }

  return db.transportRoute.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// STOPS
// ----------------------------------------------------------------------------

export async function getTransportStops(routeId: string) {
  return db.transportStop.findMany({
    where: { routeId },
    orderBy: { stopNumber: "asc" },
  });
}

export async function createTransportStop(
  routeId: string,
  data: {
    stopNumber: number;
    stopName: string;
    pickupTime?: string;
    dropTime?: string;
  }
) {
  const route = await db.transportRoute.findUnique({ where: { id: routeId } });
  if (!route) {
    throw new Error("Route not found.");
  }

  return db.transportStop.create({
    data: {
      routeId,
      stopNumber: data.stopNumber,
      stopName: data.stopName.trim(),
      pickupTime: data.pickupTime || null,
      dropTime: data.dropTime || null,
    },
  });
}

export async function updateTransportStop(
  stopId: string,
  data: {
    stopNumber?: number;
    stopName?: string;
    pickupTime?: string | null;
    dropTime?: string | null;
  }
) {
  const stop = await db.transportStop.findUnique({ where: { id: stopId } });
  if (!stop) {
    throw new Error("Stop not found.");
  }

  return db.transportStop.update({
    where: { id: stopId },
    data: {
      stopNumber: data.stopNumber ?? undefined,
      stopName: data.stopName?.trim() ?? undefined,
      pickupTime: data.pickupTime ?? undefined,
      dropTime: data.dropTime ?? undefined,
    },
  });
}

export async function deleteTransportStop(stopId: string) {
  const stop = await db.transportStop.findUnique({ where: { id: stopId } });
  if (!stop) {
    throw new Error("Stop not found.");
  }

  return db.transportStop.delete({ where: { id: stopId } });
}

// ----------------------------------------------------------------------------
// SCHEDULES
// ----------------------------------------------------------------------------

export async function getTransportSchedules(institutionId: string, status?: string) {
  return db.transportSchedule.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
    },
    include: {
      route: true,
      vehicle: true,
      driver: true,
      attendant: true,
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function getTransportSchedule(institutionId: string, id: string) {
  return db.transportSchedule.findFirst({
    where: { id, institutionId },
    include: {
      route: true,
      vehicle: true,
      driver: true,
      attendant: true,
    },
  });
}

export async function createTransportSchedule(
  institutionId: string,
  data: {
    routeId: string;
    vehicleId: string;
    driverId: string;
    attendantId?: string;
    effectiveFrom: Date | string;
    effectiveTo?: Date | string;
    status?: string;
  }
) {
  // Verify all entities belong to the same institution
  const [route, vehicle, driver] = await Promise.all([
    db.transportRoute.findFirst({ where: { id: data.routeId, institutionId } }),
    db.transportVehicle.findFirst({ where: { id: data.vehicleId, institutionId } }),
    db.transportDriver.findFirst({ where: { id: data.driverId, institutionId } }),
  ]);
  if (!route || !vehicle || !driver) {
    throw new Error("Route, vehicle, or driver not found for this institution.");
  }

  if (data.attendantId) {
    const attendant = await db.transportAttendant.findFirst({
      where: { id: data.attendantId, institutionId },
    });
    if (!attendant) {
      throw new Error("Attendant not found for this institution.");
    }
  }

  // Prevent conflicting schedule: same vehicle/driver already scheduled at overlapping time
  const existing = await db.transportSchedule.findFirst({
    where: {
      institutionId,
      status: "ACTIVE",
      OR: [
        {
          vehicleId: data.vehicleId,
          effectiveTo: null,
          effectiveFrom: { lte: new Date(data.effectiveFrom) },
        },
        {
          vehicleId: data.vehicleId,
          effectiveFrom: { lte: new Date(data.effectiveFrom) },
          effectiveTo: { gte: new Date(data.effectiveFrom) },
        },
      ],
    },
  });
  if (existing) {
    throw new Error(`Vehicle '${vehicle.vehicleNumber}' already has an active schedule during this period.`);
  }

  const driverConflict = await db.transportSchedule.findFirst({
    where: {
      institutionId,
      status: "ACTIVE",
      driverId: data.driverId,
      OR: [
        {
          effectiveTo: null,
          effectiveFrom: { lte: new Date(data.effectiveFrom) },
        },
        {
          effectiveFrom: { lte: new Date(data.effectiveFrom) },
          effectiveTo: { gte: new Date(data.effectiveFrom) },
        },
      ],
    },
  });
  if (driverConflict) {
    throw new Error(`Driver '${driver.fullName}' already has an active schedule during this period.`);
  }

  return db.transportSchedule.create({
    data: {
      institutionId,
      routeId: data.routeId,
      vehicleId: data.vehicleId,
      driverId: data.driverId,
      attendantId: data.attendantId || null,
      effectiveFrom: new Date(data.effectiveFrom),
      effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null,
      status: data.status || "ACTIVE",
    },
    include: {
      route: true,
      vehicle: true,
      driver: true,
      attendant: true,
    },
  });
}

export async function updateTransportSchedule(
  institutionId: string,
  id: string,
  data: {
    routeId?: string;
    vehicleId?: string;
    driverId?: string;
    attendantId?: string | null;
    effectiveFrom?: Date | string;
    effectiveTo?: Date | string | null;
    status?: string;
  }
) {
  const schedule = await db.transportSchedule.findFirst({
    where: { id, institutionId },
  });
  if (!schedule) {
    throw new Error("Schedule not found.");
  }

  return db.transportSchedule.update({
    where: { id },
    data: {
      routeId: data.routeId ?? undefined,
      vehicleId: data.vehicleId ?? undefined,
      driverId: data.driverId ?? undefined,
      attendantId: data.attendantId ?? undefined,
      effectiveFrom: data.effectiveFrom ? new Date(data.effectiveFrom) : undefined,
      effectiveTo:
        data.effectiveTo !== undefined
          ? data.effectiveTo === null
            ? null
            : new Date(data.effectiveTo)
          : undefined,
      status: data.status ?? undefined,
    },
    include: {
      route: true,
      vehicle: true,
      driver: true,
      attendant: true,
    },
  });
}

export async function deleteTransportSchedule(institutionId: string, id: string) {
  const schedule = await db.transportSchedule.findFirst({
    where: { id, institutionId },
  });
  if (!schedule) {
    throw new Error("Schedule not found.");
  }

  return db.transportSchedule.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// ALLOCATION LIFECYCLE
// ----------------------------------------------------------------------------

export async function getTransportAllocationsWithLifecycle(
  institutionId: string,
  status?: string,
  studentId?: string
) {
  return db.transportAllocation.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
      ...(studentId ? { studentId } : {}),
    },
    include: { student: { select: { id: true, fullName: true, rollNumber: true } } },
    orderBy: { routeNumber: "asc" },
  });
}

export async function updateTransportAllocationLifecycle(
  institutionId: string,
  id: string,
  data: {
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    status?: string;
    changeRequestReason?: string | null;
  },
  actorUserId?: string
) {
  const allocation = await db.transportAllocation.findFirst({
    where: { id, institutionId },
    include: { student: true },
  });
  if (!allocation) {
    throw new Error("Transport allocation not found.");
  }

  const updated = await db.transportAllocation.update({
    where: { id },
    data: {
      startDate: data.startDate !== undefined ? (data.startDate === null ? null : new Date(data.startDate)) : undefined,
      endDate: data.endDate !== undefined ? (data.endDate === null ? null : new Date(data.endDate)) : undefined,
      status: data.status ?? undefined,
      changeRequestReason:
        data.changeRequestReason !== undefined ? data.changeRequestReason : undefined,
      changeRequestedAt:
        data.changeRequestReason !== undefined && data.changeRequestReason !== null
          ? new Date()
          : undefined,
    },
    include: { student: { select: { id: true, fullName: true, rollNumber: true } } },
  });

  await notifyTransportAssignment({
    institutionId,
    studentIds: [allocation.studentId],
    routeName: allocation.routeName,
    vehicleNumber: allocation.vehicleNumber,
    pickupPoint: allocation.pickupPoint,
    pickupTime: allocation.pickupTime,
  });

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "TRANSPORT_ALLOCATION_UPDATED",
    entityType: "TRANSPORT_ALLOCATION",
    entityId: id,
    newValuesJson: JSON.stringify({ startDate: data.startDate, endDate: data.endDate, status: data.status }),
  });

  return updated;
}

export async function withdrawTransportAllocation(
  institutionId: string,
  id: string,
  actorUserId?: string
) {
  const allocation = await db.transportAllocation.findFirst({
    where: { id, institutionId },
    include: { student: true },
  });
  if (!allocation) {
    throw new Error("Transport allocation not found.");
  }
  if (allocation.status === "WITHDRAWN") {
    throw new Error("Allocation is already withdrawn.");
  }

  // Preserve history: set status to WITHDRAWN and endDate to now instead of deleting
  const updated = await db.transportAllocation.update({
    where: { id },
    data: {
      status: "WITHDRAWN",
      endDate: new Date(),
    },
    include: { student: { select: { id: true, fullName: true, rollNumber: true } } },
  });

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "TRANSPORT_ALLOCATION_WITHDRAWN",
    entityType: "TRANSPORT_ALLOCATION",
    entityId: id,
    newValuesJson: JSON.stringify({ status: "WITHDRAWN", endDate: new Date().toISOString() }),
  });

  return updated;
}

export async function requestTransportAllocationChange(
  institutionId: string,
  id: string,
  data: {
    newRouteNumber?: string;
    newVehicleNumber?: string;
    newDriverName?: string;
    reason: string;
  }
) {
  const allocation = await db.transportAllocation.findFirst({
    where: { id, institutionId },
    include: { student: true },
  });
  if (!allocation) {
    throw new Error("Transport allocation not found.");
  }

  return db.transportAllocation.update({
    where: { id },
    data: {
      status: "PENDING_CHANGE",
      changeRequestReason: data.reason,
      changeRequestedAt: new Date(),
      ...(data.newRouteNumber ? { routeNumber: data.newRouteNumber } : {}),
      ...(data.newVehicleNumber ? { vehicleNumber: data.newVehicleNumber } : {}),
      ...(data.newDriverName ? { driverName: data.newDriverName } : {}),
    },
    include: { student: { select: { id: true, fullName: true, rollNumber: true } } },
  });
}

export async function approveTransportAllocationChange(
  institutionId: string,
  id: string,
  approvedBy: string,
  actorUserId?: string
) {
  const allocation = await db.transportAllocation.findFirst({
    where: { id, institutionId },
    include: { student: true },
  });
  if (!allocation) {
    throw new Error("Transport allocation not found.");
  }
  if (allocation.status !== "PENDING_CHANGE") {
    throw new Error("Allocation does not have a pending change request.");
  }

  const updated = await db.transportAllocation.update({
    where: { id },
    data: {
      status: "ACTIVE",
      changeApprovedBy: approvedBy,
      changeApprovedAt: new Date(),
    },
    include: { student: { select: { id: true, fullName: true, rollNumber: true } } },
  });

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "TRANSPORT_ALLOCATION_CHANGE_APPROVED",
    entityType: "TRANSPORT_ALLOCATION",
    entityId: id,
    newValuesJson: JSON.stringify({ approvedBy, approvedAt: new Date().toISOString() }),
  });

  return updated;
}

// ----------------------------------------------------------------------------
// CAPACITY & UTILIZATION
// ----------------------------------------------------------------------------

export async function validateVehicleCapacity(
  institutionId: string,
  routeNumber: string,
  vehicleNumber: string,
  excludeAllocationId?: string
) {
  const vehicle = await db.transportVehicle.findFirst({
    where: { institutionId, vehicleNumber },
  });
  if (!vehicle) {
    throw new Error(`Vehicle '${vehicleNumber}' not found.`);
  }

  const currentCount = await db.transportAllocation.count({
    where: {
      institutionId,
      routeNumber,
      vehicleNumber,
      status: "ACTIVE",
      ...(excludeAllocationId ? { id: { not: excludeAllocationId } } : {}),
    },
  });

  return {
    vehicleId: vehicle.id,
    vehicleNumber: vehicle.vehicleNumber,
    capacity: vehicle.capacity,
    currentAllocations: currentCount,
    availableSeats: vehicle.capacity - currentCount,
    isFull: currentCount >= vehicle.capacity,
  };
}

export async function getTransportUtilization(institutionId: string) {
  const vehicles = await db.transportVehicle.findMany({
    where: { institutionId },
    orderBy: { vehicleNumber: "asc" },
  });

  const utilization = await Promise.all(
    vehicles.map(async (v) => {
      const allocatedCount = await db.transportAllocation.count({
        where: {
          institutionId,
          vehicleNumber: v.vehicleNumber,
          status: "ACTIVE",
        },
      });
      return {
        vehicleId: v.id,
        vehicleNumber: v.vehicleNumber,
        routeNumber: v.routeNumber,
        capacity: v.capacity,
        allocatedCount,
        availableSeats: v.capacity - allocatedCount,
        utilizationRate: v.capacity > 0 ? Math.round((allocatedCount / v.capacity) * 100) : 0,
        status: v.status,
      };
    })
  );

  return utilization;
}
