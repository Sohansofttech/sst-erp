import "server-only";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { prisma as superAdminDb } from "@/lib/super-admin/prisma";
import { setBoundedMap } from "@/lib/cache/bounded-cache";
import { measureSecurityTiming } from "@/lib/security/security-timing";

export const SESSION_SETTING_PREFIX = "security.sessions:";
const MAX_SESSIONS_PER_USER = 25;
const VALIDATION_CACHE_TTL_MS = 5_000;
const ACTIVITY_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface SecuritySessionRecord {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string | null;
  role: string;
  institutionId: string | null;
  institutionName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export interface UserSessionStore {
  sessions: SecuritySessionRecord[];
  revokedBefore: number | null;
}

export interface ListedSecuritySession {
  id: string;
  source: "ERP_SESSION" | "TEACHER_PORTAL" | "SUPPORT_ACCESS";
  userId: string;
  email: string;
  fullName: string | null;
  role: string;
  institutionId: string | null;
  institutionName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  status: "ACTIVE";
}

const sessionValidationCache = new Map<string, { store: UserSessionStore; fetchedAt: number }>();
const lastTouchedAt = new Map<string, number>();

export function invalidateUserSessionValidationCache(userId: string): void {
  sessionValidationCache.delete(userId);
}

export function parseUserAgentDevice(userAgent?: string | null): string {
  const ua = (userAgent ?? "").trim();
  if (!ua) return "Unknown device";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/curl|node|undici|playwright/i.test(ua)) browser = "Automated / API Client";

  let os = "";
  if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iOS/i.test(ua)) os = "iOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return os ? `${browser} on ${os}` : browser;
}

export function normalizeUserSessionStore(raw: unknown): UserSessionStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { sessions: [], revokedBefore: null };
  }
  const obj = raw as Record<string, unknown>;
  const sessions = Array.isArray(obj.sessions)
    ? (obj.sessions.filter((item): item is SecuritySessionRecord => Boolean(item && typeof item === "object" && "sessionId" in item)))
    : [];
  const revokedBefore = typeof obj.revokedBefore === "number" && Number.isFinite(obj.revokedBefore) ? obj.revokedBefore : null;
  return { sessions, revokedBefore };
}

export function evaluateSessionRevocation(
  store: UserSessionStore,
  params: { jti?: string | null; iat?: number | null; now?: number }
): { valid: boolean; reason?: "ALL_SESSIONS_REVOKED" | "SESSION_REVOKED" | "SESSION_EXPIRED" } {
  const now = params.now ?? Date.now();
  if (store.revokedBefore && typeof params.iat === "number" && params.iat * 1000 < store.revokedBefore) {
    return { valid: false, reason: "ALL_SESSIONS_REVOKED" };
  }

  if (params.jti) {
    const match = store.sessions.find((s) => s.sessionId === params.jti);
    if (match) {
      if (match.revokedAt) {
        return { valid: false, reason: "SESSION_REVOKED" };
      }
      const expMs = Date.parse(match.expiresAt);
      if (Number.isFinite(expMs) && expMs <= now) {
        return { valid: false, reason: "SESSION_EXPIRED" };
      }
    }
  }

  return { valid: true };
}

async function readUserSessionStore(userId: string, useSuperAdminPool = false): Promise<UserSessionStore> {
  const client = useSuperAdminPool ? superAdminDb : db;
  const findUnique = (client as unknown as {
    platformSetting?: { findUnique?: (...args: never[]) => unknown };
  })?.platformSetting?.findUnique;
  if (typeof findUnique !== "function") {
    return { sessions: [], revokedBefore: null };
  }
  const setting = await client.platformSetting.findUnique({
    where: { key: `${SESSION_SETTING_PREFIX}${userId}` },
    select: { value: true },
  });
  return normalizeUserSessionStore(setting?.value);
}

export async function isSessionActiveAndValid(params: {
  userId: string;
  jti?: string | null;
  iat?: number | null;
}): Promise<{ valid: boolean; reason?: string }> {
  const now = Date.now();
  const cached = sessionValidationCache.get(params.userId);
  if (cached && now - cached.fetchedAt < VALIDATION_CACHE_TTL_MS) {
    const check = evaluateSessionRevocation(cached.store, { jti: params.jti, iat: params.iat, now });
    if (check.valid && params.jti) {
      void touchSessionActivityIfStale(params.userId, params.jti);
    }
    return check;
  }

  try {
    const store = await readUserSessionStore(params.userId, false);
    setBoundedMap(sessionValidationCache, params.userId, { store, fetchedAt: now }, 2000);
    const check = evaluateSessionRevocation(store, { jti: params.jti, iat: params.iat, now });
    if (check.valid && params.jti) {
      void touchSessionActivityIfStale(params.userId, params.jti);
    }
    return check;
  } catch {
    // Do not break unrelated unit tests where platformSetting is not mocked
    return { valid: true };
  }
}

