import { ForbiddenError } from "@/lib/auth/errors";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { getRoleLandingRoute, isAdminPortalRole } from "@/lib/security/rbac";
import type { PortalBrandingSnapshot } from "@/components/layout/PortalBrandingProvider";

export type PortalRole = "STUDENT" | "PARENT";

export interface PortalAuthContext {
  userId: string;
  role: PortalRole;
  institutionId: string;
  fullName: string;
  email: string;
  branding: PortalBrandingSnapshot | null;
}

export interface PortalGuardUserRecord {
  id: string;
  email: string | null;
  fullName: string | null;
  role: string | null;
  institutionId: string | null;
  isActive: boolean;
  status: string | null;
  passwordHash: string | null;
  avatarUrl?: string | null;
}

export interface PortalGuardSession {
  userId?: string | null;
  role?: string | null;
  fullName?: string | null;
  email?: string | null;
  institutionName?: string | null;
  passwordSig?: string | null;
  jti?: string;
  iat?: number;
  exp?: number;
}

export interface PortalPageGuardDeps {
  connection: () => Promise<void>;
  getSession: () => Promise<PortalGuardSession | null>;
  findUserById: (userId: string) => Promise<PortalGuardUserRecord | null>;
  findStudentInstitutionByUserId?: (userId: string) => Promise<string | null>;
  computePasswordSignature: (passwordHash: string) => string;
  redirect: (url: string) => never;
  resolveBranding?: (params: {
    userId: string;
    fullName: string;
    email: string;
    role: string;
    institutionId?: string | null;
    fallbackName?: string | null;
    avatarUrl?: string | null;
    jti?: string;
    iat?: number;
    exp?: number;
  }) => Promise<PortalBrandingSnapshot | null>;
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

  if (!dbUser || !dbUser.isActive || dbUser.status !== "ACTIVE") {
    deps.redirect(loginPath);
  }

  const currentSig = deps.computePasswordSignature(dbUser.passwordHash || "");
  if (session.passwordSig !== currentSig) {
    deps.redirect(loginPath);
  }

  const liveRole = (dbUser.role || session.role || "").toUpperCase();
  let institutionId = dbUser.institutionId;
  if (!institutionId && liveRole === "STUDENT" && deps.findStudentInstitutionByUserId) {
    try {
      institutionId = await deps.findStudentInstitutionByUserId(dbUser.id);
    } catch {
      deps.redirect(getPortalLoginPath(requiredRole, "session_unavailable"));
    }
  }
  if (!institutionId) {
    deps.redirect(loginPath);
  }

  const redirectTarget = getPortalRedirectTarget(liveRole, requiredRole);
  if (redirectTarget) {
    deps.redirect(redirectTarget);
  }

  const fullName = dbUser.fullName || session.fullName || "";
  const email = dbUser.email || session.email || "";
  const branding = deps.resolveBranding
    ? await deps.resolveBranding({
        userId: dbUser.id,
        fullName,
        email,
        role: liveRole,
        institutionId,
        fallbackName: session.institutionName,
        avatarUrl: dbUser.avatarUrl ?? null,
        jti: session.jti,
        iat: session.iat,
        exp: session.exp,
      })
    : null;

  return {
    userId: dbUser.id,
    role: requiredRole,
    institutionId,
    fullName,
    email,
    branding,
  };
}

export interface SchoolPortalPageDeps extends PortalPageGuardDeps {
  getInstitutionTypeById?: (institutionId: string) => Promise<string | null>;
}

/**
 * Server-side page guard for School-only Student & Parent routes.
 * Redirects non-school users to their portal dashboard before rendering.
 */
export async function requireSchoolPortalPageWithDeps(
  requiredRole: PortalRole,
  deps: SchoolPortalPageDeps
): Promise<PortalAuthContext> {
  const auth = await verifyPortalPageAccessWithDeps(requiredRole, deps);
  if (!auth) {
    deps.redirect(getPortalLoginPath(requiredRole));
  }

  let resolvedType: string | null | undefined = auth.branding?.institutionType;
  if (!resolvedType && deps.getInstitutionTypeById) {
    try {
      resolvedType = await deps.getInstitutionTypeById(auth.institutionId);
    } catch {
      resolvedType = null;
    }
  }

  if (!isSchoolInstitution(resolvedType)) {
    deps.redirect(requiredRole === "PARENT" ? "/parent/dashboard" : "/student/dashboard");
  }

  return auth;
}

export interface TeacherSchoolPageDeps<TSession extends { institution?: { type?: string | null } | null }> {
  connection: () => Promise<void>;
  getTeacherSession: (slug: string) => Promise<TSession | null>;
  redirect: (url: string) => never;
}

export interface TeacherSchoolPageOptions {
  allowedRoles?: readonly string[];
  blockedForAllRolesInSchool?: boolean;
}

function getTeacherWorkspaceFallbackPath(slug: string, activeRole?: string | null): string {
  if (activeRole === "class_teacher") return `/campus/${slug}/teacher/class-teacher`;
  if (activeRole === "hod") return `/campus/${slug}/teacher/hod`;
  return `/campus/${slug}/teacher`;
}

/**
 * Server-side page guard for School-only Teacher portal routes (/library, /welfare).
 * Redirects non-school teachers to /campus/[slug]/teacher before rendering, and enforces
 * workspace-level restrictions in School institutions (e.g., Library removed, Welfare Class Teacher only).
 */
export async function requireSchoolTeacherPageWithDeps<
  TSession extends { institution?: { type?: string | null } | null; activeRole?: string | null }
>(
  slug: string,
  deps: TeacherSchoolPageDeps<TSession>,
  options?: TeacherSchoolPageOptions
): Promise<TSession> {
  await deps.connection();

  let teacherSession: TSession | null = null;
  try {
    teacherSession = await deps.getTeacherSession(slug);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      deps.redirect("/login?error=institution_inactive");
    }
    throw error;
  }

  if (!teacherSession) {
    deps.redirect(`/login?from=${encodeURIComponent(`/campus/${slug}/teacher`)}&error=unauthorized`);
  }

  if (!isSchoolInstitution(teacherSession.institution?.type)) {
    deps.redirect(`/campus/${slug}/teacher`);
  }

  if (options?.blockedForAllRolesInSchool) {
    deps.redirect(getTeacherWorkspaceFallbackPath(slug, teacherSession.activeRole));
  }

  if (options?.allowedRoles && !options.allowedRoles.includes(teacherSession.activeRole || "teacher")) {
    deps.redirect(getTeacherWorkspaceFallbackPath(slug, teacherSession.activeRole));
  }

  return teacherSession;
}

