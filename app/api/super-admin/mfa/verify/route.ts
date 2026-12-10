import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";
import {
  signToken,
  AUTH_COOKIE_NAME,
  computePasswordSignature,
} from "@/lib/auth/jwt";
import { getSecureCookieOptions } from "@/lib/auth/cookies";
import {
  verifyMfaChallengeToken,
  verifyAdminMfaLogin,
  MFA_CHALLENGE_COOKIE,
} from "@/lib/security/totp-mfa";
import {
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
} from "@/lib/security/login-rate-limiter";
import { getClientIp } from "@/lib/security/client-ip";
import { registerSecuritySession } from "@/lib/security/session-registry";
import { recordSecurityAuthEvent } from "@/lib/security/security-centre.service";
import { SessionUser } from "@/types";

export async function POST(req: NextRequest) {
  await connection();
  try {
    const clientIp = getClientIp(req);

    const challengeCookie = req.cookies.get(MFA_CHALLENGE_COOKIE)?.value;
    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const token = challengeCookie || bearerToken;

    if (!token) {
      return NextResponse.json(
        { success: false, error: "MFA challenge token missing. Please sign in again." },
        { status: 401 }
      );
    }

    const challenge = await verifyMfaChallengeToken(token);
    if (!challenge) {
      return NextResponse.json(
        { success: false, error: "MFA challenge expired or invalid. Please sign in again." },
        { status: 401 }
      );
    }

    // Rate limiting check
    const rateLimit = await checkLoginRateLimit({ ip: clientIp, identifier: challenge.email });
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many failed attempts. Please wait before trying again." },
        { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds ?? 900) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { totpCode, backupCode } = body;
    const userAgent = req.headers.get("user-agent");

    const mfaResult = await verifyAdminMfaLogin(challenge.userId, { totpCode, backupCode });
    if (!mfaResult.success) {
      await recordFailedLogin({ ip: clientIp, identifier: challenge.email });
      await recordSecurityAuthEvent({
        action: "MFA_LOGIN_FAILED",
        success: false,
        userId: challenge.userId,
        email: challenge.email,
        role: "SUPER_ADMIN",
        ipAddress: clientIp,
        userAgent,
        portal: "SUPER_ADMIN",
        reason: mfaResult.error || "INVALID_MFA_CODE",
      });
      return NextResponse.json(
        { success: false, error: mfaResult.error || "Authentication code verification failed." },
        { status: 401 }
      );
    }

    // Successful MFA -> reset failure count
    await recordSuccessfulLogin({ identifier: challenge.email });

    // Fetch user and generate full session
    const user = await db.user.findUnique({
      where: { id: challenge.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        platformRole: true,
        passwordHash: true,
        institutionId: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "User account not found." },
        { status: 404 }
      );
    }

    const userRole = (user.role || (user.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : "")).toUpperCase();
    const passwordSig = computePasswordSignature(user.passwordHash || "");
    const sessionId = crypto.randomUUID();
    const sessionMaxAge = 24 * 60 * 60;

    const sessionUser: SessionUser = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName || "Super Admin",
      name: user.fullName || "Super Admin",
      role: (userRole as any) || "SUPER_ADMIN",
      institutionId: user.institutionId || "",
      institutionName: "SST-ERP Platform",
      permissions: ["*"],
      assignedRoles: ["SUPER_ADMIN"],
      passwordSig,
      jti: sessionId,
    };

    const sessionToken = await signToken(sessionUser);
    await db.user
      .update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      })
      .catch(() => undefined);

    await registerSecuritySession({
      sessionId,
      userId: user.id,
      email: user.email,
      fullName: user.fullName || "Super Admin",
      role: userRole || "SUPER_ADMIN",
      institutionId: user.institutionId || null,
      institutionName: "SST-ERP Platform",
      ipAddress: clientIp,
      userAgent,
      expiresAt: new Date(Date.now() + sessionMaxAge * 1000),
    });

    await recordSecurityAuthEvent({
      action: backupCode ? "MFA_BACKUP_CODE_USED" : "MFA_LOGIN_SUCCESS",
      success: true,
      userId: user.id,
      email: user.email,
      role: userRole || "SUPER_ADMIN",
      institutionId: user.institutionId || null,
      ipAddress: clientIp,
      userAgent,
      sessionId,
      portal: "SUPER_ADMIN",
    });

    const res = NextResponse.json({
      success: true,
      message: "Two-factor authentication verified successfully.",
      redirectTo: "/super-admin",
    });

    const cookieOpts = getSecureCookieOptions(req, { maxAge: sessionMaxAge });

    // Set production session cookies across both cookie names
    res.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: sessionToken,
      ...cookieOpts,
    });
    res.cookies.set({
      name: "sst_session",
      value: sessionToken,
      ...cookieOpts,
    });

    // Clear challenge cookie
    res.cookies.delete(MFA_CHALLENGE_COOKIE);

    return res;
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to complete MFA verification." },
      { status: 500 }
    );
  }
}
