import crypto from "node:crypto";
import db from "@/lib/db";
import {
  getCampusInOutLogs,
  getSecurityStaff,
  getVisitorPasses,
  recordAuditLog,
} from "@/lib/services/institution-admin.service";

export const IST_TIMEZONE = "Asia/Kolkata";
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export type GateCheckpointType = "MAIN" | "PEDESTRIAN" | "HOSTEL" | "VEHICLE" | "SERVICE";
export type GateCheckpointStatus = "ACTIVE" | "INACTIVE";

export interface GateCheckpointRecord {
  id: string;
  name: string;
  code: string;
  location: string;
  gateType: GateCheckpointType;
  status: GateCheckpointStatus;
  updatedAt: string;
}

export class GateValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "GateValidationError";
  }
}

export function getIstDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function getIstDayBoundsUtc(dateStr?: string): {
  start: Date;
  end: Date;
  dateKey: string;
} {
  const resolved = dateStr?.trim() || getIstDateKey();
  if (!DATE_KEY_RE.test(resolved)) {
    throw new GateValidationError("Invalid date format. Expected YYYY-MM-DD.");
  }
  const start = new Date(`${resolved}T00:00:00.000+05:30`);
  if (Number.isNaN(start.getTime())) {
    throw new GateValidationError("Invalid calendar date.");
  }
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end, dateKey: resolved };
}

export function getIstRangeBoundsUtc(
  startDateStr?: string,
  endDateStr?: string,
): { start: Date; end: Date; startKey: string; endKey: string } {
  const todayKey = getIstDateKey();
  const startBound = getIstDayBoundsUtc(startDateStr || todayKey);
  const endBound = getIstDayBoundsUtc(endDateStr || startDateStr || todayKey);
  if (startBound.start.getTime() > endBound.start.getTime()) {
    throw new GateValidationError("Start date cannot be later than end date.");
  }
  return {
    start: startBound.start,
    end: endBound.end,
    startKey: startBound.dateKey,
    endKey: endBound.dateKey,
  };
}

function checkpointsKey(institutionId: string) {
  return `gate_checkpoints:${institutionId}`;
}

export async function getGateCheckpoints(institutionId: string): Promise<GateCheckpointRecord[]> {
  const setting = await db.platformSetting
    .findUnique({ where: { key: checkpointsKey(institutionId) } })
    .catch(() => null);
  const raw = Array.isArray(setting?.value) ? (setting.value as Array<Record<string, unknown>>) : [];

  return raw
    .filter((entry) => entry && typeof entry.name === "string" && entry.name.trim().length > 0)
    .map((entry, idx) => ({
      id: typeof entry.id === "string" && entry.id.trim() ? entry.id : `gate-${idx + 1}`,
      name: String(entry.name).trim(),
      code:
        typeof entry.code === "string" && entry.code.trim()
          ? entry.code.trim()
          : `GATE-${String(idx + 1).padStart(2, "0")}`,
      location: typeof entry.location === "string" ? entry.location.trim() : "",
      gateType: (["MAIN", "PEDESTRIAN", "HOSTEL", "VEHICLE", "SERVICE"].includes(
        String(entry.gateType || "").toUpperCase(),
      )
        ? String(entry.gateType).toUpperCase()
        : "MAIN") as GateCheckpointType,
      status: String(entry.status || "").toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE",
      updatedAt:
        typeof entry.updatedAt === "string" && entry.updatedAt
          ? entry.updatedAt
          : new Date().toISOString(),
    }));
}

