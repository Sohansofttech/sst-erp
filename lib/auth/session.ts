import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";
import { SessionUser } from "@/types";
import { AUTH_COOKIE_NAME, verifyToken, computePasswordSignature } from "./jwt";
import { UnauthorizedError, ForbiddenError } from "./errors";
import { BILLING_SESSION_COOKIE_NAME, isBillingPortalPath } from "./billing-session";
import db from "@/lib/db";
import { resolveSuperAdminSupportSession } from "@/lib/auth/support-access";
import { isInstitutionOperational } from "@/lib/services/institution-lifecycle";
import { isSessionActiveAndValid } from "@/lib/security/session-registry";

export { UnauthorizedError, ForbiddenError };

const PLATFORM_PATH_PATTERN = /^\/(?:api\/)?super-admin(?:\/|$)/;

const requestSessionCache = new WeakMap<
  object,
  {
    cookieHeader: string | null;
    authHeader: string | null;
    promise: Promise<SessionUser | null>;
  }
>();

// Support access only reshapes the session for institution-portal requests;
// platform (Super Admin) routes must always see the real Super Admin identity.
async function resolvePathname(req?: NextRequest): Promise<string | undefined> {
  let pathname = req?.nextUrl?.pathname;
  if (!pathname) {
    try {
      pathname = (await headers()).get("x-pathname") || undefined;
    } catch {
      // Non-request context
    }
  }
  return pathname;
}

async function resolveSessionUncached(req?: NextRequest): Promise<SessionUser | null> {
  const pathname = await resolvePathname(req);
  const isPlatform = !!pathname && PLATFORM_PATH_PATTERN.test(pathname);
  const isBillingPortal = isBillingPortalPath(pathname);

  // Support access applies to ERP institution-portal requests only.
  if (!isPlatform && !isBillingPortal) {
    const supportSession = await resolveSuperAdminSupportSession(req);
    if (supportSession) return supportSession;
  }

  let token: string | undefined;

  if (req) {
    const authHeader = req.headers.get("Authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.substring(7);
    } else {
      if (isBillingPortal) token = req.cookies.get(BILLING_SESSION_COOKIE_NAME)?.value;
      token ||= req.cookies.get(AUTH_COOKIE_NAME)?.value || req.cookies.get("sst_session")?.value;
    }

    if (!token) {
      const rawCookie = req.headers.get("cookie");
      if (rawCookie) {
        const names = isBillingPortal
          ? `${BILLING_SESSION_COOKIE_NAME}|${AUTH_COOKIE_NAME}|sst_session`
          : `${AUTH_COOKIE_NAME}|sst_session`;
        const match = rawCookie.match(new RegExp(`(?:^|; )(?:${names})=([^;]*)`));
        if (match) token = decodeURIComponent(match[1]);
      }
    }
  }

  if (!token && !req) {
    try {
      const cookieStore = await cookies();
      if (isBillingPortal) token = cookieStore.get(BILLING_SESSION_COOKIE_NAME)?.value;
      token ||= cookieStore.get(AUTH_COOKIE_NAME)?.value || cookieStore.get("sst_session")?.value;
    } catch {
      // In non-request contexts
    }
  }

  if (!token) return null;
  const session = await verifyToken(token);
  if (
    session?.institutionId &&
    session.role?.toUpperCase() !== "SUPER_ADMIN" &&
    !(await isInstitutionOperational(session.institutionId))
  ) {
    throw new ForbiddenError("This institution is not currently operational.");
  }
  if (session && session.role === "PARENT" && req) {
    const activeChildHeader = req.headers.get("x-active-child");
    let activeChildCookie = req.cookies.get("erp_active_child")?.value;
    if (!activeChildCookie) {
      const rawCookie = req.headers.get("cookie");
      if (rawCookie) {
        const match = rawCookie.match(/(?:^|; )erp_active_child=([^;]*)/);
        if (match) activeChildCookie = decodeURIComponent(match[1]);
      }
    }
    if (activeChildHeader) {
      session.activeChildId = activeChildHeader;
    } else if (activeChildCookie) {
      session.activeChildId = activeChildCookie;
    }
  }
  return session;
}

