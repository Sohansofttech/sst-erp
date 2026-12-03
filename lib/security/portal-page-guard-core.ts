import { ForbiddenError } from "@/lib/auth/errors";
import { getRoleLandingRoute, isAdminPortalRole } from "@/lib/security/rbac";

export type PortalRole = "STUDENT" | "PARENT";

export interface PortalAuthContext {
  userId: string;
  role: PortalRole;
  institutionId: string;
  fullName: string;
  email: string;
}

export interface PortalGuardUserRecord {
  id: string;
  email: string | null;
  fullName: string | null;
  role: string | null;
  institutionId: string | null;
  isActive: boolean;
  status: string;
  passwordHash: string | null;
}

export interface PortalGuardSession {
  userId?: string | null;
  role?: string | null;
  fullName?: string | null;
  email?: string | null;
  passwordSig?: string | null;
}

export interface PortalPageGuardDeps {
  connection: () => Promise<void>;
  getSession: () => Promise<PortalGuardSession | null>;
  findUserById: (userId: string) => Promise<PortalGuardUserRecord | null>;
  computePasswordSignature: (passwordHash: string) => string;
  redirect: (url: string) => never;
}

export function getPortalLoginPath(requiredRole: PortalRole, errorCode?: string): string {
  const params = new URLSearchParams();
  if (requiredRole === "STUDENT") {
    params.set("role", "student");
  }
  if (errorCode) {
    params.set("error", errorCode);
  }
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}

/**
 * Pure redirect-target resolver for Student and Parent portal pages.
 * Returns null if the live role matches requiredRole, or a safe redirect path otherwise.
 */
export function getPortalRedirectTarget(
  role: string | null | undefined,
  requiredRole: PortalRole
): string | null {
  const roleUpper = (role || "").toUpperCase();
  if (!roleUpper) {
    return getPortalLoginPath(requiredRole);
  }
  if (roleUpper === requiredRole) {
    return null;
  }
  if (roleUpper === "STUDENT") {
    return "/student/dashboard";
  }
  if (roleUpper === "PARENT") {
    return "/parent/dashboard";
  }
  if (roleUpper === "TEACHER") {
    return "/dashboard";
  }
  if (isAdminPortalRole(roleUpper)) {
    return getRoleLandingRoute(roleUpper);
  }
  return "/login?error=forbidden";
}

/**
 * Testable implementation of verifyPortalPageAccess with injectable dependencies.
 * Catches ForbiddenError (inactive institution) and unexpected session/DB errors
 * so Server Component rendering redirects safely instead of throwing React #441.
 */
export async function verifyPortalPageAccessWithDeps(
  requiredRole: PortalRole,
  deps: PortalPageGuardDeps
): Promise<PortalAuthContext | null> {
  await deps.connection();

  const loginPath = getPortalLoginPath(requiredRole);

  let session: PortalGuardSession | null = null;
  try {
    session = await deps.getSession();
  } catch (error) {
    if (error instanceof ForbiddenError) {
      deps.redirect(getPortalLoginPath(requiredRole, "institution_inactive"));
    }
    console.error(
      "[PortalPageGuard] Session verification failed:",
      error instanceof Error ? error.message : String(error)
    );
    deps.redirect(getPortalLoginPath(requiredRole, "session_unavailable"));
  }

  if (!session || !session.userId || !session.passwordSig) {
    deps.redirect(loginPath);
  }

  let dbUser: PortalGuardUserRecord | null = null;
  try {
    dbUser = await deps.findUserById(session.userId);
  } catch (error) {
    console.error(
      "[PortalPageGuard] User lookup failed:",
      error instanceof Error ? error.message : String(error)
    );
    deps.redirect(getPortalLoginPath(requiredRole, "session_unavailable"));
  }

  if (!dbUser || !dbUser.isActive || dbUser.status !== "ACTIVE" || !dbUser.institutionId) {
    deps.redirect(loginPath);
  }

  const currentSig = deps.computePasswordSignature(dbUser.passwordHash || "");
  if (session.passwordSig !== currentSig) {
    deps.redirect(loginPath);
  }

  const liveRole = (dbUser.role || session.role || "").toUpperCase();
  const redirectTarget = getPortalRedirectTarget(liveRole, requiredRole);
  if (redirectTarget) {
    deps.redirect(redirectTarget);
  }

  return {
    userId: dbUser.id,
    role: requiredRole,
    institutionId: dbUser.institutionId,
    fullName: dbUser.fullName || session.fullName || "",
    email: dbUser.email || session.email || "",
  };
}
