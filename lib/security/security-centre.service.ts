import "server-only";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { prisma as superAdminDb } from "@/lib/super-admin/prisma";
import { parseUserAgentDevice, listActiveSecuritySessions } from "@/lib/security/session-registry";
import { getSecurityPasswordPolicy } from "@/lib/security/password-policy";
import { buildTimelineBuckets, resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { measureSecurityTiming } from "@/lib/security/security-timing";
import { AUTH_LOGIN_ACTIONS } from "@/lib/security/auth-event-classification";

export { AUTH_LOGIN_ACTIONS } from "@/lib/security/auth-event-classification";

export const SECURITY_AUDIT_ACTIONS = [
  ...AUTH_LOGIN_ACTIONS,
  // A rate-limit response is not a credential attempt and must not inflate
  // failed-login metrics, but it remains available in the audit report.
  "AUTH_LOGIN_LOCKED",
  "MFA_SETUP_INITIATED",
  "MFA_ENROLLED",
  "MFA_BACKUP_CODES_REGENERATED",
  "MFA_DISABLED",
  "SECURITY_SESSION_REVOKED",
  "SECURITY_ALL_SESSIONS_REVOKED",
  "SECURITY_PASSWORD_POLICY_UPDATED",
  "SECURITY_ALERT_ACKNOWLEDGED",
  "PLATFORM_USER_UPDATED",
  "SUPPORT_ACCESS_REQUESTED",
  "SUPPORT_ACCESS_APPROVED",
  "SUPPORT_ACCESS_DENIED",
  "SUPPORT_ACCESS_REVOKED",
] as const;

const ACKNOWLEDGED_ALERTS_KEY = "security.acknowledged_alerts";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SecurityAuthEventInput {
  action: (typeof SECURITY_AUDIT_ACTIONS)[number];
  success: boolean;
  email?: string | null;
  userId?: string | null;
  institutionId?: string | null;
  institutionName?: string | null;
  role?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  sessionId?: string | null;
  portal?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface LoginHistoryEntry {
  id: string;
  timestamp: string;
  action: string;
  result: "SUCCESS" | "FAILED";
  email: string;
  userId: string | null;
  role: string | null;
  institutionId: string | null;
  institutionName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string;
  sessionId: string | null;
  reason: string | null;
}

export interface SuspiciousAlertItem {
  id: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  type: "REPEATED_FAILED_LOGINS" | "ACTIVE_LOCKOUT" | "MFA_FAILURE_BURST" | "NEW_DEVICE_LOGIN" | "CONCURRENT_MULTI_IP_SESSION";
  title: string;
  description: string;
  account: string;
  institutionId: string | null;
  institutionName: string | null;
  ipAddress: string | null;
  detectedAt: string;
  eventCount: number;
  acknowledged: boolean;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
}

function readMeta(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

function metaString(meta: Record<string, unknown>, key: string): string | null {
  const val = meta[key];
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

function isUuid(val?: string | null): val is string {
  return Boolean(val && UUID_RE.test(val));
}

export async function recordSecurityAuthEvent(input: SecurityAuthEventInput): Promise<void> {
  try {
    let fkUserId: string | null = null;
    let fkInstitutionId: string | null = null;

    if (isUuid(input.userId)) {
      const exists = await db.platformUser
        .findUnique({ where: { id: input.userId }, select: { id: true } })
        .catch(() => null);
      if (exists) fkUserId = exists.id;
    }

    if (isUuid(input.institutionId)) {
      const instExists = await db.platformInstitution
        .findUnique({ where: { id: input.institutionId }, select: { id: true } })
        .catch(() => null);
      if (instExists) fkInstitutionId = instExists.id;
    }

    const deviceLabel = parseUserAgentDevice(input.userAgent);
    await db.platformAuditLog.create({
      data: {
        userId: fkUserId,
        institutionId: fkInstitutionId,
        action: input.action,
        entity: "UserAuth",
        entityId: input.userId ?? input.email ?? null,
        ipAddress: input.ipAddress ?? null,
        result: input.success ? "SUCCESS" : "FAILED",
        requestId: crypto.randomUUID(),
        metadata: {
          email: input.email ?? null,
          targetUserId: input.userId ?? null,
          targetInstitutionId: input.institutionId ?? null,
          institutionName: input.institutionName ?? null,
          role: input.role ?? null,
          userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null,
          deviceLabel,
          sessionId: input.sessionId ?? null,
          portal: input.portal ?? null,
          reason: input.reason ?? null,
          ...(input.metadata ?? {}),
        } as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    console.warn("[SecurityCentre] Failed to record auth event:", err instanceof Error ? err.message : err);
  }
}

function buildInstitutionScopedAuditWhere(institutionId?: string | null): Prisma.PlatformAuditLogWhereInput | undefined {
  const inst = institutionId?.trim();
  if (!inst) return undefined;
  if (isUuid(inst)) {
    return {
      OR: [
        { institutionId: inst },
        { metadata: { path: ["targetInstitutionId"], equals: inst } },
      ],
    };
  }
  return {
    metadata: { path: ["targetInstitutionId"], equals: inst },
  };
}

async function listActiveLoginLockouts(institutionId: string | null, now: Date) {
  const lockouts = await measureSecurityTiming("security.activeLoginLockouts.findMany", () => superAdminDb.loginRateLimit.findMany({
    where: {
      lockedUntil: { gt: now },
      OR: [{ key: { startsWith: "user:" } }, { key: { startsWith: "ip:" } }],
    },
    orderBy: { updatedAt: "desc" },
    select: { key: true, lockedUntil: true, failureCount: true, updatedAt: true },
  }));

  // IP limits are platform-wide by design. Account lockouts can be scoped to
  // an institution through the exact account email and its existing identity
  // or active platform membership.
  if (!institutionId) return lockouts;
  const accountLocks = lockouts.filter((lock) => lock.key.startsWith("user:"));
  const emails = Array.from(new Set(accountLocks.map((lock) => lock.key.slice("user:".length)).filter(Boolean)));
  if (!emails.length) return [];

  const [applicationUsers, platformUsers] = await Promise.all([
    db.user.findMany({ where: { email: { in: emails, mode: "insensitive" }, institutionId }, select: { email: true } }),
    superAdminDb.platformUser.findMany({
      where: { email: { in: emails, mode: "insensitive" }, memberships: { some: { institutionId, status: "ACTIVE" } } },
      select: { email: true },
    }),
  ]);
  const institutionEmails = new Set([...applicationUsers, ...platformUsers].map((user) => user.email.toLowerCase()));
  return accountLocks.filter((lock) => institutionEmails.has(lock.key.slice("user:".length).toLowerCase()));
}

export async function listMonitoredInstitutions(): Promise<Array<{ id: string; name: string; code: string | null; status: string }>> {
  return measureSecurityTiming("monitoredInstitutions.findMany", () => superAdminDb.platformInstitution.findMany({
    where: { archivedAt: null, status: { not: "ARCHIVED" } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true, status: true },
  }));
}

export async function isMonitoredInstitutionId(institutionId: string): Promise<boolean> {
  if (!isUuid(institutionId)) return false;
  const record = await superAdminDb.platformInstitution.findFirst({
    where: { id: institutionId, archivedAt: null, status: { not: "ARCHIVED" } },
    select: { id: true },
  });
  return Boolean(record);
}

export async function listLoginHistory(params: {
  institutionId?: string | null;
  status?: "ALL" | "SUCCESS" | "FAILED";
  search?: string;
  from?: Date;
  until?: Date;
  page?: number;
  pageSize?: number;
}): Promise<{
  entries: LoginHistoryEntry[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const search = (params.search ?? "").trim();

  const andClauses: Prisma.PlatformAuditLogWhereInput[] = [
    { action: { in: [...AUTH_LOGIN_ACTIONS] } },
  ];

  const instWhere = buildInstitutionScopedAuditWhere(params.institutionId);
  if (instWhere) andClauses.push(instWhere);

  if (params.status === "SUCCESS" || params.status === "FAILED") {
    andClauses.push({ result: params.status });
  }

  if (params.from || params.until) {
    andClauses.push({
      createdAt: {
        ...(params.from ? { gte: params.from } : {}),
        ...(params.until ? { lt: params.until } : {}),
      },
    });
  }

  if (search) {
    andClauses.push({
      OR: [
        { entityId: { contains: search, mode: "insensitive" } },
        { ipAddress: { contains: search, mode: "insensitive" } },
        { action: { contains: search, mode: "insensitive" } },
        { user: { email: { contains: search, mode: "insensitive" } } },
        { metadata: { path: ["email"], string_contains: search } },
        { metadata: { path: ["deviceLabel"], string_contains: search } },
      ],
    });
  }

  const where: Prisma.PlatformAuditLogWhereInput = { AND: andClauses };

  const [rows, total] = await Promise.all([
    superAdminDb.platformAuditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: { select: { id: true, email: true, name: true } },
        institution: { select: { id: true, name: true } },
      },
    }),
    superAdminDb.platformAuditLog.count({ where }),
  ]);

  const entries: LoginHistoryEntry[] = rows.map((row) => {
    const meta = readMeta(row.metadata);
    const ua = metaString(meta, "userAgent");
    return {
      id: row.id,
      timestamp: row.createdAt.toISOString(),
      action: row.action,
      result: row.result === "FAILED" ? "FAILED" : "SUCCESS",
      email: metaString(meta, "email") ?? row.user?.email ?? row.entityId ?? "Unknown",
      userId: metaString(meta, "targetUserId") ?? row.userId ?? null,
      role: metaString(meta, "role"),
      institutionId: metaString(meta, "targetInstitutionId") ?? row.institutionId ?? null,
      institutionName: row.institution?.name ?? metaString(meta, "institutionName"),
      ipAddress: row.ipAddress ?? null,
      userAgent: ua,
      deviceLabel: metaString(meta, "deviceLabel") ?? parseUserAgentDevice(ua),
      sessionId: metaString(meta, "sessionId"),
      reason: metaString(meta, "reason"),
    };
  });

  return { entries, total, page, pageSize };
}

export async function listSuspiciousAlerts(params: {
  institutionId?: string | null;
  from?: Date;
  until?: Date;
  activeSessions?: Awaited<ReturnType<typeof listActiveSecuritySessions>>;
}): Promise<SuspiciousAlertItem[]> {
  const now = new Date();
  const windowStart = params.from ?? new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const windowEnd = params.until ?? now;
  const institutionId = params.institutionId?.trim() || null;

  const [policy, recentAuthLogs, lockouts, activeSessionsRes, ackSetting] = await Promise.all([
    getSecurityPasswordPolicy(),
    measureSecurityTiming("alerts.authAudit.findMany", () => superAdminDb.platformAuditLog.findMany({
      where: {
        AND: [
          { action: { in: [...AUTH_LOGIN_ACTIONS] } },
          { createdAt: { gte: windowStart, lte: windowEnd } },
          ...(buildInstitutionScopedAuditWhere(institutionId) ? [buildInstitutionScopedAuditWhere(institutionId)!] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      select: {
        action: true,
        createdAt: true,
        result: true,
        metadata: true,
        entityId: true,
        institutionId: true,
        ipAddress: true,
        user: { select: { email: true } },
        institution: { select: { name: true } },
      },
    })),
    listActiveLoginLockouts(institutionId, now),
    params.activeSessions ?? listActiveSecuritySessions({ institutionId, page: 1, pageSize: 100 }),
    measureSecurityTiming("alerts.acknowledgements.findUnique", () =>
      superAdminDb.platformSetting.findUnique({ where: { key: ACKNOWLEDGED_ALERTS_KEY }, select: { value: true } }).catch(() => null)
    ),
  ]);

  const ackMap = readMeta(ackSetting?.value);
  const alerts: SuspiciousAlertItem[] = [];

  // 1. Repeated failed logins per account in recent window
  const failedByAccount = new Map<
    string,
    { count: number; latest: Date; ip: string | null; instId: string | null; instName: string | null }
  >();
  const mfaFailedByAccount = new Map<
    string,
    { count: number; latest: Date; ip: string | null; instId: string | null; instName: string | null }
  >();
  const devicesByAccount = new Map<string, Set<string>>();
  const latestSuccessByAccount = new Map<
    string,
    { device: string; at: Date; ip: string | null; instId: string | null; instName: string | null }
  >();

  for (const log of recentAuthLogs) {
    const meta = readMeta(log.metadata);
    const email = (metaString(meta, "email") ?? log.user?.email ?? log.entityId ?? "").toLowerCase();
    if (!email) continue;
    const instId = metaString(meta, "targetInstitutionId") ?? log.institutionId ?? null;
    const instName = log.institution?.name ?? metaString(meta, "institutionName");
    const device = metaString(meta, "deviceLabel") ?? parseUserAgentDevice(metaString(meta, "userAgent"));

    if (log.result === "FAILED") {
      if (log.action === "MFA_LOGIN_FAILED") {
        const cur = mfaFailedByAccount.get(email) ?? { count: 0, latest: log.createdAt, ip: log.ipAddress, instId, instName };
        cur.count += 1;
        if (log.createdAt > cur.latest) {
          cur.latest = log.createdAt;
          cur.ip = log.ipAddress;
        }
        mfaFailedByAccount.set(email, cur);
      } else {
        const cur = failedByAccount.get(email) ?? { count: 0, latest: log.createdAt, ip: log.ipAddress, instId, instName };
        cur.count += 1;
        if (log.createdAt > cur.latest) {
          cur.latest = log.createdAt;
          cur.ip = log.ipAddress;
        }
        failedByAccount.set(email, cur);
      }
    } else if (log.result === "SUCCESS") {
      if (!devicesByAccount.has(email)) devicesByAccount.set(email, new Set());
      if (device !== "Unknown device") {
        devicesByAccount.get(email)!.add(device);
        const prevLatest = latestSuccessByAccount.get(email);
        if (!prevLatest || log.createdAt > prevLatest.at) {
          latestSuccessByAccount.set(email, { device, at: log.createdAt, ip: log.ipAddress, instId, instName });
        }
      }
    }
  }

  const failureThreshold = Math.max(3, Math.min(policy.maxFailedLoginAttempts, 5));
  for (const [email, info] of failedByAccount.entries()) {
    if (info.count >= failureThreshold) {
      const id = `failed-burst:${email}:${info.latest.toISOString().slice(0, 13)}`;
      const ack = readMeta(ackMap[id]);
      alerts.push({
        id,
        severity: info.count >= policy.maxFailedLoginAttempts ? "HIGH" : "MEDIUM",
        type: "REPEATED_FAILED_LOGINS",
        title: "Repeated failed login attempts",
        description: `${info.count} failed login attempts recorded for ${email}.`,
        account: email,
        institutionId: info.instId,
        institutionName: info.instName,
        ipAddress: info.ip,
        detectedAt: info.latest.toISOString(),
        eventCount: info.count,
        acknowledged: Boolean(ack.acknowledgedAt),
        acknowledgedBy: metaString(ack, "acknowledgedBy"),
        acknowledgedAt: metaString(ack, "acknowledgedAt"),
      });
    }
  }

  for (const [email, info] of mfaFailedByAccount.entries()) {
    if (info.count >= 2) {
      const id = `mfa-burst:${email}:${info.latest.toISOString().slice(0, 13)}`;
      const ack = readMeta(ackMap[id]);
      alerts.push({
        id,
        severity: "HIGH",
        type: "MFA_FAILURE_BURST",
        title: "Multiple failed 2FA verifications",
        description: `${info.count} failed two-factor verification attempts on ${email}.`,
        account: email,
        institutionId: info.instId,
        institutionName: info.instName,
        ipAddress: info.ip,
        detectedAt: info.latest.toISOString(),
        eventCount: info.count,
        acknowledged: Boolean(ack.acknowledgedAt),
        acknowledgedBy: metaString(ack, "acknowledgedBy"),
        acknowledgedAt: metaString(ack, "acknowledgedAt"),
      });
    }
  }

  // 2. New device detected when an account has used more than 1 distinct known device in the window
  for (const [email, devices] of devicesByAccount.entries()) {
    if (devices.size > 1) {
      const latest = latestSuccessByAccount.get(email)!;
      const id = `new-device:${email}:${latest.device}`;
      const ack = readMeta(ackMap[id]);
      alerts.push({
        id,
        severity: "LOW",
        type: "NEW_DEVICE_LOGIN",
        title: "Different browser or OS sign-in observed",
        description: `Account ${email} signed in from ${latest.device}. ${devices.size} browser or operating-system combinations were observed in the selected period; this is not a device fingerprint.`,
        account: email,
        institutionId: latest.instId,
        institutionName: latest.instName,
        ipAddress: latest.ip,
        detectedAt: latest.at.toISOString(),
        eventCount: devices.size,
        acknowledged: Boolean(ack.acknowledgedAt),
        acknowledgedBy: metaString(ack, "acknowledgedBy"),
        acknowledgedAt: metaString(ack, "acknowledgedAt"),
      });
    }
  }

  // 3. Concurrent active sessions from multiple distinct IP addresses for the same account
  const ipsByActiveUser = new Map<string, { ips: Set<string>; instId: string | null; instName: string | null; latest: string }>();
  for (const session of activeSessionsRes.sessions) {
    if (!session.ipAddress) continue;
    const entry = ipsByActiveUser.get(session.email) ?? {
      ips: new Set<string>(),
      instId: session.institutionId,
      instName: session.institutionName,
      latest: session.lastActiveAt,
    };
    entry.ips.add(session.ipAddress);
    if (session.lastActiveAt > entry.latest) entry.latest = session.lastActiveAt;
    ipsByActiveUser.set(session.email, entry);
  }
  for (const [email, info] of ipsByActiveUser.entries()) {
    if (info.ips.size > 1) {
      const id = `multi-ip:${email}:${Array.from(info.ips).sort().join(",")}`;
      const ack = readMeta(ackMap[id]);
      alerts.push({
        id,
        severity: "MEDIUM",
        type: "CONCURRENT_MULTI_IP_SESSION",
        title: "Concurrent sessions from multiple IP addresses",
        description: `${email} holds active sessions from ${info.ips.size} distinct IP addresses.`,
        account: email,
        institutionId: info.instId,
        institutionName: info.instName,
        ipAddress: Array.from(info.ips).join(", "),
        detectedAt: info.latest,
        eventCount: info.ips.size,
        acknowledged: Boolean(ack.acknowledgedAt),
        acknowledgedBy: metaString(ack, "acknowledgedBy"),
        acknowledgedAt: metaString(ack, "acknowledgedAt"),
      });
    }
  }

  // 4. Active account lockouts for the selected institution, or account and
  // IP lockouts for the platform-wide view.
  {
    for (const lock of lockouts) {
      if (lock.lockedUntil && lock.lockedUntil > now) {
        const account = lock.key.replace(/^(?:[^:]+:)?(?:user:|ip:)/, "");
        const id = `lockout:${lock.key}:${lock.lockedUntil.toISOString().slice(0, 16)}`;
        const ack = readMeta(ackMap[id]);
        alerts.push({
          id,
          severity: "HIGH",
          type: "ACTIVE_LOCKOUT",
          title: lock.key.includes("ip:") ? "IP address rate-limited" : "Account temporarily locked",
          description: `${account} reached ${lock.failureCount} failures and is locked until ${lock.lockedUntil.toLocaleString("en-IN")}.`,
          account,
          institutionId,
          institutionName: institutionId ? null : "Platform-wide",
          ipAddress: lock.key.includes("ip:") ? account : null,
          detectedAt: lock.updatedAt.toISOString(),
          eventCount: lock.failureCount,
          acknowledged: Boolean(ack.acknowledgedAt),
          acknowledgedBy: metaString(ack, "acknowledgedBy"),
          acknowledgedAt: metaString(ack, "acknowledgedAt"),
        });
      }
    }
  }

  alerts.sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
  return alerts;
}

export async function acknowledgeSuspiciousAlert(params: {
  alertId: string;
  actorId: string | null;
  actorEmail: string | null;
  note?: string;
}): Promise<void> {
  const existing = await superAdminDb.platformSetting
    .findUnique({ where: { key: ACKNOWLEDGED_ALERTS_KEY }, select: { value: true } })
    .catch(() => null);
  const map = readMeta(existing?.value);
  map[params.alertId] = {
    acknowledgedAt: new Date().toISOString(),
    acknowledgedBy: params.actorEmail ?? params.actorId ?? "Super Admin",
    note: params.note?.trim() || null,
  };

  await superAdminDb.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: ACKNOWLEDGED_ALERTS_KEY },
      create: {
        key: ACKNOWLEDGED_ALERTS_KEY,
        value: map as unknown as Prisma.InputJsonValue,
        description: "Acknowledged security alerts",
        updatedById: params.actorId,
      },
      update: {
        value: map as unknown as Prisma.InputJsonValue,
        updatedById: params.actorId,
      },
    });
    await tx.platformAuditLog.create({
      data: {
        userId: params.actorId,
        action: "SECURITY_ALERT_ACKNOWLEDGED",
        entity: "SecurityAlert",
        entityId: params.alertId,
        result: "SUCCESS",
        requestId: crypto.randomUUID(),
        metadata: { note: params.note?.trim() || null },
      },
    });
  });
}

export async function listSecurityAuditLogs(params: {
  institutionId?: string | null;
  category?: "SECURITY" | "ALL";
  search?: string;
  from?: Date;
  until?: Date;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 25));
  const search = (params.search ?? "").trim();

  const andClauses: Prisma.PlatformAuditLogWhereInput[] = [];
  if (params.category !== "ALL") {
    andClauses.push({ action: { in: [...SECURITY_AUDIT_ACTIONS] } });
  }
  const instWhere = buildInstitutionScopedAuditWhere(params.institutionId);
  if (instWhere) andClauses.push(instWhere);
  if (params.from || params.until) {
    andClauses.push({
      createdAt: {
        ...(params.from ? { gte: params.from } : {}),
        ...(params.until ? { lt: params.until } : {}),
      },
    });
  }
  if (search) {
    andClauses.push({
      OR: [
        { action: { contains: search, mode: "insensitive" } },
        { entity: { contains: search, mode: "insensitive" } },
        { entityId: { contains: search, mode: "insensitive" } },
        { ipAddress: { contains: search, mode: "insensitive" } },
        { requestId: { contains: search, mode: "insensitive" } },
        { user: { email: { contains: search, mode: "insensitive" } } },
      ],
    });
  }

  const where: Prisma.PlatformAuditLogWhereInput = andClauses.length ? { AND: andClauses } : {};
  const [rows, total] = await Promise.all([
    superAdminDb.platformAuditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: { select: { email: true, name: true } },
        institution: { select: { id: true, name: true } },
      },
    }),
    superAdminDb.platformAuditLog.count({ where }),
  ]);

  return {
    entries: rows.map((entry) => {
      const meta = readMeta(entry.metadata);
      return {
        id: entry.id,
        createdAt: entry.createdAt.toISOString(),
        actor: entry.user?.email ?? metaString(meta, "email") ?? "System",
        institutionId: metaString(meta, "targetInstitutionId") ?? entry.institutionId ?? null,
        institutionName: entry.institution?.name ?? metaString(meta, "institutionName"),
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        result: entry.result ?? "RECORDED",
        ipAddress: entry.ipAddress,
        requestId: entry.requestId,
        reason: metaString(meta, "reason"),
      };
    }),
    total,
    page,
    pageSize,
  };
}