export async function saveGateCheckpoint(
  institutionId: string,
  input: {
    id?: string;
    name: string;
    code?: string;
    location?: string;
    gateType?: GateCheckpointType;
    status?: GateCheckpointStatus;
    actorUserId?: string;
  },
): Promise<GateCheckpointRecord> {
  const name = (input.name || "").trim();
  if (!name || name.length > 80) {
    throw new GateValidationError("Checkpoint gate name is required (max 80 characters).");
  }

  const existing = await getGateCheckpoints(institutionId);
  const normalizedTarget = name.toLowerCase();
  const duplicate = existing.find(
    (cp) => cp.name.toLowerCase() === normalizedTarget && cp.id !== input.id,
  );
  if (duplicate) {
    throw new GateValidationError(`A gate checkpoint named "${name}" already exists.`);
  }

  const item: GateCheckpointRecord = {
    id: input.id?.trim() || crypto.randomUUID(),
    name,
    code:
      input.code?.trim().toUpperCase().slice(0, 20) ||
      `GATE-${String(existing.length + 1).padStart(2, "0")}`,
    location: (input.location || "").trim().slice(0, 120),
    gateType: input.gateType && ["MAIN", "PEDESTRIAN", "HOSTEL", "VEHICLE", "SERVICE"].includes(input.gateType)
      ? input.gateType
      : "MAIN",
    status: input.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
    updatedAt: new Date().toISOString(),
  };

  const next = input.id && existing.some((cp) => cp.id === input.id)
    ? existing.map((cp) => (cp.id === input.id ? item : cp))
    : [item, ...existing];

  await db.platformSetting.upsert({
    where: { key: checkpointsKey(institutionId) },
    create: {
      key: checkpointsKey(institutionId),
      value: next as unknown as object,
      description: `Configured campus gate checkpoints for ${institutionId}`,
    },
    update: { value: next as unknown as object },
  });

  await recordAuditLog(db, {
    institutionId,
    actorUserId: input.actorUserId || null,
    userId: input.actorUserId || null,
    action: "GATE_CHECKPOINT_SAVED",
    entityType: "GATE_CHECKPOINT",
    entityId: item.id,
    newValuesJson: JSON.stringify(item),
  });

  return item;
}

export async function deleteGateCheckpoint(
  institutionId: string,
  checkpointId: string,
  actorUserId?: string,
) {
  const id = (checkpointId || "").trim();
  if (!id) {
    throw new GateValidationError("Checkpoint ID is required.");
  }
  const existing = await getGateCheckpoints(institutionId);
  const target = existing.find((cp) => cp.id === id);
  if (!target) {
    throw new GateValidationError("Gate checkpoint not found for this institution.");
  }

  const next = existing.filter((cp) => cp.id !== id);
  await db.platformSetting.upsert({
    where: { key: checkpointsKey(institutionId) },
    create: {
      key: checkpointsKey(institutionId),
      value: next as unknown as object,
      description: `Configured campus gate checkpoints for ${institutionId}`,
    },
    update: { value: next as unknown as object },
  });

  await recordAuditLog(db, {
    institutionId,
    actorUserId: actorUserId || null,
    userId: actorUserId || null,
    action: "GATE_CHECKPOINT_DELETED",
    entityType: "GATE_CHECKPOINT",
    entityId: id,
    oldValuesJson: JSON.stringify(target),
  });

  return { removed: true, checkpoint: target };
}

export async function getGateManagementOverview(institutionId: string, dateStr?: string) {
  const { start, end, dateKey } = getIstDayBoundsUtc(dateStr);

  const [
    currentlyOnCampus,
    visitorCheckInsToday,
    visitorCheckOutsToday,
    studentEntriesToday,
    studentExitsToday,
    checkpoints,
    securityStaff,
    recentVisitors,
    recentStudentLogs,
  ] = await Promise.all([
    db.visitorPass.count({ where: { institutionId, status: "CHECKED_IN" } }),
    db.visitorPass.count({
      where: { institutionId, checkInTime: { gte: start, lt: end } },
    }),
    db.visitorPass.count({
      where: { institutionId, checkOutTime: { gte: start, lt: end } },
    }),
    db.campusInOutLog.count({
      where: { institutionId, logType: "ENTRY", timestamp: { gte: start, lt: end } },
    }),
    db.campusInOutLog.count({
      where: { institutionId, logType: "EXIT", timestamp: { gte: start, lt: end } },
    }),
    getGateCheckpoints(institutionId),
    getSecurityStaff(institutionId),
    getVisitorPasses(institutionId, 5, 0),
    getCampusInOutLogs(institutionId, 5, 0),
  ]);

  const activeCheckpoints = checkpoints.filter((cp) => cp.status === "ACTIVE").length;
  const activeSecurity = securityStaff.filter((s) => s.isActive && s.status === "ACTIVE").length;
  const supervisors = securityStaff.filter((s) => s.role === "SECURITY_SUPERVISOR").length;
  const guards = securityStaff.filter((s) => s.role === "SECURITY_GUARD").length;

  return {
    istDate: dateKey,
    summary: {
      currentlyOnCampus,
      visitorCheckInsToday,
      visitorCheckOutsToday,
      studentEntriesToday,
      studentExitsToday,
      totalCheckInsToday: visitorCheckInsToday + studentEntriesToday,
      totalCheckOutsToday: visitorCheckOutsToday + studentExitsToday,
      activeCheckpoints,
      totalCheckpoints: checkpoints.length,
      totalSecurityPersonnel: securityStaff.length,
      activeSecurityPersonnel: activeSecurity,
      supervisors,
      guards,
    },
    checkpoints,
    recentVisitors,
    recentStudentLogs,
  };
}

