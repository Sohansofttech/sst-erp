import crypto from "crypto";
import db from "@/lib/db";

// Lazy-load server-only helper dependencies inside async functions so pure helpers
// (e.g. computeVehicleExpiryAlerts) can be imported cleanly outside Next server runtime.
async function getNotifyTransportAssignment() {
  const mod = await import("./notification.service");
  return mod.notifyTransportAssignment;
}

async function getRecordAuditLog() {
  const mod = await import("./institution-admin.service");
  return mod.recordAuditLog;
}

// ============================================================================
// TRANSPORT SERVICE
// Unified service layer combining normalized Phase 7 transport fleet/roster/
// compliance alerts with Transport Manager Portal enhancements (drivers,
// attendants, vehicle documents, portal stops, schedules, lifecycle & capacity).
// ============================================================================

export interface TransportSchemaCapabilities {
  transportAllocationExtended: boolean;
  transportAllocationReferences: boolean;
  transportVehicleExtended: boolean;
  transportDriversTable: boolean;
  transportAttendantsTable: boolean;
  transportStopsTable: boolean;
  transportSchedulesTable: boolean;
  transportRouteStopsTable: boolean;
  transportVehicleDocumentsTable: boolean;
}

const ALL_TRANSPORT_SUPPORTED: TransportSchemaCapabilities = {
  transportAllocationExtended: true,
  transportAllocationReferences: true,
  transportVehicleExtended: true,
  transportDriversTable: true,
  transportAttendantsTable: true,
  transportStopsTable: true,
  transportSchedulesTable: true,
  transportRouteStopsTable: true,
  transportVehicleDocumentsTable: true,
};

let transportCapsCached: TransportSchemaCapabilities | null = null;

export class TransportMigrationPendingError extends Error {
  readonly statusCode = 503;
  readonly code = "SCHEMA_MIGRATION_PENDING";
  constructor(
    message = "Transport enhancement tables require pending database migrations to be deployed."
  ) {
    super(message);
    this.name = "TransportMigrationPendingError";
  }
}