export function formatSecurityAuditCsv(
  entries: Awaited<ReturnType<typeof listSecurityAuditLogs>>["entries"]
): string {
  const escapeCsv = (val: unknown) => {
    const str = String(val ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  };
  const header = ["Timestamp", "Actor", "Institution", "Action", "Entity", "Entity ID", "Result", "IP Address", "Request ID", "Reason"].join(",");
  const lines = entries.map((e) =>
    [
      e.createdAt,
      e.actor,
      e.institutionName ?? e.institutionId ?? "Platform",
      e.action,
      e.entity,
      e.entityId ?? "",
      e.result,
      e.ipAddress ?? "",
      e.requestId ?? "",
      e.reason ?? "",
    ]
      .map(escapeCsv)
      .join(",")
  );
  return [header, ...lines].join("\r\n");
}

export async function getSecurityOverview(params: {
  institutionId?: string | null;
  range?: string | null;
  from?: string | null;
  to?: string | null;
}) {
  const resolved = resolveDashboardDateRange({
    range: params.range ?? "30d",
    from: params.from,
    to: params.to,
  });
  const effectiveRange = resolved.valid ? resolved : resolveDashboardDateRange({ range: "30d" });
  if (!effectiveRange.valid) {
    throw new Error("Invalid security date range.");
  }

  const { from, until, fromStr, toStr, range } = effectiveRange;
  const { buckets, granularity } = buildTimelineBuckets(from, until);
  const institutionId = params.institutionId?.trim() || null;
  const instFilter = buildInstitutionScopedAuditWhere(institutionId);
  const now = new Date();
  const activeSessionsPromise = listActiveSecuritySessions({ institutionId, page: 1, pageSize: 100 });
  const mfaUserWhere: Prisma.PlatformUserWhereInput = institutionId
    ? { memberships: { some: { institutionId, status: "ACTIVE" } } }
    : { platformRole: "SUPER_ADMIN", status: "ACTIVE" };

  const [
    institutions,
    activeSessionsRes,
    loginCounts,
    alerts,
    activeLockoutsCount,
    mfaEnrolledCount,
    mfaPendingCount,
    mfaAdminCount,
    recentAuthForTrend,
  ] = await Promise.all([
    listMonitoredInstitutions(),
    activeSessionsPromise,
    measureSecurityTiming("overview.loginCounts.groupBy", () => superAdminDb.platformAuditLog.groupBy({
      by: ["result"],
      where: {
        AND: [
          { action: { in: [...AUTH_LOGIN_ACTIONS] } },
          { createdAt: { gte: from, lt: until } },
          ...(instFilter ? [instFilter] : []),
        ],
      },
      _count: { _all: true },
    })),
    activeSessionsPromise.then((activeSessions) =>
      listSuspiciousAlerts({ institutionId, from, until, activeSessions })
    ),
    listActiveLoginLockouts(institutionId, now).then((rows) => rows.length),
    measureSecurityTiming("overview.enrolledMfa.count", () => superAdminDb.platformAdminMfa.count({
      where: { isEnrolled: true, enrolledAt: { not: null }, user: mfaUserWhere },
    })),
    measureSecurityTiming("overview.pendingMfa.count", () => superAdminDb.platformAdminMfa.count({
      where: { isEnrolled: false, user: mfaUserWhere },
    })),
    measureSecurityTiming("overview.mfaAdmins.count", () => superAdminDb.platformUser.count({ where: mfaUserWhere })),
    measureSecurityTiming("overview.trendAudit.findMany", () => superAdminDb.platformAuditLog.findMany({
      where: {
        AND: [
          { action: { in: [...AUTH_LOGIN_ACTIONS] } },
          { createdAt: { gte: from, lt: until } },
          ...(instFilter ? [instFilter] : []),
        ],
      },
      select: { createdAt: true, result: true },
    })),
  ]);

  const successCount = loginCounts.find((c) => c.result === "SUCCESS")?._count._all ?? 0;
  const failedCount = loginCounts.find((c) => c.result === "FAILED")?._count._all ?? 0;

  const trendCounts = buckets.map(() => ({ success: 0, failed: 0 }));
  const firstBucketStart = buckets[0].start;
  const bucketWidthMs = granularity === "day" ? 86_400_000 : 7 * 86_400_000;
  for (const row of recentAuthForTrend) {
    const timestamp = row.createdAt.getTime();
    const date = row.createdAt;
    const bucketIndex = granularity === "month"
      ? (date.getUTCFullYear() - firstBucketStart.getUTCFullYear()) * 12
        + date.getUTCMonth() - firstBucketStart.getUTCMonth()
      : Math.floor((timestamp - firstBucketStart.getTime()) / bucketWidthMs);
    const bucket = buckets[bucketIndex];
    if (!bucket || timestamp < bucket.start.getTime() || timestamp >= bucket.end.getTime()) continue;
    if (row.result === "FAILED") trendCounts[bucketIndex].failed += 1;
    else trendCounts[bucketIndex].success += 1;
  }
  const trend = buckets.map((bucket, index) => ({ label: bucket.label, ...trendCounts[index] }));

  return {
    institutions,
    appliedFilter: { institutionId, range, fromStr, toStr },
    kpis: {
      activeSessions: activeSessionsRes.total,
      successfulLogins: successCount,
      failedLogins: failedCount,
      suspiciousAlerts: alerts.filter((a) => !a.acknowledged).length,
      activeLockouts: activeLockoutsCount,
      mfaEnrolledAdmins: mfaEnrolledCount,
      mfaPendingAdmins: mfaPendingCount,
      mfaNotEnrolledAdmins: Math.max(0, mfaAdminCount - mfaEnrolledCount - mfaPendingCount),
    },
    trend,
    alertsCountTotal: alerts.length,
  };
}