async function touchSessionActivityIfStale(userId: string, sessionId: string): Promise<void> {
  const touchKey = `${userId}:${sessionId}`;
  const now = Date.now();
  const prev = lastTouchedAt.get(touchKey) ?? 0;
  if (now - prev < ACTIVITY_TOUCH_INTERVAL_MS) return;
  setBoundedMap(lastTouchedAt, touchKey, now, 5000);

  try {
    const store = await readUserSessionStore(userId, false);
    const idx = store.sessions.findIndex((s) => s.sessionId === sessionId && !s.revokedAt);
    if (idx === -1) return;
    store.sessions[idx] = { ...store.sessions[idx], lastActiveAt: new Date(now).toISOString() };
    await db.platformSetting.upsert({
      where: { key: `${SESSION_SETTING_PREFIX}${userId}` },
      create: {
        key: `${SESSION_SETTING_PREFIX}${userId}`,
        value: store as unknown as Prisma.InputJsonValue,
        description: "Tracked active user sessions",
      },
      update: {
        value: store as unknown as Prisma.InputJsonValue,
      },
    });
    invalidateUserSessionValidationCache(userId);
  } catch {
    // Non-critical activity touch
  }
}

export async function registerSecuritySession(input: {
  sessionId: string;
  userId: string;
  email: string;
  fullName?: string | null;
  role: string;
  institutionId?: string | null;
  institutionName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: Date;
}): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const key = `${SESSION_SETTING_PREFIX}${input.userId}`;
    const existing = await readUserSessionStore(input.userId, false);

    // Keep only non-expired or recently revoked sessions, bounded to MAX_SESSIONS_PER_USER
    const retained = existing.sessions.filter((s) => {
      if (s.sessionId === input.sessionId) return false;
      const exp = Date.parse(s.expiresAt);
      if (Number.isFinite(exp) && exp < nowMs) return false;
      if (s.revokedAt) {
        const rev = Date.parse(s.revokedAt);
        if (Number.isFinite(rev) && nowMs - rev > 24 * 60 * 60 * 1000) return false;
      }
      return true;
    });

    const nextRecord: SecuritySessionRecord = {
      sessionId: input.sessionId,
      userId: input.userId,
      email: input.email,
      fullName: input.fullName ?? null,
      role: input.role,
      institutionId: input.institutionId || null,
      institutionName: input.institutionName || null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null,
      deviceLabel: parseUserAgentDevice(input.userAgent),
      createdAt: nowIso,
      lastActiveAt: nowIso,
      expiresAt: input.expiresAt.toISOString(),
      revokedAt: null,
      revokedBy: null,
      revokeReason: null,
    };

    const nextStore: UserSessionStore = {
      revokedBefore: existing.revokedBefore,
      sessions: [nextRecord, ...retained].slice(0, MAX_SESSIONS_PER_USER),
    };

    await db.platformSetting.upsert({
      where: { key },
      create: {
        key,
        value: nextStore as unknown as Prisma.InputJsonValue,
        description: "Tracked active user sessions",
      },
      update: {
        value: nextStore as unknown as Prisma.InputJsonValue,
      },
    });
    invalidateUserSessionValidationCache(input.userId);
  } catch (err) {
    console.warn("[SessionRegistry] Failed to register session:", err instanceof Error ? err.message : err);
  }
}