export const CORE_TRANSPORT_VEHICLE_SELECT = {
  id: true,
  institutionId: true,
  vehicleNumber: true,
  vehicleType: true,
  makeModel: true,
  seatingCapacity: true,
  driverName: true,
  driverContact: true,
  driverLicenseNumber: true,
  attendantName: true,
  attendantContact: true,
  insuranceNumber: true,
  insuranceExpiry: true,
  permitNumber: true,
  permitExpiry: true,
  fitnessExpiry: true,
  pucExpiry: true,
  gpsDeviceId: true,
  status: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const LEGACY_TRANSPORT_ALLOCATION_SELECT = {
  id: true,
  institutionId: true,
  studentId: true,
  routeName: true,
  routeNumber: true,
  vehicleNumber: true,
  driverName: true,
  driverContact: true,
  pickupPoint: true,
  pickupTime: true,
  dropTime: true,
  routeId: true,
  vehicleId: true,
  stopId: true,
} as const;

const BASE_TRANSPORT_ALLOCATION_SELECT = {
  id: true, institutionId: true, studentId: true, routeName: true, routeNumber: true,
  vehicleNumber: true, driverName: true, driverContact: true, pickupPoint: true, pickupTime: true, dropTime: true,
} as const;

export function buildTransportAllocationSelect(
  caps: Pick<TransportSchemaCapabilities, "transportAllocationExtended" | "transportAllocationReferences">,
  studentSelect?: Record<string, any>,
) {
  return {
    ...BASE_TRANSPORT_ALLOCATION_SELECT,
    ...(caps.transportAllocationReferences ? { routeId: true, vehicleId: true, stopId: true } : {}),
    ...(caps.transportAllocationExtended ? {
      startDate: true, endDate: true, status: true, changeRequestReason: true,
      changeRequestedAt: true, changeApprovedBy: true, changeApprovedAt: true,
    } : {}),
    ...(studentSelect ? { student: { select: studentSelect } } : {}),
  };
}

export async function detectTransportSchemaCapabilities(
  client: any = db
): Promise<TransportSchemaCapabilities> {
  if (transportCapsCached) return transportCapsCached;

  if (typeof client?.$queryRaw !== "function") {
    return { ...ALL_TRANSPORT_SUPPORTED };
  }

  try {
    const [columnRows, tableRows] = await Promise.all([
      client.$queryRaw`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND (
            (table_name = 'transport_allocations' AND column_name IN (
              'startDate', 'endDate', 'status', 'changeRequestReason',
              'changeRequestedAt', 'changeApprovedBy', 'changeApprovedAt', 'routeId', 'vehicleId', 'stopId'
            ))
            OR (table_name = 'transport_vehicles' AND column_name IN (
              'routeNumber', 'routeName', 'driverId', 'attendantId', 'registrationExpiry'
            ))
            OR (table_name = 'transport_drivers' AND column_name IN (
              'id', 'institutionId', 'staffId', 'employeeId', 'fullName', 'phone', 'email',
              'licenseNumber', 'licenseExpiry', 'badgeNumber', 'status', 'createdAt', 'updatedAt'
            ))
            OR (table_name = 'transport_attendants' AND column_name IN (
              'id', 'institutionId', 'staffId', 'employeeId', 'fullName', 'phone', 'email',
              'badgeNumber', 'status', 'createdAt', 'updatedAt'
            ))
            OR (table_name = 'transport_stops' AND column_name IN (
              'id', 'routeId', 'stopNumber', 'stopName', 'pickupTime', 'dropTime', 'createdAt'
            ))
            OR (table_name = 'transport_schedules' AND column_name IN (
              'id', 'institutionId', 'routeId', 'vehicleId', 'driverId', 'attendantId',
              'effectiveFrom', 'effectiveTo', 'status', 'createdAt', 'updatedAt'
            ))
            OR (table_name = 'transport_vehicle_documents' AND column_name IN (
              'id', 'vehicleId', 'documentType', 'title', 'fileName', 'fileUrl', 'fileSize',
              'expiryDate', 'uploadedAt', 'uploadedById'
            ))
            OR (table_name = 'transport_route_stops' AND column_name IN (
              'id', 'institutionId', 'routeId', 'stopOrder', 'stopName', 'pickupTime', 'dropTime', 'landmark', 'createdAt'
            ))
          )
      ` as Promise<Array<{ table_name: string; column_name: string }>>,
      client.$queryRaw`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = current_schema()
          AND table_name IN (
            'transport_drivers',
            'transport_attendants',
            'transport_stops',
            'transport_schedules',
            'transport_vehicle_documents',
            'transport_route_stops'
          )
      ` as Promise<Array<{ table_name: string }>>,
    ]);

    const cols = new Set(
      (Array.isArray(columnRows) ? columnRows : []).map((r) => `${r.table_name}.${r.column_name}`)
    );
    const tables = new Set((Array.isArray(tableRows) ? tableRows : []).map((r) => r.table_name));
    const hasColumns = (table: string, columns: string[]) =>
      columns.every((column) => cols.has(`${table}.${column}`));

    transportCapsCached = {
      transportAllocationExtended:
        cols.has("transport_allocations.startDate") &&
        cols.has("transport_allocations.endDate") &&
        cols.has("transport_allocations.status") &&
        cols.has("transport_allocations.changeRequestReason") &&
        cols.has("transport_allocations.changeRequestedAt") &&
        cols.has("transport_allocations.changeApprovedBy") &&
        cols.has("transport_allocations.changeApprovedAt"),
      transportAllocationReferences:
        cols.has("transport_allocations.routeId") &&
        cols.has("transport_allocations.vehicleId") &&
        cols.has("transport_allocations.stopId"),
      transportVehicleExtended:
        cols.has("transport_vehicles.routeNumber") &&
        cols.has("transport_vehicles.routeName") &&
        cols.has("transport_vehicles.driverId") &&
        cols.has("transport_vehicles.attendantId") &&
        cols.has("transport_vehicles.registrationExpiry"),
      transportDriversTable: tables.has("transport_drivers") && hasColumns("transport_drivers", [
        "id", "institutionId", "staffId", "employeeId", "fullName", "phone", "email",
        "licenseNumber", "licenseExpiry", "badgeNumber", "status", "createdAt", "updatedAt",
      ]),
      transportAttendantsTable: tables.has("transport_attendants") && hasColumns("transport_attendants", [
        "id", "institutionId", "staffId", "employeeId", "fullName", "phone", "email",
        "badgeNumber", "status", "createdAt", "updatedAt",
      ]),
      transportStopsTable: tables.has("transport_stops") && hasColumns("transport_stops", [
        "id", "routeId", "stopNumber", "stopName", "pickupTime", "dropTime", "createdAt",
      ]),
      transportSchedulesTable: tables.has("transport_schedules") && hasColumns("transport_schedules", [
        "id", "institutionId", "routeId", "vehicleId", "driverId", "attendantId",
        "effectiveFrom", "effectiveTo", "status", "createdAt", "updatedAt",
      ]),
      transportRouteStopsTable: tables.has("transport_route_stops") && hasColumns("transport_route_stops", [
        "id", "institutionId", "routeId", "stopOrder", "stopName", "pickupTime", "dropTime", "landmark", "createdAt",
      ]),
      transportVehicleDocumentsTable: tables.has("transport_vehicle_documents") && hasColumns("transport_vehicle_documents", [
        "id", "vehicleId", "documentType", "title", "fileName", "fileUrl", "fileSize",
        "expiryDate", "uploadedAt", "uploadedById",
      ]),
    };
    return transportCapsCached;
  } catch {
    transportCapsCached = {
      transportAllocationExtended: false,
      transportAllocationReferences: false,
      transportVehicleExtended: false,
      transportDriversTable: false,
      transportAttendantsTable: false,
      transportStopsTable: false,
      transportSchedulesTable: false,
      transportRouteStopsTable: false,
      transportVehicleDocumentsTable: false,
    };
    return transportCapsCached;
  }
}

async function requireTransportCapabilities(
  required: Array<keyof TransportSchemaCapabilities>,
  feature: string,
): Promise<TransportSchemaCapabilities> {
  const caps = await detectTransportSchemaCapabilities();
  if (required.some((capability) => !caps[capability])) {
    throw new TransportMigrationPendingError(
      `${feature} requires pending database migrations to be deployed.`,
    );
  }
  return caps;
}

async function requireStaffInInstitution(staffId: string | null | undefined, institutionId: string) {
  if (!staffId) return;
  const staff = await db.staff.findFirst({
    where: { id: staffId, institutionId },
    select: { id: true },
  });
  if (!staff) throw new Error("Staff member not found for this institution.");
}

export async function assertTransportStudentBelongsToInstitution(
  client: any,
  studentId: string,
  institutionId: string,
): Promise<void> {
  const student = await client.student.findFirst({
    where: { id: studentId, institutionId },
    select: { id: true },
  });
  if (!student) throw new Error("Student not found for this institution.");
}

export function resetTransportSchemaCapabilitiesForTests(): void {
  transportCapsCached = null;
}

export interface VehicleExpiryAlert {
  vehicleId: string;
  vehicleNumber: string;
  documentType: "INSURANCE" | "PERMIT" | "FITNESS" | "PUC";
  expiryDate: string;
  daysRemaining: number;
  severity: "EXPIRED" | "EXPIRING_SOON";
}

function toNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Canonical storage field on TransportVehicle is `seatingCapacity`.
 * Mirror `capacity` and `seatingCapacity` in both directions for full Phase 7
 * and Transport Manager Portal compatibility.
 */
function withVehicleCompat<T extends Record<string, any> | null | undefined>(vehicle: T): T {
  if (!vehicle) return vehicle;
  const resolvedCapacity = toNum(vehicle.seatingCapacity ?? vehicle.capacity, 40);
  return {
    ...vehicle,
    seatingCapacity: resolvedCapacity,
    capacity: resolvedCapacity,
  } as T;
}

function normalizeStopCompat(stop: any) {
  const stopNum = stop.stopNumber ?? stop.stopOrder ?? 1;
  return {
    ...stop,
    stopNumber: stopNum,
    stopOrder: stop.stopOrder ?? stopNum,
  };
}

function normalizeRouteWithStops<T extends Record<string, any> | null | undefined>(route: T): T {
  if (!route) return route;
  const portalStops = Array.isArray(route.portalStops) ? route.portalStops : [];
  const legacyStops = Array.isArray(route.stops) ? route.stops : [];
  const mergedStops = (portalStops.length > 0 ? portalStops : legacyStops).map(normalizeStopCompat);

  return {
    ...route,
    vehicle: route.vehicle ? withVehicleCompat(route.vehicle) : route.vehicle,
    stops: mergedStops,
    portalStops: portalStops.length > 0 ? portalStops.map(normalizeStopCompat) : portalStops,
  } as T;
}

async function writeTransportAudit(
  institutionId: string,
  actorUserId: string | undefined,
  action: string,
  entityId: string,
  payload: Record<string, unknown>
) {
  try {
    if (typeof (db as any).$executeRawUnsafe !== "function") return;
    await (db as any).$executeRawUnsafe(
      `INSERT INTO audit_logs ("id", "institutionId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      crypto.randomUUID(),
      institutionId,
      actorUserId || null,
      action,
      "TRANSPORT",
      entityId,
      JSON.stringify(payload)
    );
  } catch {
    // Non-blocking audit log fallback
  }
}

export function computeVehicleExpiryAlerts(
  vehicles: Array<{
    id: string;
    vehicleNumber: string;
    insuranceExpiry?: Date | string | null;
    permitExpiry?: Date | string | null;
    fitnessExpiry?: Date | string | null;
    pucExpiry?: Date | string | null;
  }>,
  withinDays = 30,
  asOfDate = new Date()
): VehicleExpiryAlert[] {
  const todayUtc = Date.UTC(
    asOfDate.getUTCFullYear(),
    asOfDate.getUTCMonth(),
    asOfDate.getUTCDate()
  );
  const alerts: VehicleExpiryAlert[] = [];

  const fields: Array<{
    key: "insuranceExpiry" | "permitExpiry" | "fitnessExpiry" | "pucExpiry";
    label: VehicleExpiryAlert["documentType"];
  }> = [
    { key: "insuranceExpiry", label: "INSURANCE" },
    { key: "permitExpiry", label: "PERMIT" },
    { key: "fitnessExpiry", label: "FITNESS" },
    { key: "pucExpiry", label: "PUC" },
  ];

  for (const v of vehicles) {
    for (const f of fields) {
      const raw = v[f.key];
      if (!raw) continue;
      const dt = new Date(raw);
      if (Number.isNaN(dt.getTime())) continue;
      const expUtc = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
      const daysRemaining = Math.floor((expUtc - todayUtc) / (1000 * 60 * 60 * 24));
      if (daysRemaining <= withinDays) {
        alerts.push({
          vehicleId: v.id,
          vehicleNumber: v.vehicleNumber,
          documentType: f.label,
          expiryDate: dt.toISOString().slice(0, 10),
          daysRemaining,
          severity: daysRemaining < 0 ? "EXPIRED" : "EXPIRING_SOON",
        });
      }
    }
  }

  return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

/**
 * Lazily and idempotently promotes legacy PlatformSetting transport_catalog / transport_maintenance
 * JSON blobs into normalized relational transport tables if normalized tables are empty.
 */
export async function ensureLegacyTransportMigrated(institutionId: string) {
  if (
    !(db as any).transportVehicle ||
    !(db as any).transportRoute ||
    !(db as any).transportRouteStop ||
    !(db as any).transportMaintenanceLog ||
    !(db as any).platformSetting
  ) {
    return;
  }

  try {
    const [existingVehicles, existingRoutes, existingMaint] = await Promise.all([
      db.transportVehicle.count({ where: { institutionId } }),
      db.transportRoute.count({ where: { institutionId } }),
      db.transportMaintenanceLog.count({ where: { institutionId } }),
    ]);

    if (existingVehicles === 0 && existingRoutes === 0) {
      const catSetting = await db.platformSetting
        .findUnique({ where: { key: `transport_catalog:${institutionId}` } })
        .catch(() => null);
      const legacyCatalog = Array.isArray(catSetting?.value) ? (catSetting!.value as any[]) : [];

      for (const item of legacyCatalog) {
        if (!item?.vehicleNumber || !item?.routeNumber) continue;
        await saveTransportCatalogItem(institutionId, {
          routeNumber: String(item.routeNumber),
          routeName: String(item.routeName || item.routeNumber),
          vehicleNumber: String(item.vehicleNumber),
          capacity: Number(item.capacity || 40),
          driverName: String(item.driverName || "Assigned Driver"),
          driverContact: String(item.driverContact || ""),
          stops: Array.isArray(item.stops) ? item.stops : [],
          status: item.status || "ACTIVE",
        }).catch(() => {});
      }
    }

    if (existingMaint === 0) {
      const maintSetting = await db.platformSetting
        .findUnique({ where: { key: `transport_maintenance:${institutionId}` } })
        .catch(() => null);
      const legacyMaint = Array.isArray(maintSetting?.value) ? (maintSetting!.value as any[]) : [];

      for (const m of legacyMaint) {
        if (!m?.vehicleNumber || !m?.summary) continue;
        await createTransportMaintenanceRecord(institutionId, {
          vehicleNumber: String(m.vehicleNumber),
          summary: String(m.summary),
          cost: Number(m.cost || 0),
          status: String(m.status || "SCHEDULED"),
        }).catch(() => {});
      }
    }
  } catch {
    // Best-effort lazy migration; never breaks reads
  }
}

// ----------------------------------------------------------------------------
// VEHICLES
// ----------------------------------------------------------------------------

export async function getTransportVehicles(institutionId: string, status?: string) {
  await ensureLegacyTransportMigrated(institutionId);
  const caps = await detectTransportSchemaCapabilities();
  const useExtended =
    caps.transportVehicleExtended && caps.transportDriversTable && caps.transportAttendantsTable;
  const rows = useExtended
    ? await db.transportVehicle.findMany({
        where: {
          institutionId,
          ...(status ? { status } : {}),
        },
        include: {
          driver: true,
          attendant: true,
        },
        orderBy: { vehicleNumber: "asc" },
      })
    : await db.transportVehicle.findMany({
        where: {
          institutionId,
          ...(status ? { status } : {}),
        },
        select: CORE_TRANSPORT_VEHICLE_SELECT,
        orderBy: { vehicleNumber: "asc" },
      });
  return rows.map((v) => withVehicleCompat(v));
}

export async function getTransportVehicle(institutionId: string, id: string) {
  const caps = await detectTransportSchemaCapabilities();
  const useExtended =
    caps.transportVehicleExtended &&
    caps.transportDriversTable &&
    caps.transportAttendantsTable &&
    caps.transportVehicleDocumentsTable &&
    caps.transportSchedulesTable;
  const vehicle = useExtended
    ? await db.transportVehicle.findFirst({
        where: { id, institutionId },
        include: {
          driver: true,
          attendant: true,
          documents: true,
          schedules: true,
        },
      })
    : await db.transportVehicle.findFirst({
        where: { id, institutionId },
        select: CORE_TRANSPORT_VEHICLE_SELECT,
      });
  return vehicle ? withVehicleCompat(vehicle) : null;
}

export async function createTransportVehicle(
  institutionId: string,
  data: {
    vehicleNumber: string;
    routeNumber?: string;
    routeName?: string;
    capacity?: number;
    seatingCapacity?: number;
    driverId?: string;
    attendantId?: string;
    status?: string;
    insuranceExpiry?: Date | string;
    fitnessExpiry?: Date | string;
    registrationExpiry?: Date | string;
  }
) {
  await requireTransportCapabilities(["transportVehicleExtended", "transportDriversTable", "transportAttendantsTable"], "Transport vehicle changes");
  if (!data.vehicleNumber?.trim()) {
    throw new Error("Vehicle number is required.");
  }

  const trimmedNumber = data.vehicleNumber.trim();
  const existing = await db.transportVehicle.findFirst({
    where: { institutionId, vehicleNumber: trimmedNumber },
  });
  if (existing) {
    throw new Error(`Vehicle '${data.vehicleNumber}' already exists for this institution.`);
  }

  let driverRecord: { fullName: string; phone: string; licenseNumber: string } | null = null;
  if (data.driverId) {
    driverRecord = await db.transportDriver.findFirst({
      where: { id: data.driverId, institutionId },
      select: { fullName: true, phone: true, licenseNumber: true },
    });
    if (!driverRecord) {
      throw new Error("Driver not found for this institution.");
    }
  }

  let attendantRecord: { fullName: string; phone: string } | null = null;
  if (data.attendantId) {
    attendantRecord = await db.transportAttendant.findFirst({
      where: { id: data.attendantId, institutionId },
      select: { fullName: true, phone: true },
    });
    if (!attendantRecord) {
      throw new Error("Attendant not found for this institution.");
    }
  }

  const seatingCapacity = Math.max(1, Number(data.capacity ?? data.seatingCapacity ?? 40));

  const created = await db.transportVehicle.create({
    data: {
      institutionId,
      vehicleNumber: trimmedNumber,
      routeNumber: data.routeNumber?.trim() || null,
      routeName: data.routeName?.trim() || null,
      seatingCapacity,
      driverId: data.driverId || null,
      attendantId: data.attendantId || null,
      driverName: driverRecord ? driverRecord.fullName : "",
      driverContact: driverRecord ? driverRecord.phone : null,
      driverLicenseNumber: driverRecord ? driverRecord.licenseNumber : null,
      attendantName: attendantRecord ? attendantRecord.fullName : null,
      attendantContact: attendantRecord ? attendantRecord.phone : null,
      status: data.status || "ACTIVE",
      insuranceExpiry: data.insuranceExpiry ? new Date(data.insuranceExpiry) : null,
      fitnessExpiry: data.fitnessExpiry ? new Date(data.fitnessExpiry) : null,
      registrationExpiry: data.registrationExpiry ? new Date(data.registrationExpiry) : null,
    },
  });

  return withVehicleCompat(created);
}

export async function updateTransportVehicle(
  institutionId: string,
  id: string,
  data: {
    vehicleNumber?: string;
    routeNumber?: string;
    routeName?: string;
    capacity?: number;
    seatingCapacity?: number;
    driverId?: string;
    attendantId?: string;
    status?: string;
    insuranceExpiry?: Date | string | null;
    fitnessExpiry?: Date | string | null;
    registrationExpiry?: Date | string | null;
  }
) {
  await requireTransportCapabilities(["transportVehicleExtended", "transportDriversTable", "transportAttendantsTable"], "Transport vehicle changes");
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

  let driverPatch: Record<string, string | null> = {};
  if (data.driverId !== undefined) {
    if (data.driverId) {
      const driverRecord = await db.transportDriver.findFirst({
        where: { id: data.driverId, institutionId },
        select: { fullName: true, phone: true, licenseNumber: true },
      });
      if (!driverRecord) {
        throw new Error("Driver not found for this institution.");
      }
      driverPatch = {
        driverId: data.driverId,
        driverName: driverRecord.fullName,
        driverContact: driverRecord.phone,
        driverLicenseNumber: driverRecord.licenseNumber,
      };
    } else {
      driverPatch = { driverId: null };
    }
  }

  let attendantPatch: Record<string, string | null> = {};
  if (data.attendantId !== undefined) {
    if (data.attendantId) {
      const attendantRecord = await db.transportAttendant.findFirst({
        where: { id: data.attendantId, institutionId },
        select: { fullName: true, phone: true },
      });
      if (!attendantRecord) {
        throw new Error("Attendant not found for this institution.");
      }
      attendantPatch = {
        attendantId: data.attendantId,
        attendantName: attendantRecord.fullName,
        attendantContact: attendantRecord.phone,
      };
    } else {
      attendantPatch = { attendantId: null };
    }
  }

  const nextCapacity =
    data.capacity !== undefined
      ? data.capacity
      : data.seatingCapacity !== undefined
        ? data.seatingCapacity
        : undefined;

  const updated = await db.transportVehicle.update({
    where: { id },
    data: {
      vehicleNumber: data.vehicleNumber?.trim() ?? undefined,
      routeNumber: data.routeNumber !== undefined ? data.routeNumber.trim() || null : undefined,
      routeName: data.routeName !== undefined ? data.routeName.trim() || null : undefined,
      seatingCapacity: nextCapacity !== undefined ? Math.max(1, Number(nextCapacity)) : undefined,
      ...driverPatch,
      ...attendantPatch,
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

  return withVehicleCompat(updated);
}

export async function deleteTransportVehicle(institutionId: string, id: string) {
  const caps = await requireTransportCapabilities(["transportSchedulesTable"], "Vehicle deletion");
  const vehicle = await db.transportVehicle.findFirst({
    where: { id, institutionId },
    select: {
      ...CORE_TRANSPORT_VEHICLE_SELECT,
      ...(caps.transportVehicleExtended ? {
        routeNumber: true, routeName: true, driverId: true, attendantId: true, registrationExpiry: true,
      } : {}),
      schedules: { select: { id: true } },
    },
  });
  if (!vehicle) {
    throw new Error("Vehicle not found.");
  }
  if ((vehicle.schedules?.length || 0) > 0) {
    throw new Error("Cannot delete vehicle with active schedules. Remove schedules first.");
  }
  const allocationWhere = caps.transportAllocationReferences
    ? { institutionId, OR: [{ vehicleId: id }, { vehicleNumber: vehicle.vehicleNumber }] }
    : { institutionId, vehicleNumber: vehicle.vehicleNumber };
  if (await db.transportAllocation.count({ where: allocationWhere })) {
    const conflict: any = new Error("Cannot delete vehicle while transport allocations reference it.");
    conflict.statusCode = 409;
    throw conflict;
  }

  return db.transportVehicle.delete({ where: { id } });
}

export async function saveTransportVehicle(
  institutionId: string,
  data: {
    id?: string;
    vehicleNumber: string;
    vehicleType?: string;
    makeModel?: string;
    seatingCapacity?: number;
    capacity?: number;
    driverName: string;
    driverContact?: string;
    driverLicenseNumber?: string;
    attendantName?: string;
    attendantContact?: string;
    insuranceNumber?: string;
    insuranceExpiry?: string | null;
    permitNumber?: string;
    permitExpiry?: string | null;
    fitnessExpiry?: string | null;
    pucExpiry?: string | null;
    gpsDeviceId?: string;
    status?: "ACTIVE" | "MAINTENANCE" | "INACTIVE";
    notes?: string;
    actorUserId?: string;
  }
) {
  if (!data.vehicleNumber?.trim() || !data.driverName?.trim()) {
    throw new Error("Vehicle number and driver name are required.");
  }

  const plate = data.vehicleNumber.trim().toUpperCase();
  const payload = {
    vehicleNumber: plate,
    vehicleType: (data.vehicleType || "BUS").toUpperCase(),
    makeModel: data.makeModel?.trim() || null,
    seatingCapacity: Math.max(1, Number(data.seatingCapacity ?? data.capacity ?? 40)),
    driverName: data.driverName.trim(),
    driverContact: data.driverContact?.trim() || null,
    driverLicenseNumber: data.driverLicenseNumber?.trim() || null,
    attendantName: data.attendantName?.trim() || null,
    attendantContact: data.attendantContact?.trim() || null,
    insuranceNumber: data.insuranceNumber?.trim() || null,
    insuranceExpiry: data.insuranceExpiry ? new Date(data.insuranceExpiry) : null,
    permitNumber: data.permitNumber?.trim() || null,
    permitExpiry: data.permitExpiry ? new Date(data.permitExpiry) : null,
    fitnessExpiry: data.fitnessExpiry ? new Date(data.fitnessExpiry) : null,
    pucExpiry: data.pucExpiry ? new Date(data.pucExpiry) : null,
    gpsDeviceId: data.gpsDeviceId?.trim() || null,
    status: data.status || "ACTIVE",
    notes: data.notes?.trim() || null,
  };

  const caps = await detectTransportSchemaCapabilities();
  const existing = data.id
    ? await db.transportVehicle.findFirst({
        where: { id: data.id, institutionId },
        select: { id: true },
      })
    : await db.transportVehicle.findFirst({
        where: { institutionId, vehicleNumber: plate },
        select: { id: true },
      });

  const saved = existing
    ? await db.transportVehicle.update({
        where: { id: existing.id },
        data: payload,
        ...(caps.transportVehicleExtended ? {} : { select: CORE_TRANSPORT_VEHICLE_SELECT }),
      })
    : await db.transportVehicle.create({
        data: { institutionId, ...payload },
        ...(caps.transportVehicleExtended ? {} : { select: CORE_TRANSPORT_VEHICLE_SELECT }),
      });

  await writeTransportAudit(institutionId, data.actorUserId, "TRANSPORT_VEHICLE_SAVED", saved.id, {
    vehicleNumber: saved.vehicleNumber,
    status: saved.status,
  });

  return withVehicleCompat(saved);
}

// ----------------------------------------------------------------------------
// VEHICLE DOCUMENTS
// ----------------------------------------------------------------------------

export async function getTransportVehicleDocuments(institutionId: string, vehicleId: string) {
  const caps = await detectTransportSchemaCapabilities();
  if (!caps.transportVehicleDocumentsTable) {
    throw new TransportMigrationPendingError(
      "Transport vehicle document management requires pending database migrations to be deployed."
    );
  }
  const vehicle = await db.transportVehicle.findFirst({
    where: { id: vehicleId, institutionId },
    select: { id: true },
  });
  if (!vehicle) {
    throw new Error("Vehicle not found.");
  }

  return db.transportVehicleDocument.findMany({
    where: { vehicleId },
    orderBy: { uploadedAt: "desc" },
  });
}

export async function getTransportVehicleDocument(institutionId: string, documentId: string) {
  await requireTransportCapabilities(["transportVehicleDocumentsTable"], "Transport vehicle documents");
  return db.transportVehicleDocument.findFirst({
    where: { id: documentId, vehicle: { institutionId } },
    include: { vehicle: true },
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
  await requireTransportCapabilities(["transportVehicleDocumentsTable"], "Transport vehicle documents");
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

  const recordAuditLog = await getRecordAuditLog();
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
  await requireTransportCapabilities(["transportVehicleDocumentsTable"], "Transport vehicle documents");
  const document = await db.transportVehicleDocument.findFirst({
    where: { id: documentId, vehicle: { institutionId } },
  });
  if (!document) {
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
  await requireTransportCapabilities(["transportVehicleDocumentsTable"], "Transport vehicle documents");
  const document = await db.transportVehicleDocument.findFirst({
    where: { id: documentId, vehicle: { institutionId } },
  });
  if (!document) {
    throw new Error("Document not found.");
  }

  return db.transportVehicleDocument.delete({ where: { id: documentId } });
}

// ----------------------------------------------------------------------------
// DRIVERS
// ----------------------------------------------------------------------------

export async function getTransportDrivers(institutionId: string, status?: string) {
  const caps = await detectTransportSchemaCapabilities();
  if (!caps.transportDriversTable) {
    throw new TransportMigrationPendingError(
      "Transport driver directory requires pending database migrations to be deployed."
    );
  }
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
  await requireTransportCapabilities(["transportDriversTable", "transportVehicleExtended"], "Transport driver changes");
  if (!data.employeeId?.trim()) {
    throw new Error("Employee ID is required.");
  }
  if (!data.licenseNumber?.trim()) {
    throw new Error("License number is required.");
  }
  await requireStaffInInstitution(data.staffId, institutionId);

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

  const recordAuditLog = await getRecordAuditLog();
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
  await requireTransportCapabilities(["transportDriversTable"], "Transport driver changes");
  await requireStaffInInstitution(data.staffId, institutionId);
  const driver = await db.transportDriver.findFirst({
    where: { id, institutionId },
  });
  if (!driver) {
    throw new Error("Driver not found.");
  }
  if (data.staffId !== undefined) await requireStaffInInstitution(data.staffId, institutionId);
  if (data.staffId !== undefined) await requireStaffInInstitution(data.staffId, institutionId);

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
  await requireTransportCapabilities(["transportDriversTable", "transportVehicleExtended"], "Transport driver changes");
  await requireTransportCapabilities(["transportDriversTable"], "Transport driver changes");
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
  const assignedVehicle = await db.transportVehicle.findFirst({ where: { institutionId, driverId: id }, select: { id: true } });
  if (assignedVehicle) throw new Error("Cannot delete driver assigned to a vehicle. Unassign the driver first.");

  return db.transportDriver.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// ATTENDANTS
// ----------------------------------------------------------------------------

export async function getTransportAttendants(institutionId: string, status?: string) {
  const caps = await detectTransportSchemaCapabilities();
  if (!caps.transportAttendantsTable) {
    throw new TransportMigrationPendingError(
      "Transport attendant directory requires pending database migrations to be deployed."
    );
  }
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
  await requireTransportCapabilities(["transportAttendantsTable", "transportVehicleExtended"], "Transport attendant changes");
  if (!data.employeeId?.trim()) {
    throw new Error("Employee ID is required.");
  }
  await requireStaffInInstitution(data.staffId, institutionId);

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

  const recordAuditLog = await getRecordAuditLog();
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
  await requireTransportCapabilities(["transportAttendantsTable"], "Transport attendant changes");
  await requireStaffInInstitution(data.staffId, institutionId);
  const attendant = await db.transportAttendant.findFirst({
    where: { id, institutionId },
  });
  if (!attendant) {
    throw new Error("Attendant not found.");
  }
  if (data.staffId !== undefined) await requireStaffInInstitution(data.staffId, institutionId);
  if (data.staffId !== undefined) await requireStaffInInstitution(data.staffId, institutionId);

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
  await requireTransportCapabilities(["transportAttendantsTable", "transportVehicleExtended"], "Transport attendant changes");
  await requireTransportCapabilities(["transportAttendantsTable"], "Transport attendant changes");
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
  const assignedVehicle = await db.transportVehicle.findFirst({ where: { institutionId, attendantId: id }, select: { id: true } });
  if (assignedVehicle) throw new Error("Cannot delete attendant assigned to a vehicle. Unassign the attendant first.");

  return db.transportAttendant.delete({ where: { id } });
}

// ----------------------------------------------------------------------------
// ROUTES & CATALOG
// ----------------------------------------------------------------------------

export async function getTransportRoutes(institutionId: string, status?: string) {
  await ensureLegacyTransportMigrated(institutionId);
  const caps = await detectTransportSchemaCapabilities();
  const routes = await db.transportRoute.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
    },
    include: {
      vehicle: caps.transportVehicleExtended ? true : { select: CORE_TRANSPORT_VEHICLE_SELECT },
      ...(caps.transportRouteStopsTable ? { stops: { orderBy: { stopOrder: "asc" } } } : {}),
      ...(caps.transportStopsTable ? { portalStops: { orderBy: { stopNumber: "asc" } } } : {}),
    },
    orderBy: { routeNumber: "asc" },
  });
  return routes.map((r) => normalizeRouteWithStops(r));
}

export async function getTransportRoute(institutionId: string, id: string) {
  const caps = await detectTransportSchemaCapabilities();
  const route = await db.transportRoute.findFirst({
    where: { id, institutionId },
    include: {
      vehicle: caps.transportVehicleExtended ? true : { select: CORE_TRANSPORT_VEHICLE_SELECT },
      ...(caps.transportRouteStopsTable ? { stops: { orderBy: { stopOrder: "asc" } } } : {}),
      ...(caps.transportStopsTable ? { portalStops: { orderBy: { stopNumber: "asc" } } } : {}),
      ...(caps.transportSchedulesTable ? { schedules: true } : {}),
    },
  });
  return route ? normalizeRouteWithStops(route) : null;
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

  const caps = await requireTransportCapabilities(["transportRouteStopsTable"], "Transport route creation");
  const existing = await db.transportRoute.findFirst({
    where: { institutionId, routeNumber: data.routeNumber.trim() },
  });
  if (existing) {
    throw new Error(`Route '${data.routeNumber}' already exists for this institution.`);
  }

  const created = await db.transportRoute.create({
    data: {
      institutionId,
      routeNumber: data.routeNumber.trim(),
      routeName: data.routeName.trim(),
      status: data.status || "ACTIVE",
      ...(caps.transportStopsTable && data.stops && data.stops.length > 0
        ? {
            portalStops: {
              create: data.stops.map((s) => ({
                stopNumber: s.stopNumber,
                stopName: s.stopName.trim(),
                pickupTime: s.pickupTime || null,
                dropTime: s.dropTime || null,
              })),
            },
          }
        : !caps.transportStopsTable && data.stops && data.stops.length > 0
          ? {
              stops: {
                create: data.stops.map((s) => ({
                  institutionId,
                  stopOrder: s.stopNumber,
                  stopName: s.stopName.trim(),
                  pickupTime: s.pickupTime || null,
                  dropTime: s.dropTime || null,
                })),
              },
            }
          : {}),
    },
    include: {
      stops: { orderBy: { stopOrder: "asc" } },
      ...(caps.transportStopsTable ? { portalStops: { orderBy: { stopNumber: "asc" } } } : {}),
    },
  });

  return normalizeRouteWithStops(created);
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
  const caps = await requireTransportCapabilities(["transportRouteStopsTable"], "Route deletion");
  const route: any = await db.transportRoute.findFirst({
    where: { id, institutionId },
    include: {
      stops: true,
      ...(caps.transportStopsTable ? { portalStops: true } : {}),
      ...(caps.transportSchedulesTable ? { schedules: true } : {}),
    },
  });
  if (!route) {
    throw new Error("Route not found.");
  }
  if (
    (route.stops?.length || 0) > 0 ||
    (route.portalStops?.length || 0) > 0 ||
    (route.schedules?.length || 0) > 0
  ) {
    throw new Error("Cannot delete route with stops or schedules. Remove them first.");
  }
  const allocationWhere = caps.transportAllocationReferences
    ? { institutionId, OR: [{ routeId: id }, { routeNumber: route.routeNumber }] }
    : { institutionId, routeNumber: route.routeNumber };
  if (await db.transportAllocation.count({ where: allocationWhere })) {
    const conflict: any = new Error("Cannot delete route while transport allocations reference it.");
    conflict.statusCode = 409;
    throw conflict;
  }

  return db.transportRoute.delete({ where: { id } });
}

export async function saveTransportCatalogItem(
  institutionId: string,
  data: {
    id?: string;
    routeNumber: string;
    routeName: string;
    vehicleNumber: string;
    capacity: number;
    driverName: string;
    driverContact: string;
    attendantName?: string;
    attendantContact?: string;
    insuranceExpiry?: string | null;
    permitExpiry?: string | null;
    fitnessExpiry?: string | null;
    pucExpiry?: string | null;
    stops?: Array<string | { stopName: string; pickupTime?: string; dropTime?: string; landmark?: string }>;
    status?: "ACTIVE" | "INACTIVE" | "MAINTENANCE";
    monthlyFee?: number | null;
    actorUserId?: string;
  }
) {
  if (!data.routeNumber?.trim() || !data.routeName?.trim() || !data.vehicleNumber?.trim()) {
    throw new Error("Route number, route name, and vehicle number are required.");
  }

  const routeNumber = data.routeNumber.trim();
  const vehicleNumber = data.vehicleNumber.trim().toUpperCase();

  const caps = await requireTransportCapabilities(["transportRouteStopsTable"], "Transport catalog changes");
  const saved = await db.$transaction(async (tx: any) => {
    const existingVehicle = await tx.transportVehicle.findFirst({
      where: { institutionId, vehicleNumber },
      select: { id: true },
    });

    const vehicleData = {
      vehicleNumber,
      seatingCapacity: Math.max(1, Number(data.capacity) || 40),
      driverName: data.driverName?.trim() || "Assigned Driver",
      driverContact: data.driverContact?.trim() || null,
      ...(data.attendantName !== undefined ? { attendantName: data.attendantName?.trim() || null } : {}),
      ...(data.attendantContact !== undefined ? { attendantContact: data.attendantContact?.trim() || null } : {}),
      ...(data.insuranceExpiry !== undefined
        ? { insuranceExpiry: data.insuranceExpiry ? new Date(data.insuranceExpiry) : null }
        : {}),
      ...(data.permitExpiry !== undefined
        ? { permitExpiry: data.permitExpiry ? new Date(data.permitExpiry) : null }
        : {}),
      ...(data.fitnessExpiry !== undefined
        ? { fitnessExpiry: data.fitnessExpiry ? new Date(data.fitnessExpiry) : null }
        : {}),
      ...(data.pucExpiry !== undefined
        ? { pucExpiry: data.pucExpiry ? new Date(data.pucExpiry) : null }
        : {}),
      status: data.status || "ACTIVE",
    };

    const vehicle = existingVehicle
      ? await tx.transportVehicle.update({
          where: { id: existingVehicle.id },
          data: vehicleData,
          select: { id: true },
        })
      : await tx.transportVehicle.create({
          data: { institutionId, ...vehicleData },
          select: { id: true },
        });

    const existingRoute = data.id
      ? await tx.transportRoute.findFirst({ where: { id: data.id, institutionId } })
      : await tx.transportRoute.findFirst({ where: { institutionId, routeNumber } });

    const routePayload = {
      routeNumber,
      routeName: data.routeName.trim(),
      vehicleId: vehicle.id,
      monthlyFee: data.monthlyFee !== undefined && data.monthlyFee !== null ? Number(data.monthlyFee) : null,
      status: data.status || "ACTIVE",
    };

    const route = existingRoute
      ? await tx.transportRoute.update({ where: { id: existingRoute.id }, data: routePayload })
      : await tx.transportRoute.create({ data: { institutionId, ...routePayload } });

    if (Array.isArray(data.stops)) {
      await tx.transportRouteStop.deleteMany({
        where: { routeId: route.id, institutionId },
      });
      const stopsClean = data.stops
        .map((s) =>
          typeof s === "string"
            ? { stopName: s.trim() }
            : {
                stopName: String(s.stopName || "").trim(),
                pickupTime: s.pickupTime?.trim() || null,
                dropTime: s.dropTime?.trim() || null,
                landmark: s.landmark?.trim() || null,
              }
        )
        .filter((s) => Boolean(s.stopName));

      for (let i = 0; i < stopsClean.length; i += 1) {
        await tx.transportRouteStop.create({
          data: {
            institutionId,
            routeId: route.id,
            stopOrder: i + 1,
            stopName: stopsClean[i].stopName,
            pickupTime: stopsClean[i].pickupTime || null,
            dropTime: stopsClean[i].dropTime || null,
            landmark: stopsClean[i].landmark || null,
          },
        });
      }
    }

    return tx.transportRoute.findFirst({
      where: { id: route.id },
      include: {
        vehicle: caps.transportVehicleExtended ? true : { select: CORE_TRANSPORT_VEHICLE_SELECT },
        stops: { orderBy: { stopOrder: "asc" } },
      },
    });
  });

  await writeTransportAudit(institutionId, data.actorUserId, "TRANSPORT_ROUTE_SAVED", saved.id, {
    routeNumber: saved.routeNumber,
    vehicleNumber,
  });

  return {
    id: saved.id,
    routeId: saved.id,
    vehicleId: saved.vehicleId,
    routeNumber: saved.routeNumber,
    routeName: saved.routeName,
    vehicleNumber: saved.vehicle?.vehicleNumber || vehicleNumber,
    capacity: saved.vehicle?.seatingCapacity || 40,
    driverName: saved.vehicle?.driverName || data.driverName,
    driverContact: saved.vehicle?.driverContact || "",
    attendantName: saved.vehicle?.attendantName || null,
    attendantContact: saved.vehicle?.attendantContact || null,
    stops: (saved.stops || []).map((s: any) => s.stopName),
    stopDetails: saved.stops || [],
    status: saved.status,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

/**
 * Returns backwards-compatible catalog entries derived from normalized TransportRoute + TransportVehicle + stops
 */
export async function getTransportCatalog(institutionId: string) {
  const routes = await getTransportRoutes(institutionId);
  return routes.map((r: any) => ({
    id: r.id,
    routeId: r.id,
    vehicleId: r.vehicleId,
    routeNumber: r.routeNumber,
    routeName: r.routeName,
    vehicleNumber: r.vehicle?.vehicleNumber || "UNASSIGNED",
    capacity: r.vehicle?.seatingCapacity ?? r.vehicle?.capacity ?? 40,
    driverName: r.vehicle?.driverName || "Assigned Driver",
    driverContact: r.vehicle?.driverContact || "",
    attendantName: r.vehicle?.attendantName || null,
    attendantContact: r.vehicle?.attendantContact || null,
    insuranceExpiry: r.vehicle?.insuranceExpiry ? r.vehicle.insuranceExpiry.toISOString().slice(0, 10) : null,
    permitExpiry: r.vehicle?.permitExpiry ? r.vehicle.permitExpiry.toISOString().slice(0, 10) : null,
    fitnessExpiry: r.vehicle?.fitnessExpiry ? r.vehicle.fitnessExpiry.toISOString().slice(0, 10) : null,
    pucExpiry: r.vehicle?.pucExpiry ? r.vehicle.pucExpiry.toISOString().slice(0, 10) : null,
    stops: (r.stops || []).map((s: any) => s.stopName),
    stopDetails: r.stops || [],
    status: r.status,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

// ----------------------------------------------------------------------------
// STOPS (Portal TransportStop)
// ----------------------------------------------------------------------------

export async function getTransportStops(routeId: string, institutionId: string) {
  await requireTransportCapabilities(["transportStopsTable"], "Transport stops");
  const route = await db.transportRoute.findFirst({
    where: { id: routeId, institutionId },
    select: { id: true },
  });
  if (!route) {
    throw new Error("Route not found.");
  }
  return db.transportStop.findMany({
    where: { routeId },
    orderBy: { stopNumber: "asc" },
  });
}

export async function getTransportStop(institutionId: string, routeId: string, stopId: string) {
  return db.transportStop.findFirst({
    where: {
      id: stopId,
      routeId,
      route: { institutionId },
    },
  });
}

export async function createTransportStop(
  routeId: string,
  data: {
    stopNumber: number;
    stopName: string;
    pickupTime?: string;
    dropTime?: string;
  },
  institutionId: string
) {
  await requireTransportCapabilities(["transportStopsTable"], "Transport stop changes");
  const route = await db.transportRoute.findFirst({ where: { id: routeId, institutionId } });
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
  },
  institutionId: string,
  routeId?: string
) {
  await requireTransportCapabilities(["transportStopsTable"], "Transport stop changes");
  const stop = await db.transportStop.findFirst({
        where: {
          id: stopId,
          ...(routeId ? { routeId } : {}),
          route: { institutionId },
        },
      });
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

export async function deleteTransportStop(
  stopId: string,
  institutionId: string,
  routeId?: string
) {
  await requireTransportCapabilities(["transportStopsTable"], "Transport stop changes");
  const stop = await db.transportStop.findFirst({
        where: {
          id: stopId,
          ...(routeId ? { routeId } : {}),
          route: { institutionId },
        },
      });
  if (!stop) {
    throw new Error("Stop not found.");
  }

  return db.transportStop.delete({ where: { id: stopId } });
}

// ----------------------------------------------------------------------------
// SCHEDULES
// ----------------------------------------------------------------------------

export async function getTransportSchedules(institutionId: string, status?: string) {
  const caps = await detectTransportSchemaCapabilities();
  if (!caps.transportSchedulesTable) {
    throw new TransportMigrationPendingError(
      "Transport scheduling requires pending database migrations to be deployed."
    );
  }
  const rows = await db.transportSchedule.findMany({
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
  return rows.map((s) => ({
    ...s,
    vehicle: s.vehicle ? withVehicleCompat(s.vehicle) : s.vehicle,
  }));
}

export async function getTransportSchedule(institutionId: string, id: string) {
  const schedule = await db.transportSchedule.findFirst({
    where: { id, institutionId },
    include: {
      route: true,
      vehicle: true,
      driver: true,
      attendant: true,
    },
  });
  if (!schedule) return null;
  return {
    ...schedule,
    vehicle: schedule.vehicle ? withVehicleCompat(schedule.vehicle) : schedule.vehicle,
  };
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
  await requireTransportCapabilities(["transportSchedulesTable"], "Transport schedule changes");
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

  const created = await db.transportSchedule.create({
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

  return {
    ...created,
    vehicle: created.vehicle ? withVehicleCompat(created.vehicle) : created.vehicle,
  };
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
  await requireTransportCapabilities(["transportSchedulesTable"], "Transport schedule updates");
  const schedule = await db.transportSchedule.findFirst({
    where: { id, institutionId },
  });
  if (!schedule) {
    throw new Error("Schedule not found.");
  }

  if (data.routeId) {
    const route = await db.transportRoute.findFirst({ where: { id: data.routeId, institutionId }, select: { id: true } });
    if (!route) throw new Error("Route not found for this institution.");
  }
  if (data.vehicleId) {
    const vehicle = await db.transportVehicle.findFirst({ where: { id: data.vehicleId, institutionId }, select: { id: true } });
    if (!vehicle) throw new Error("Vehicle not found for this institution.");
  }
  if (data.driverId) {
    const driver = await db.transportDriver.findFirst({ where: { id: data.driverId, institutionId }, select: { id: true } });
    if (!driver) throw new Error("Driver not found for this institution.");
  }
  if (data.attendantId) {
    const attendant = await db.transportAttendant.findFirst({ where: { id: data.attendantId, institutionId }, select: { id: true } });
    if (!attendant) throw new Error("Attendant not found for this institution.");
  }

  const updated = await db.transportSchedule.update({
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

  return {
    ...updated,
    vehicle: updated.vehicle ? withVehicleCompat(updated.vehicle) : updated.vehicle,
  };
}

export async function deleteTransportSchedule(institutionId: string, id: string) {
  await requireTransportCapabilities(["transportSchedulesTable"], "Transport schedule changes");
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
  const caps = status
    ? await requireTransportCapabilities(["transportAllocationExtended"], "Transport allocation status filtering")
    : await detectTransportSchemaCapabilities();
  return db.transportAllocation.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
      ...(studentId ? { studentId } : {}),
    },
    select: buildTransportAllocationSelect(caps, { id: true, fullName: true, rollNumber: true }),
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
  await requireTransportCapabilities(["transportAllocationExtended", "transportAllocationReferences"], "Transport allocation lifecycle management");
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

  const [notifyTransportAssignment, recordAuditLog] = await Promise.all([
    getNotifyTransportAssignment(),
    getRecordAuditLog(),
  ]);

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
  await requireTransportCapabilities(["transportAllocationExtended", "transportAllocationReferences"], "Transport allocation withdrawal");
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

  const recordAuditLog = await getRecordAuditLog();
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
  await requireTransportCapabilities(["transportAllocationExtended", "transportAllocationReferences"], "Transport allocation change requests");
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
  await requireTransportCapabilities(["transportAllocationExtended", "transportAllocationReferences"], "Transport allocation change approvals");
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

  const recordAuditLog = await getRecordAuditLog();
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
  const caps = await detectTransportSchemaCapabilities();
  const vehicle = await db.transportVehicle.findFirst({
    where: { institutionId, vehicleNumber },
    ...(caps.transportVehicleExtended ? {} : { select: CORE_TRANSPORT_VEHICLE_SELECT }),
  });
  if (!vehicle) {
    throw new Error(`Vehicle '${vehicleNumber}' not found.`);
  }

  const capacity = toNum((vehicle as any).seatingCapacity ?? (vehicle as any).capacity, 40);

  const currentCount = await db.transportAllocation.count({
    where: {
      institutionId,
      routeNumber,
      vehicleNumber,
      ...(caps.transportAllocationExtended ? { status: "ACTIVE" } : {}),
      ...(excludeAllocationId ? { id: { not: excludeAllocationId } } : {}),
    },
  });

  return {
    vehicleId: vehicle.id,
    vehicleNumber: vehicle.vehicleNumber,
    capacity,
    seatingCapacity: capacity,
    currentAllocations: currentCount,
    availableSeats: capacity - currentCount,
    isFull: currentCount >= capacity,
  };
}

export async function getTransportUtilization(institutionId: string) {
  const caps = await detectTransportSchemaCapabilities();
  const vehicles = await db.transportVehicle.findMany({
    where: { institutionId },
    ...(caps.transportVehicleExtended ? {} : { select: CORE_TRANSPORT_VEHICLE_SELECT }),
    orderBy: { vehicleNumber: "asc" },
  });

  const utilization = await Promise.all(
    vehicles.map(async (v) => {
      const capacity = toNum((v as any).seatingCapacity ?? (v as any).capacity, 40);
      const allocatedCount = await db.transportAllocation.count({
        where: {
          institutionId,
          vehicleNumber: v.vehicleNumber,
          ...(caps.transportAllocationExtended ? { status: "ACTIVE" } : {}),
        },
      });
      return {
        vehicleId: v.id,
        vehicleNumber: v.vehicleNumber,
        routeNumber: (v as any).routeNumber ?? null,
        capacity,
        seatingCapacity: capacity,
        allocatedCount,
        availableSeats: capacity - allocatedCount,
        utilizationRate: capacity > 0 ? Math.round((allocatedCount / capacity) * 100) : 0,
        status: v.status,
      };
    })
  );

  return utilization;
}

// ----------------------------------------------------------------------------
// MAINTENANCE & ROSTERS (Phase 7)
// ----------------------------------------------------------------------------

export async function getTransportMaintenance(institutionId: string) {
  await ensureLegacyTransportMigrated(institutionId);
  const rows = await db.transportMaintenanceLog.findMany({
    where: { institutionId },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((m) => ({
    ...m,
    cost: toNum(m.cost),
  }));
}

export async function createTransportMaintenanceRecord(
  institutionId: string,
  data: {
    vehicleId?: string;
    vehicleNumber: string;
    maintenanceType?: string;
    summary: string;
    cost?: number;
    serviceDate?: string;
    nextServiceDate?: string;
    vendorName?: string;
    status?: string;
    actorUserId?: string;
  }
) {
  if (!data.vehicleNumber?.trim() || !data.summary?.trim()) {
    throw new Error("Vehicle number and maintenance summary are required.");
  }

  const caps = await detectTransportSchemaCapabilities();
  const plate = data.vehicleNumber.trim().toUpperCase();
  const vehicle = data.vehicleId
    ? await db.transportVehicle.findFirst({
        where: { id: data.vehicleId, institutionId },
        select: { id: true },
      })
    : await db.transportVehicle.findFirst({
        where: { institutionId, vehicleNumber: plate },
        select: { id: true },
      });
  if (data.vehicleId && !vehicle) {
    throw new Error("Vehicle not found for this institution.");
  }

  const record = await db.transportMaintenanceLog.create({
    data: {
      institutionId,
      vehicleId: vehicle?.id || null,
      vehicleNumber: plate,
      maintenanceType: (data.maintenanceType || "ROUTINE").toUpperCase(),
      summary: data.summary.trim(),
      cost: Math.max(0, toNum(data.cost, 0)),
      serviceDate: data.serviceDate ? new Date(data.serviceDate) : new Date(),
      nextServiceDate: data.nextServiceDate ? new Date(data.nextServiceDate) : null,
      vendorName: data.vendorName?.trim() || null,
      status: (data.status || "SCHEDULED").toUpperCase(),
      recordedByUserId: data.actorUserId || null,
    },
  });

  await writeTransportAudit(institutionId, data.actorUserId, "TRANSPORT_MAINTENANCE_RECORDED", record.id, {
    vehicleNumber: plate,
    summary: record.summary,
  });

  return { ...record, cost: toNum(record.cost) };
}

export async function updateTransportMaintenanceStatus(
  institutionId: string,
  id: string,
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED",
  actorUserId?: string
) {
  const existing = await db.transportMaintenanceLog.findFirst({
    where: { id, institutionId },
  });
  if (!existing) throw new Error("Maintenance log not found.");

  const updated = await db.transportMaintenanceLog.update({
    where: { id },
    data: { status },
  });

  await writeTransportAudit(institutionId, actorUserId, "TRANSPORT_MAINTENANCE_UPDATED", id, { status });
  return { ...updated, cost: toNum(updated.cost) };
}

export async function getRouteStudentRosters(institutionId: string, routeNumber?: string) {
  const caps = await detectTransportSchemaCapabilities();
  const allocationSelect = buildTransportAllocationSelect(caps, {
    id: true, fullName: true, firstName: true, lastName: true, rollNumber: true,
    admissionNumber: true, currentClass: { select: { name: true } }, currentSection: true, phone: true,
    emergencyPhone: true, emergencyContact: true,
  });
  const [routes, allocations] = await Promise.all([
    getTransportRoutes(institutionId),
    db.transportAllocation.findMany({
      where: { institutionId, ...(routeNumber ? { routeNumber } : {}) },
      select: allocationSelect,
      orderBy: [{ routeNumber: "asc" }, { pickupTime: "asc" }],
    }),
  ]);

  const routeMap = new Map<string, any>();
  for (const r of routes as any[]) {
    routeMap.set(r.routeNumber, {
      routeId: r.id,
      routeNumber: r.routeNumber,
      routeName: r.routeName,
      vehicleNumber: r.vehicle?.vehicleNumber || "UNASSIGNED",
      seatingCapacity: r.vehicle?.seatingCapacity ?? r.vehicle?.capacity ?? 40,
      driverName: r.vehicle?.driverName || "—",
      driverContact: r.vehicle?.driverContact || "—",
      attendantName: r.vehicle?.attendantName || "—",
      attendantContact: r.vehicle?.attendantContact || "—",
      stops: r.stops || [],
      students: [] as any[],
    });
  }

  for (const a of allocations as Array<any>) {
    if (!routeMap.has(a.routeNumber)) {
      routeMap.set(a.routeNumber, {
        routeId: a.routeId || null,
        routeNumber: a.routeNumber,
        routeName: a.routeName,
        vehicleNumber: a.vehicleNumber,
        seatingCapacity: 40,
        driverName: a.driverName,
        driverContact: a.driverContact,
        attendantName: "—",
        attendantContact: "—",
        stops: [],
        students: [],
      });
    }
    const bucket = routeMap.get(a.routeNumber)!;
    bucket.students.push({
      allocationId: a.id,
      studentId: a.studentId,
      studentName:
        a.student?.fullName ||
        `${a.student?.firstName || ""} ${a.student?.lastName || ""}`.trim() ||
        "Student",
      rollNumber: a.student?.rollNumber || a.student?.admissionNumber || "—",
      classSection:
        [a.student?.currentClass?.name, a.student?.currentSection].filter(Boolean).join(" - ") || "—",
      pickupPoint: a.pickupPoint,
      pickupTime: a.pickupTime,
      dropTime: a.dropTime,
      contactPhone:
        a.student?.emergencyPhone || a.student?.emergencyContact || a.student?.phone || "—",
    });
  }

  return Array.from(routeMap.values());
}
