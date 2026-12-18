import crypto from "crypto";
import db from "@/lib/db";
import { recordAuditLog } from "./institution-admin.service";

/**
 * Legacy PlatformSetting-backed Transport helpers for College / Academy / non-school institutions.
 */

export async function getLegacyTransportCatalog(institutionId: string) {
  const key = `transport_catalog:${institutionId}`;
  const setting = await db.platformSetting.findUnique({ where: { key } }).catch(() => null);
  return Array.isArray(setting?.value) ? (setting?.value as any[]) : [];
}

export async function saveLegacyTransportCatalogItem(
  institutionId: string,
  data: {
    id?: string;
    routeNumber: string;
    routeName: string;
    vehicleNumber: string;
    capacity: number;
    driverName: string;
    driverContact: string;
    stops?: any[];
    status?: "ACTIVE" | "INACTIVE" | "MAINTENANCE";
    actorUserId?: string;
  }
) {
  if (!data.routeNumber?.trim() || !data.routeName?.trim() || !data.vehicleNumber?.trim()) {
    throw new Error("Route number, route name, and vehicle number are required.");
  }
  const key = `transport_catalog:${institutionId}`;
  const existing = await getLegacyTransportCatalog(institutionId);
  const item = {
    id: data.id || crypto.randomUUID(),
    routeNumber: data.routeNumber.trim(),
    routeName: data.routeName.trim(),
    vehicleNumber: data.vehicleNumber.trim(),
    capacity: Number(data.capacity) || 40,
    driverName: data.driverName?.trim() || "Assigned Driver",
    driverContact: data.driverContact?.trim() || "",
    stops: Array.isArray(data.stops) ? data.stops : [],
    status: data.status || "ACTIVE",
    updatedAt: new Date().toISOString(),
  };
  const next = data.id ? existing.map((t: any) => (t.id === data.id ? item : t)) : [item, ...existing];
  await db.platformSetting.upsert({
    where: { key },
    create: { key, value: next, description: `Transport routes/fleet for ${institutionId}` },
    update: { value: next },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "TRANSPORT_ROUTE_SAVED",
    entityType: "TRANSPORT",
    entityId: item.id,
    newValuesJson: JSON.stringify(item),
  });
  return item;
}

export async function getLegacyTransportMaintenance(institutionId: string) {
  const key = `transport_maintenance:${institutionId}`;
  const setting = await db.platformSetting.findUnique({ where: { key } }).catch(() => null);
  return Array.isArray(setting?.value) ? (setting?.value as any[]) : [];
}

export async function createLegacyTransportMaintenanceRecord(
  institutionId: string,
  data: {
    vehicleNumber: string;
    summary: string;
    cost?: number;
    status?: string;
    actorUserId?: string;
  }
) {
  if (!data.vehicleNumber?.trim() || !data.summary?.trim()) {
    throw new Error("Vehicle number and maintenance summary are required.");
  }
  const key = `transport_maintenance:${institutionId}`;
  const existing = await getLegacyTransportMaintenance(institutionId);
  const record = {
    id: crypto.randomUUID(),
    vehicleNumber: data.vehicleNumber.trim(),
    summary: data.summary.trim(),
    cost: Number(data.cost || 0),
    status: data.status || "SCHEDULED",
    createdBy: data.actorUserId || "TRANSPORT_OFFICER",
    createdAt: new Date().toISOString(),
  };
  const next = [record, ...existing];
  await db.platformSetting.upsert({
    where: { key },
    create: { key, value: next, description: `Transport maintenance for ${institutionId}` },
    update: { value: next },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "TRANSPORT_MAINTENANCE_RECORDED",
    entityType: "TRANSPORT",
    entityId: record.id,
    newValuesJson: JSON.stringify(record),
  });
  return record;
}