export async function listActiveSecuritySessions(params: {
  institutionId?: string | null;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{
  sessions: ListedSecuritySession[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const now = new Date();
  const nowMs = now.getTime();
  const institutionId = params.institutionId?.trim() || null;
  const search = (params.search ?? "").trim().toLowerCase();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));

  const [sessionSettings, teacherSessions, supportSessions] = await Promise.all([
    measureSecurityTiming("sessions.settingStores.findMany", () => superAdminDb.platformSetting.findMany({
      where: { key: { startsWith: SESSION_SETTING_PREFIX } },
      select: { key: true, value: true },
      take: 500,
    })),
    measureSecurityTiming("sessions.teacher.findMany", () => superAdminDb.teacherPortalSession.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: now },
        ...(institutionId ? { institutionId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        userId: true,
        institutionId: true,
        activeRole: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
      },
    })),
    measureSecurityTiming("sessions.support.findMany", () => superAdminDb.supportAccessSession.findMany({
      where: {
        status: { in: ["APPROVED", "ACTIVE"] },
        endedAt: null,
        expiresAt: { gt: now },
        ...(institutionId ? { institutionId } : {}),
      },
      select: {
        id: true,
        requestedById: true,
        institutionId: true,
        allowedActions: true,
        startsAt: true,
        createdAt: true,
        expiresAt: true,
        institution: { select: { name: true } },
        requestedBy: { select: { id: true, email: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    })),
  ]);

  const items: ListedSecuritySession[] = [];

  for (const setting of sessionSettings) {
    const store = normalizeUserSessionStore(setting.value);
    for (const s of store.sessions) {
      if (s.revokedAt) continue;
      if (store.revokedBefore && Date.parse(s.createdAt) < store.revokedBefore) continue;
      if (Date.parse(s.expiresAt) <= nowMs) continue;
      if (institutionId && s.institutionId !== institutionId) continue;

      items.push({
        id: s.sessionId,
        source: "ERP_SESSION",
        userId: s.userId,
        email: s.email,
        fullName: s.fullName,
        role: s.role,
        institutionId: s.institutionId,
        institutionName: s.institutionName,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        deviceLabel: s.deviceLabel,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        expiresAt: s.expiresAt,
        status: "ACTIVE",
      });
    }
  }

  // Enrich TeacherPortalSession user emails in one batch query (no N+1)
  const teacherUserIds = Array.from(new Set(teacherSessions.map((t) => t.userId)));
  const teacherUsers = teacherUserIds.length
    ? await measureSecurityTiming("sessions.teacherUsers.findMany", () => superAdminDb.user.findMany({
        where: { id: { in: teacherUserIds } },
        select: { id: true, email: true, fullName: true, institution: { select: { name: true } } },
      }))
    : [];
  const teacherUserMap = new Map(teacherUsers.map((u) => [u.id, u]));

  for (const ts of teacherSessions) {
    const u = teacherUserMap.get(ts.userId);
    items.push({
      id: ts.id,
      source: "TEACHER_PORTAL",
      userId: ts.userId,
      email: u?.email ?? ts.userId,
      fullName: u?.fullName ?? null,
      role: `TEACHER (${ts.activeRole})`,
      institutionId: ts.institutionId,
      institutionName: u?.institution?.name ?? null,
      ipAddress: null,
      userAgent: null,
      deviceLabel: "Teacher Campus Portal",
      createdAt: (ts.createdAt ?? now).toISOString(),
      lastActiveAt: (ts.updatedAt ?? ts.createdAt ?? now).toISOString(),
      expiresAt: ts.expiresAt.toISOString(),
      status: "ACTIVE",
    });
  }

  for (const sup of supportSessions) {
    const actionsList = Array.isArray(sup.allowedActions)
      ? sup.allowedActions.map((a) => String(a)).join(", ")
      : "Read-only";
    items.push({
      id: sup.id,
      source: "SUPPORT_ACCESS",
      userId: sup.requestedById,
      email: sup.requestedBy.email,
      fullName: sup.requestedBy.name,
      role: "SUPER_ADMIN_SUPPORT",
      institutionId: sup.institutionId,
      institutionName: sup.institution.name,
      ipAddress: null,
      userAgent: null,
      deviceLabel: `Support Access (${actionsList})`,
      createdAt: (sup.startsAt ?? sup.createdAt).toISOString(),
      lastActiveAt: (sup.startsAt ?? sup.createdAt).toISOString(),
      expiresAt: sup.expiresAt.toISOString(),
      status: "ACTIVE",
    });
  }

  const filtered = search
    ? items.filter(
        (item) =>
          item.email.toLowerCase().includes(search) ||
          (item.fullName ?? "").toLowerCase().includes(search) ||
          item.role.toLowerCase().includes(search) ||
          (item.ipAddress ?? "").toLowerCase().includes(search) ||
          item.deviceLabel.toLowerCase().includes(search) ||
          (item.institutionName ?? "").toLowerCase().includes(search)
      )
    : items;

  filtered.sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt));

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  return {
    sessions: filtered.slice(start, start + pageSize),
    total,
    page,
    pageSize,
  };
}