export async function getGateReportsAndActivity(
  institutionId: string,
  params?: {
    startDate?: string;
    endDate?: string;
    gateName?: string;
    take?: number;
  },
) {
  const { start, end, startKey, endKey } = getIstRangeBoundsUtc(
    params?.startDate,
    params?.endDate,
  );
  const gateFilter = params?.gateName && params.gateName !== "ALL" ? params.gateName.trim() : "";
  const take = Math.min(Math.max(Number(params?.take) || 100, 1), 200);

  const [visitors, studentLogs, auditLogs] = await Promise.all([
    db.visitorPass.findMany({
      where: {
        institutionId,
        OR: [
          { checkInTime: { gte: start, lt: end } },
          { checkOutTime: { gte: start, lt: end } },
        ],
        ...(gateFilter ? { gateName: gateFilter } : {}),
      },
      orderBy: [{ checkInTime: "desc" }],
      take,
    }),
    db.campusInOutLog.findMany({
      where: {
        institutionId,
        timestamp: { gte: start, lt: end },
        ...(gateFilter ? { gateName: gateFilter } : {}),
      },
      include: {
        student: { select: { id: true, fullName: true, rollNumber: true } },
      },
      orderBy: [{ timestamp: "desc" }],
      take,
    }),
    db.auditLog
      .findMany({
        where: {
          institutionId,
          createdAt: { gte: start, lt: end },
          OR: [
            { entityType: { in: ["GATE_CHECKPOINT", "SECURITY_SUPERVISOR", "SECURITY_GUARD", "VISITOR_PASS", "CAMPUS_IN_OUT"] } },
            { action: { startsWith: "SECURITY_" } },
            { action: { startsWith: "GATE_" } },
          ],
        },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          userId: true,
          actorUserId: true,
          newValuesJson: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      })
      .catch(() => []),
  ]);

  const gateBreakdownMap = new Map<
    string,
    { gateName: string; visitorEntries: number; visitorExits: number; studentEntries: number; studentExits: number }
  >();
  const ensureGate = (name?: string | null) => {
    const key = (name || "Main Gate").trim() || "Main Gate";
    if (!gateBreakdownMap.has(key)) {
      gateBreakdownMap.set(key, {
        gateName: key,
        visitorEntries: 0,
        visitorExits: 0,
        studentEntries: 0,
        studentExits: 0,
      });
    }
    return gateBreakdownMap.get(key)!;
  };

  for (const v of visitors) {
    const row = ensureGate(v.gateName);
    if (v.checkInTime >= start && v.checkInTime < end) row.visitorEntries += 1;
    if (v.checkOutTime && v.checkOutTime >= start && v.checkOutTime < end) row.visitorExits += 1;
  }
  for (const l of studentLogs) {
    const row = ensureGate(l.gateName);
    if (l.logType === "ENTRY") row.studentEntries += 1;
    else if (l.logType === "EXIT") row.studentExits += 1;
  }

  return {
    startDate: startKey,
    endDate: endKey,
    visitors,
    studentLogs,
    auditLogs,
    gateBreakdown: Array.from(gateBreakdownMap.values()).sort((a, b) =>
      a.gateName.localeCompare(b.gateName),
    ),
  };
}
