import { NextRequest } from "next/server";
import { SessionUser } from "@/types";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/errors";
import { computePasswordSignature } from "@/lib/auth/jwt";
import db from "@/lib/db";

const SECURITY_ROLES = new Set(["SECURITY_GUARD", "SECURITY_SUPERVISOR"]);

export interface ResolvedSecurityContext {
  institutionId: string;
  institutionName?: string;
  userId: string;
  userRole: string;
}

export interface SecurityApiGuardDeps {
  getSession: (req: NextRequest) => Promise<SessionUser | null>;
  findUserById: (userId: string) => Promise<{
    id: string;
    email: string | null;
    isActive: boolean;
    status: string | null;
    passwordHash: string | null;
    institutionId: string | null;
    role: string | null;
  } | null>;
  computePasswordSignature: (passwordHash: string) => string;
}

/**
 * Testable implementation of resolveSecurityContext with injectable dependencies.
 * Mirrors requireAuth / resolveAdminContext patterns but restricts access
 * to SECURITY_GUARD and SECURITY_SUPERVISOR roles only.
 *
 * Does NOT reuse resolveAdminContext because security roles are
 * intentionally excluded from Institution Admin access.
 *
 * Guarantees:
 * - Only SECURITY_GUARD and SECURITY_SUPERVISOR may pass.
 * - Session must be live, signed, and not revoked (password signature match).
 * - Account must be ACTIVE in the database.
 * - Institution context must exist and match the live account (tenant isolation).
 */
export async function resolveSecurityContextWithDeps(
  req: NextRequest,
  deps: SecurityApiGuardDeps
): Promise<ResolvedSecurityContext> {
  const session = await deps.getSession(req);

  if (!session) {
    throw new UnauthorizedError("Authentication required. Please log in to access the Security Portal.");
  }

  const roleUpper = (session.role || "").toUpperCase();
  if (!SECURITY_ROLES.has(roleUpper)) {
    throw new ForbiddenError("Forbidden: Account does not have Security Portal privileges.");
  }

  // Reject legacy or malformed tokens without password signature
  if (!session.passwordSig) {
    throw new UnauthorizedError("Session has expired or lacks required security signature. Please log in again.");
  }

  if (!session.userId) {
    throw new UnauthorizedError("Session is missing a user identity. Please log in again.");
  }

  // Live account verification and password revocation verification
  const dbUser = await deps.findUserById(session.userId);

  if (!dbUser || !dbUser.isActive || dbUser.status !== "ACTIVE") {
    throw new UnauthorizedError("Account has been deactivated, suspended, or locked.");
  }

  const currentSig = deps.computePasswordSignature(dbUser.passwordHash || "");
  if (session.passwordSig !== currentSig) {
    throw new UnauthorizedError("Session has been invalidated due to a password reset or change. Please log in with your current credentials.");
  }

  const liveRoleUpper = (dbUser.role || "").toUpperCase();
  if (!SECURITY_ROLES.has(liveRoleUpper)) {
    throw new ForbiddenError("Access denied: Security account is no longer authorized.");
  }

  // Strict institution binding and tenant isolation
  const sessionInstId = typeof session.institutionId === "string" ? session.institutionId : "";
  const dbInstId = typeof dbUser.institutionId === "string" ? dbUser.institutionId : "";
  if (!sessionInstId || !dbInstId || sessionInstId !== dbInstId) {
    throw new ForbiddenError("Forbidden: Security account has no associated institution.");
  }

  return {
    institutionId: sessionInstId,
    institutionName: typeof session.institutionName === "string" ? session.institutionName : undefined,
    userId: session.userId,
    userRole: liveRoleUpper,
  };
}

/**
 * Server-side API authorization guard for /api/security/* routes.
 * Wraps resolveSecurityContextWithDeps with real session and database dependencies.
 * getSession is imported dynamically to avoid the server-only module chain
 * in non-server-component contexts (e.g., tests).
 */
export async function resolveSecurityContext(
  req: NextRequest
): Promise<ResolvedSecurityContext> {
  const { getSession } = await import("@/lib/auth/session");
  return resolveSecurityContextWithDeps(req, {
    getSession: (r) => getSession(r),
    findUserById: (userId) =>
      db.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          isActive: true,
          status: true,
          passwordHash: true,
          institutionId: true,
          role: true,
        },
      }),
    computePasswordSignature,
  });
}

export { SECURITY_ROLES };