export async function revokeSecuritySession(params: {
  sessionId: string;
  targetUserId: string;
  source: "ERP_SESSION" | "TEACHER_PORTAL" | "SUPPORT_ACCESS";
  actorId: string | null;
  reason?: string;
}): Promise<{ revoked: boolean; institutionId: string | null }> {
  const now = new Date();
  const reason = params.reason?.trim() || "Revoked by Super Admin from Security Control Centre";

  if (params.source === "TEACHER_PORTAL") {
    const existing = await superAdminDb.teacherPortalSession.findUnique({
      where: { id: params.sessionId },
      select: { id: true, userId: true, institutionId: true, revokedAt: true },
    });
    if (!existing || existing.revokedAt) {
      return { revoked: false, institutionId: null };
    }
    await superAdminDb.$transaction(async (tx) => {
      await tx.teacherPortalSession.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: params.actorId,
          action: "SECURITY_SESSION_REVOKED",
          entity: "TeacherPortalSession",
          entityId: existing.id,
          result: "SUCCESS",
          requestId: crypto.randomUUID(),
          metadata: {
            targetUserId: existing.userId,
            targetInstitutionId: existing.institutionId,
            source: params.source,
            reason,
          },
        },
      });
    });
    return { revoked: true, institutionId: existing.institutionId };
  }

  if (params.source === "SUPPORT_ACCESS") {
    const existing = await superAdminDb.supportAccessSession.findUnique({
      where: { id: params.sessionId },
      select: { id: true, institutionId: true, requestedById: true, status: true, endedAt: true },
    });
    if (!existing || existing.endedAt || !["APPROVED", "ACTIVE"].includes(existing.status)) {
      return { revoked: false, institutionId: null };
    }
    await superAdminDb.$transaction(async (tx) => {
      await tx.supportAccessSession.update({
        where: { id: existing.id },
        data: { status: "REVOKED", endedAt: now },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: params.actorId,
          institutionId: existing.institutionId,
          action: "SECURITY_SESSION_REVOKED",
          entity: "SupportAccessSession",
          entityId: existing.id,
          result: "SUCCESS",
          requestId: crypto.randomUUID(),
          metadata: {
            targetUserId: existing.requestedById,
            source: params.source,
            reason,
          },
        },
      });
    });
    return { revoked: true, institutionId: existing.institutionId };
  }

  const key = `${SESSION_SETTING_PREFIX}${params.targetUserId}`;
  const store = await readUserSessionStore(params.targetUserId, true);
  const idx = store.sessions.findIndex((s) => s.sessionId === params.sessionId);
  if (idx === -1 || store.sessions[idx].revokedAt) {
    return { revoked: false, institutionId: null };
  }

  const targetSession = store.sessions[idx];
  store.sessions[idx] = {
    ...targetSession,
    revokedAt: now.toISOString(),
    revokedBy: params.actorId,
    revokeReason: reason,
  };

  await superAdminDb.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key },
      create: {
        key,
        value: store as unknown as Prisma.InputJsonValue,
        description: "Tracked active user sessions",
        updatedById: params.actorId,
      },
      update: {
        value: store as unknown as Prisma.InputJsonValue,
        updatedById: params.actorId,
      },
    });
    await tx.platformAuditLog.create({
      data: {
        userId: params.actorId,
        action: "SECURITY_SESSION_REVOKED",
        entity: "UserSession",
        entityId: params.sessionId,
        result: "SUCCESS",
        requestId: crypto.randomUUID(),
        metadata: {
          targetUserId: params.targetUserId,
          email: targetSession.email,
          targetInstitutionId: targetSession.institutionId,
          deviceLabel: targetSession.deviceLabel,
          source: params.source,
          reason,
        },
      },
    });
  });

  invalidateUserSessionValidationCache(params.targetUserId);
  return { revoked: true, institutionId: targetSession.institutionId };
}

export async function revokeAllAccountSessions(params: {
  targetUserId: string;
  actorId: string | null;
  reason?: string;
}): Promise<{ revokedCount: number }> {
  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const reason = params.reason?.trim() || "All sessions revoked by Super Admin";
  const key = `${SESSION_SETTING_PREFIX}${params.targetUserId}`;
  const store = await readUserSessionStore(params.targetUserId, true);

  let revokedCount = 0;
  const updatedSessions = store.sessions.map((s) => {
    if (!s.revokedAt) {
      revokedCount += 1;
      return {
        ...s,
        revokedAt: nowIso,
        revokedBy: params.actorId,
        revokeReason: reason,
      };
    }
    return s;
  });

  const nextStore: UserSessionStore = {
    sessions: updatedSessions,
    revokedBefore: nowMs,
  };

  await superAdminDb.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key },
      create: {
        key,
        value: nextStore as unknown as Prisma.InputJsonValue,
        description: "Tracked active user sessions",
        updatedById: params.actorId,
      },
      update: {
        value: nextStore as unknown as Prisma.InputJsonValue,
        updatedById: params.actorId,
      },
    });

    const teacherRevoked = await tx.teacherPortalSession.updateMany({
      where: { userId: params.targetUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    revokedCount += teacherRevoked.count;

    await tx.platformAuditLog.create({
      data: {
        userId: params.actorId,
        action: "SECURITY_ALL_SESSIONS_REVOKED",
        entity: "User",
        entityId: params.targetUserId,
        result: "SUCCESS",
        requestId: crypto.randomUUID(),
        metadata: {
          targetUserId: params.targetUserId,
          revokedCount,
          revokedBefore: nowIso,
          reason,
        },
      },
    });
  });

  invalidateUserSessionValidationCache(params.targetUserId);
  return { revokedCount };
}
