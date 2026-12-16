import crypto from "crypto";
import { db } from "../db";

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

  const fields: Array<{ key: "insuranceExpiry" | "permitExpiry" | "fitnessExpiry" | "pucExpiry"; label: VehicleExpiryAlert["documentType"] }> = [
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

export async function getTransportVehicles(institutionId: string) {
  await ensureLegacyTransportMigrated(institutionId);
  return db.transportVehicle.findMany({
    where: { institutionId },
    orderBy: { vehicleNumber: "asc" },
  });
}

export async function saveTransportVehicle(
  institutionId: string,
  data: {
    id?: string;
    vehicleNumber: string;
    vehicleType?: string;
    makeModel?: string;
    seatingCapacity?: number;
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
    seatingCapacity: Math.max(1, Number(data.seatingCapacity || 40)),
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

  const existing = data.id
    ? await db.transportVehicle.findFirst({ where: { id: data.id, institutionId } })
    : await db.transportVehicle.findFirst({ where: { institutionId, vehicleNumber: plate } });

  const saved = existing
    ? await db.transportVehicle.update({ where: { id: existing.id }, data: payload })
    : await db.transportVehicle.create({ data: { institutionId, ...payload } });

  await writeTransportAudit(institutionId, data.actorUserId, "TRANSPORT_VEHICLE_SAVED", saved.id, {
    vehicleNumber: saved.vehicleNumber,
    status: saved.status,
  });

  return saved;
}

export async function getTransportRoutes(institutionId: string) {
  await ensureLegacyTransportMigrated(institutionId);
  return db.transportRoute.findMany({
    where: { institutionId },
    include: {
      vehicle: true,
      stops: { orderBy: { stopOrder: "asc" } },
    },
    orderBy: { routeNumber: "asc" },
  });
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

  const saved = await db.$transaction(async (tx: any) => {
    const existingVehicle = await tx.transportVehicle.findFirst({
      where: { institutionId, vehicleNumber },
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
      ? await tx.transportVehicle.update({ where: { id: existingVehicle.id }, data: vehicleData })
      : await tx.transportVehicle.create({ data: { institutionId, ...vehicleData } });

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
      include: { vehicle: true, stops: { orderBy: { stopOrder: "asc" } } },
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
 * Returns backwards-compatible catalog entries derived from normalized TransportRoute + TransportVehicle + TransportRouteStop
 */
export async function getTransportCatalog(institutionId: string) {
  const routes = await getTransportRoutes(institutionId);
  return routes.map((r) => ({
    id: r.id,
    routeId: r.id,
    vehicleId: r.vehicleId,
    routeNumber: r.routeNumber,
    routeName: r.routeName,
    vehicleNumber: r.vehicle?.vehicleNumber || "UNASSIGNED",
    capacity: r.vehicle?.seatingCapacity || 40,
    driverName: r.vehicle?.driverName || "Assigned Driver",
    driverContact: r.vehicle?.driverContact || "",
    attendantName: r.vehicle?.attendantName || null,
    attendantContact: r.vehicle?.attendantContact || null,
    insuranceExpiry: r.vehicle?.insuranceExpiry ? r.vehicle.insuranceExpiry.toISOString().slice(0, 10) : null,
    permitExpiry: r.vehicle?.permitExpiry ? r.vehicle.permitExpiry.toISOString().slice(0, 10) : null,
    fitnessExpiry: r.vehicle?.fitnessExpiry ? r.vehicle.fitnessExpiry.toISOString().slice(0, 10) : null,
    pucExpiry: r.vehicle?.pucExpiry ? r.vehicle.pucExpiry.toISOString().slice(0, 10) : null,
    stops: r.stops.map((s) => s.stopName),
    stopDetails: r.stops,
    status: r.status,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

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

  const plate = data.vehicleNumber.trim().toUpperCase();
  const vehicle = data.vehicleId
    ? await db.transportVehicle.findFirst({ where: { id: data.vehicleId, institutionId } })
    : await db.transportVehicle.findFirst({ where: { institutionId, vehicleNumber: plate } });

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
  const [routes, allocations] = await Promise.all([
    getTransportRoutes(institutionId),
    db.transportAllocation.findMany({
      where: {
        institutionId,
        ...(routeNumber ? { routeNumber } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            firstName: true,
            lastName: true,
            rollNumber: true,
            admissionNumber: true,
            currentClass: true,
            currentSection: true,
            phone: true,
            emergencyPhone: true,
            emergencyContact: true,
          },
        },
      },
      orderBy: [{ routeNumber: "asc" }, { pickupTime: "asc" }],
    }),
  ]);

  const routeMap = new Map<string, any>();
  for (const r of routes) {
    routeMap.set(r.routeNumber, {
      routeId: r.id,
      routeNumber: r.routeNumber,
      routeName: r.routeName,
      vehicleNumber: r.vehicle?.vehicleNumber || "UNASSIGNED",
      seatingCapacity: r.vehicle?.seatingCapacity || 40,
      driverName: r.vehicle?.driverName || "—",
      driverContact: r.vehicle?.driverContact || "—",
      attendantName: r.vehicle?.attendantName || "—",
      attendantContact: r.vehicle?.attendantContact || "—",
      stops: r.stops,
      students: [] as any[],
    });
  }

  for (const a of allocations) {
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