export async function getSession(req?: NextRequest): Promise<SessionUser | null> {
  if (!req || typeof req !== "object") {
    return resolveSessionUncached(req);
  }

  const cookieHeader = req.headers?.get("cookie") ?? null;
  const authHeader = req.headers?.get("authorization") ?? null;
  const cached = requestSessionCache.get(req);

  if (
    cached &&
    cached.cookieHeader === cookieHeader &&
    cached.authHeader === authHeader
  ) {
    const resolved = await cached.promise;
    return resolved ? { ...resolved } : null;
  }

  const promise = resolveSessionUncached(req);
  requestSessionCache.set(req, { cookieHeader, authHeader, promise });
  try {
    const resolved = await promise;
    return resolved ? { ...resolved } : null;
  } catch (err) {
    if (requestSessionCache.get(req)?.promise === promise) {
      requestSessionCache.delete(req);
    }
    throw err;
  }
}

export function getAuthErrorStatus(error: unknown): number | null {
  if (error instanceof UnauthorizedError || (error instanceof Error && error.name === "UnauthorizedError")) {
    return 401;
  }
  if (error instanceof ForbiddenError || (error instanceof Error && error.name === "ForbiddenError")) {
    return 403;
  }
  return null;
}

export async function requireAuth(req?: NextRequest): Promise<SessionUser> {
  const session = await getSession(req);
  if (!session) {
    throw new UnauthorizedError("Please log in to continue");
  }

  // Live account status, institution binding, and password revocation verification
  if (session.userId) {
    const userRecord = await db.user.findUnique({
      where: { id: session.userId },
      select: { id: true, isActive: true, status: true, passwordHash: true, institutionId: true, role: true },
    });

    if (!userRecord || !userRecord.isActive || userRecord.status !== "ACTIVE") {
      throw new UnauthorizedError("Account has been deactivated, suspended, or locked.");
    }

    const liveRole = (userRecord.role || session.role || "").toUpperCase();
    let liveInstitutionId = userRecord.institutionId;
    if (liveRole === "STUDENT" && !liveInstitutionId) {
      const student = await db.student.findUnique({
        where: { userId: userRecord.id },
        select: { institutionId: true },
      });
      liveInstitutionId = student?.institutionId ?? null;
    }
    if (
      liveRole === "STUDENT" &&
      (!liveInstitutionId || session.institutionId !== liveInstitutionId)
    ) {
      throw new ForbiddenError("Student session is not bound to its active institution.");
    }
    if (liveRole !== "SUPER_ADMIN" && session.institutionId && liveInstitutionId !== session.institutionId) {
      throw new ForbiddenError("Tenant violation: session institution does not match live user account.");
    }

    // Reject legacy tokens that lack cryptographic password signature
    if (!session.passwordSig) {
      throw new UnauthorizedError("Session has expired or lacks required security signature. Please log in again.");
    }

    // Instant session invalidation: verify JWT password signature against current DB password hash
    const currentSig = computePasswordSignature(userRecord.passwordHash || "");
    if (session.passwordSig !== currentSig) {
      throw new UnauthorizedError("Session has been invalidated due to a password reset or change. Please log in with your current credentials.");
    }

    const sessionValidity = await isSessionActiveAndValid({
      userId: session.userId,
      jti: session.jti ?? null,
      iat: session.iat ?? null,
    });
    if (!sessionValidity.valid) {
      throw new UnauthorizedError("This session has been revoked by an administrator. Please log in again.");
    }
  }

  // Server-side mandatory password change enforcement
  if (session.mustChangePassword) {
    const pathname = req?.nextUrl?.pathname || "";
    const isAllowedAuthRoute =
      pathname.startsWith("/api/auth/change-password") ||
      pathname.startsWith("/api/auth/me") ||
      pathname.startsWith("/api/auth/logout");

    if (!isAllowedAuthRoute) {
      throw new ForbiddenError(
        "Password change required: You must change your temporary password before accessing portal features."
      );
    }
  }

  return session;
}

export async function requireRole(
  req: NextRequest | undefined,
  allowedRoles: string[]
): Promise<SessionUser> {
  const session = await requireAuth(req);
  if (!allowedRoles.includes(session.role)) {
    throw new ForbiddenError(`Access denied: restricted to roles: ${allowedRoles.join(", ")}`);
  }
  return session;
}
