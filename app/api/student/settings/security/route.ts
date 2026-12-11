import { NextRequest, NextResponse } from "next/server";
import { requireRole, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { assertStudentPasswordChanged } from "@/lib/security/authorize";
import db from "@/lib/db";
import {
  normalizeUserSessionStore,
  parseUserAgentDevice,
  revokeSecuritySession,
  SESSION_SETTING_PREFIX,
} from "@/lib/security/session-registry";

export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const nowMs = Date.now();
    const [userRecord, sessionSetting, loginLogs] = await Promise.all([
      db.user.findUnique({
        where: { id: session.userId },
        select: { lastLoginAt: true },
      }),
      db.platformSetting.findUnique({
        where: { key: `${SESSION_SETTING_PREFIX}${session.userId}` },
        select: { value: true },
      }),
      db.auditLog.findMany({
        where: {
          userId: session.userId,
          institutionId: session.institutionId,
          action: { in: ["LOGIN", "LOGOUT", "PASSWORD_CHANGE", "PASSWORD_RESET"] },
        },
        select: {
          id: true,
          action: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

    const store = normalizeUserSessionStore(sessionSetting?.value);
    const activeSessions = store.sessions
      .filter((s) => !s.revokedAt && Date.parse(s.expiresAt) > nowMs)
      .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
      .map((s) => ({
        id: s.sessionId,
        deviceLabel: s.deviceLabel || parseUserAgentDevice(s.userAgent),
        ipAddress: s.ipAddress || null,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        expiresAt: s.expiresAt,
        isCurrent: Boolean(session.jti && s.sessionId === session.jti),
      }));

    const loginHistory = loginLogs.map((log) => ({
      id: log.id,
      action: log.action,
      deviceLabel: parseUserAgentDevice(log.userAgent),
      ipAddress: log.ipAddress || null,
      createdAt: log.createdAt,
    }));

    return NextResponse.json(
      {
        success: true,
        data: {
          lastLoginAt: userRecord?.lastLoginAt ?? null,
          sessionTimeoutHours: 24,
          twoFactor: {
            supported: false,
            enabled: false,
            note: "Two-factor authentication is not currently supported for student accounts.",
          },
          activeSessions,
          loginHistory,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      },
    );
  } catch (err: any) {
    const status =
      err instanceof UnauthorizedError ? 401 : err instanceof ForbiddenError ? 403 : 500;
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load security settings." },
      { status },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
    if (body?.action !== "REVOKE_OTHER_SESSIONS") {
      return NextResponse.json(
        { success: false, error: "Unsupported security action." },
        { status: 400 },
      );
    }

    const sessionSetting = await db.platformSetting.findUnique({
      where: { key: `${SESSION_SETTING_PREFIX}${session.userId}` },
      select: { value: true },
    });

    const nowMs = Date.now();
    const store = normalizeUserSessionStore(sessionSetting?.value);
    const otherSessions = store.sessions.filter(
      (s) =>
        !s.revokedAt &&
        Date.parse(s.expiresAt) > nowMs &&
        (!session.jti || s.sessionId !== session.jti),
    );

    let revokedCount = 0;
    for (const s of otherSessions) {
      const res = await revokeSecuritySession({
        sessionId: s.sessionId,
        targetUserId: session.userId,
        source: "ERP_SESSION",
        actorId: session.userId,
        reason: "Signed out from other devices by student",
      });
      if (res.revoked) revokedCount += 1;
    }

    return NextResponse.json({
      success: true,
      message:
        revokedCount > 0
          ? `Signed out of ${revokedCount} other active session(s).`
          : "No other active sessions found.",
      revokedCount,
    });
  } catch (err: any) {
    const status =
      err instanceof UnauthorizedError ? 401 : err instanceof ForbiddenError ? 403 : 500;
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to update security sessions." },
      { status },
    );
  }
}
