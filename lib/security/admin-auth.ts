import { NextRequest, NextResponse } from "next/server";
import { getSession, requireRole, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { computePasswordSignature } from "@/lib/auth/jwt";
import { assertInstitutionAdminMembership } from "@/lib/security/institution-admin";
import db from "@/lib/db";
import { prisma as platformDb } from "@/lib/super-admin/prisma";
import { getPortalAccessIssue } from "@/lib/super-admin/portal-access-message";
import { assertActiveSubscription, SubscriptionExpiredError } from "./subscription-guard";
import {
  filterPermissionsForInstitutionType,
  hasPermission,
  isAdminPortalRole,
  isAdminRouteRoleAllowed,
  isFullAdminRole,
  isRoleAllowedForInstitutionType,
} from "./rbac";
import { getInstitutionTypeById } from "./school-gate";
import {
  isFeatureEnabled,
  normalizeInstitutionType,
  resolvePortalKindFromConfig,
  type InstitutionTypeKey,
  type PortalFeature,
} from "@/lib/institution-type-config";
import { getDefaultInstitutionDivisionSummary } from "@/lib/super-admin/institution-division";
import { resolveUserPermissionsFromDb } from "./rbac-server";
import { isTemporaryPasswordActive } from "@/lib/services/credential-management.service";
import { isInternalDatabaseError } from "@/lib/api/response";

export interface ResolvedAdminContext {
  institutionId: string;
  institutionName?: string;
  institutionType?: InstitutionTypeKey;
  defaultDivisionId?: string;
  defaultDivisionCode?: string;
  defaultDivisionName?: string;
  defaultDivisionType?: string;
  userId?: string;
  actorDisplayName?: string | null;
  userRole: string;
  assignedRoles?: string[];
  permissions?: string[];
  isDevFallback: boolean;
}

const UUID_LIKE_NAME_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeServerDisplayName(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase() === "admin") continue;
    if (UUID_LIKE_NAME_RE.test(trimmed)) continue;
    return trimmed.slice(0, 120);
  }
  return null;
}

export interface AdminContextOptions {
  /** If true, explicitly bypasses active subscription requirement even on mutations */
  allowExpired?: boolean;
  /** Explicit override to enforce active subscription */
  enforceSubscription?: boolean;
  /** Explicit roles permitted to access this route (in addition to full admins) */
  allowedRoles?: string[];
  /** Explicit permission code required for departmental staff */
  requiredPermission?: string;
  /** When set, restricts access strictly to SCHOOL / Montessori institutions (HTTP 403 otherwise) */
  requireSchool?: boolean | string;
  /** When set, enforces that the given portal feature is enabled for the resolved institution type */
  requiredFeature?: PortalFeature;
}

export async function resolveAdminContext(
  req: NextRequest,
  options?: AdminContextOptions
): Promise<ResolvedAdminContext> {
  const session = await getSession(req);

  if (!session) {
    throw new UnauthorizedError("Authentication required. Please log in to access Institution Admin.");
  }

  const roleUpper = (session.role || "").toUpperCase();
  if (!isAdminPortalRole(roleUpper)) {
    throw new ForbiddenError("Forbidden: Account does not have Institution Admin or Departmental Staff privileges.");
  }

  // Reject legacy or malformed tokens without password signature before querying DB
  if (!session.passwordSig) {
    throw new UnauthorizedError("Session has expired or lacks required security signature. Please log in again.");
  }

  if (!session.userId) {
    throw new UnauthorizedError("Session is missing a user identity. Please log in again.");
  }

  if (session.supportSessionId && session.supportInstitutionId) {
    const supportInstitution = await platformDb.platformInstitution.findUnique({
      where: { id: session.supportInstitutionId },
      select: { id: true, name: true, type: true, status: true, archivedAt: true },
    });
    if (!supportInstitution || getPortalAccessIssue(supportInstitution)) {
      throw new ForbiddenError("Super Admin support access is no longer valid.");
    }

    const baseSupportKind = normalizeInstitutionType(supportInstitution.type);
    const supportDefaultDivision = await getDefaultInstitutionDivisionSummary(supportInstitution.id);
    const supportKind = resolvePortalKindFromConfig(baseSupportKind, supportDefaultDivision?.type);
    if (options?.requireSchool && supportKind !== "SCHOOL") {
      const label = typeof options.requireSchool === "string" ? options.requireSchool : "This School ERP feature";
      throw new ForbiddenError(
        `Forbidden: ${label} is only available for School / Montessori institutions.`
      );
    }
    if (options?.requiredFeature && !isFeatureEnabled(supportKind, options.requiredFeature)) {
      throw new ForbiddenError(
        `Forbidden: The ${options.requiredFeature} module is not enabled for ${supportKind} institutions.`
      );
    }

    const resolvedContext: ResolvedAdminContext = {
      institutionId: supportInstitution.id,
      institutionName: supportInstitution.name,
      institutionType: supportKind,
      defaultDivisionId: supportDefaultDivision?.id,
      defaultDivisionCode: supportDefaultDivision?.code,
      defaultDivisionName: supportDefaultDivision?.name,
      defaultDivisionType: supportDefaultDivision?.type,
      userId: session.userId,
      actorDisplayName: sanitizeServerDisplayName(session.fullName, session.name),
      userRole: "ADMIN",
      assignedRoles: ["INSTITUTION_ADMIN"],
      permissions: ["ADMIN_ALL"],
      isDevFallback: false,
    };

    if (shouldEnforceActiveSubscription(req, options)) {
      await assertActiveSubscription(resolvedContext.institutionId, resolvedContext.userRole);
    }
    return resolvedContext;
  }

  // Live account verification and password revocation verification
  const dbUser = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      name: true,
      isActive: true,
      status: true,
      passwordHash: true,
      institutionId: true,
      role: true,
      platformRole: true,
    },
  });

  if (!dbUser || !dbUser.isActive || dbUser.status !== "ACTIVE") {
    throw new UnauthorizedError("Account has been deactivated, suspended, or locked.");
  }

  const currentSig = computePasswordSignature(dbUser.passwordHash || "");
  if (session.passwordSig !== currentSig) {
    throw new UnauthorizedError("Session has been invalidated due to a password reset or change. Please log in with your current credentials.");
  }

  const dbRole = (dbUser.role || "").toUpperCase();
  if (roleUpper === "SUPER_ADMIN") {
    if (dbRole !== "SUPER_ADMIN" && dbUser.platformRole !== "SUPER_ADMIN") {
      throw new ForbiddenError("Access denied: Account is no longer authorized as Super Admin.");
    }
  } else if (!isAdminPortalRole(dbRole)) {
    throw new ForbiddenError("Access denied: Institution Admin account is no longer authorized.");
  }

  const liveRoleUpper = ((dbUser?.role || roleUpper) as string).toUpperCase();
  if (!isAdminPortalRole(liveRoleUpper)) {
    throw new ForbiddenError("Forbidden: Account role is no longer authorized for administrative access.");
  }

  // Determine institution boundary
  let institutionId = session.institutionId || dbUser.institutionId || undefined;

  // Super Admin may optionally inspect or operate on behalf of a specific institution
  if (liveRoleUpper === "SUPER_ADMIN") {
    const requested = req.headers.get("x-institution-id") || req.nextUrl.searchParams.get("institutionId");
    if (requested) {
      institutionId = requested;
    }
    if (!institutionId) {
      throw new ForbiddenError("Institution ID is required for Super Admin operational context.");
    }
  } else {
    if (!dbUser.institutionId || session.institutionId !== dbUser.institutionId) {
      throw new ForbiddenError("Forbidden: Administrator has no associated institution.");
    }
    institutionId = dbUser.institutionId;

    // For standard ADMIN and departmental staff, tenant is strictly bound to live account (anti-spoofing)
    const headerInstId = req.headers.get("x-institution-id")?.trim();
    const queryInstId = req.nextUrl?.searchParams?.get("institutionId")?.trim();
    if ((headerInstId && headerInstId !== institutionId) || (queryInstId && queryInstId !== institutionId)) {
      throw new ForbiddenError("Tenant violation: Cross-institution administrative access is forbidden.");
    }

    if (!institutionId) {
      throw new ForbiddenError("Forbidden: Account has no associated institution.");
    }
  }

  const pathname = req.nextUrl?.pathname || "";
  const isPasswordExemptPath =
    pathname.startsWith("/api/auth/change-password") ||
    pathname.startsWith("/api/auth/me") ||
    pathname.startsWith("/api/auth/logout");

  const mustChangePwd =
    session.mustChangePassword && !isPasswordExemptPath
      ? (session.userId ? await isTemporaryPasswordActive(session.userId) : true)
      : false;
  if (mustChangePwd) {
    throw new ForbiddenError(
      "Password change required: You must change your temporary password before accessing admin features."
    );
  }

  if (liveRoleUpper !== "SUPER_ADMIN" && isFullAdminRole(liveRoleUpper)) {
    await assertInstitutionAdminMembership(
      { email: dbUser.email || session.email, userInstitutionId: dbUser.institutionId },
      institutionId
    );
  }

  const permissionsValue = await resolveUserPermissionsFromDb(
    session.userId,
    institutionId,
    liveRoleUpper
  );

  const defaultDivision = await getDefaultInstitutionDivisionSummary(institutionId);
  let baseInstitutionType: InstitutionTypeKey = "COLLEGE";
  try {
    baseInstitutionType = await getInstitutionTypeById(institutionId);
  } catch {
    baseInstitutionType = "COLLEGE";
  }
  const institutionType: InstitutionTypeKey = resolvePortalKindFromConfig(
    baseInstitutionType,
    defaultDivision?.type
  );

  if (!isRoleAllowedForInstitutionType(liveRoleUpper, institutionType)) {
    throw new ForbiddenError(
      "Forbidden: This role is only available for School / Montessori institutions."
    );
  }

  if (options?.requireSchool && institutionType !== "SCHOOL") {
    const label = typeof options.requireSchool === "string" ? options.requireSchool : "This School ERP feature";
    throw new ForbiddenError(
      `Forbidden: ${label} is only available for School / Montessori institutions.`
    );
  }

  if (options?.requiredFeature && !isFeatureEnabled(institutionType, options.requiredFeature)) {
    throw new ForbiddenError(
      `Forbidden: The ${options.requiredFeature} module is not enabled for ${institutionType} institutions.`
    );
  }

  const { assignedRoles, permissions: rawPermissions } = permissionsValue;
  const permissions = isFullAdminRole(liveRoleUpper)
    ? rawPermissions
    : filterPermissionsForInstitutionType(rawPermissions, institutionType);

  // Departmental RBAC enforcement: full admins pass; departmental roles require explicit permission or role match
  if (!isFullAdminRole(liveRoleUpper)) {
    const roleAllowed = isAdminRouteRoleAllowed(liveRoleUpper, assignedRoles, options?.allowedRoles);
    const permAllowed = options?.requiredPermission
      ? hasPermission(permissions, options.requiredPermission, liveRoleUpper)
      : false;

    if (!roleAllowed && !permAllowed) {
      throw new ForbiddenError(
        "Forbidden: Your departmental role does not have permission to access this resource."
      );
    }
  }

  if (shouldEnforceActiveSubscription(req, options)) {
    await assertActiveSubscription(institutionId, liveRoleUpper);
  }

  const resolvedContext: ResolvedAdminContext = {
    institutionId,
    institutionName: session.institutionName,
    institutionType,
    defaultDivisionId: defaultDivision?.id,
    defaultDivisionCode: defaultDivision?.code,
    defaultDivisionName: defaultDivision?.name,
    defaultDivisionType: defaultDivision?.type,
    userId: session.userId,
    actorDisplayName: sanitizeServerDisplayName(
      dbUser.fullName,
      dbUser.name,
      session.fullName
    ),
    userRole: liveRoleUpper,
    assignedRoles,
    permissions,
    isDevFallback: false,
  };

  return resolvedContext;
}

function shouldEnforceActiveSubscription(
  req: NextRequest,
  options?: AdminContextOptions
): boolean {
  if (options?.allowExpired) return false;
  if (options?.enforceSubscription) return true;

  const method = req.method?.toUpperCase() || "GET";
  const isMutation = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  if (!isMutation) return false;

  const pathname = req.nextUrl?.pathname || "";
  const isExemptPath =
    pathname.startsWith("/api/admin/subscription") ||
    pathname.startsWith("/api/subscription") ||
    pathname.startsWith("/api/admin/support") ||
    pathname.startsWith("/api/admin/settings/theme") ||
    pathname.startsWith("/api/auth/");

  return !isExemptPath;
}

/**
 * Resolves admin context and verifies active subscription / trial status.
 * Throws SubscriptionExpiredError (HTTP 402) if 14-day trial has elapsed.
 * Super Admin is always exempt.
 */
export async function requireActiveSubscription(
  req: NextRequest,
  options?: AdminContextOptions
): Promise<ResolvedAdminContext> {
  return await resolveAdminContext(req, { ...options, enforceSubscription: true });
}

export async function requireInstitutionAdminSession(req?: NextRequest) {
  const session = await requireRole(req, ["ADMIN", "INSTITUTION_ADMIN"]);
  if (!session.userId || !session.institutionId) {
    throw new ForbiddenError("Access denied: Institution Admin account is not linked to an institution.");
  }

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { email: true, institutionId: true, role: true },
  });
  if (!user || (user.role !== "ADMIN" && user.role !== "INSTITUTION_ADMIN")) {
    throw new ForbiddenError("Access denied: Institution Admin account is no longer authorized.");
  }

  await assertInstitutionAdminMembership(
    { email: user.email, userInstitutionId: user.institutionId },
    session.institutionId,
  );
  return session;
}

export function handleAdminApiError(error: any) {
  if (error?.digest?.startsWith("NEXT_")) {
    throw error;
  }
  console.error("Admin API error:", error?.message || error);

  let status = error?.statusCode || error?.status || 500;
  const msg = error?.message || "";

  if (
    error instanceof SubscriptionExpiredError ||
    error?.name === "SubscriptionExpiredError" ||
    error?.code === "SUBSCRIPTION_EXPIRED" ||
    msg.includes("free trial has expired")
  ) {
    return NextResponse.json(
      {
        success: false,
        error: msg,
        code: "SUBSCRIPTION_EXPIRED",
        upgradeUrl: "/subscription",
      },
      { status: 402 }
    );
  }

  if (!error?.statusCode && !error?.status) {
    if (
      error instanceof UnauthorizedError ||
      error?.name === "UnauthorizedError" ||
      msg.includes("Authentication required") ||
      msg.includes("Unauthorized")
    ) {
      status = 401;
    } else if (
      error instanceof ForbiddenError ||
      error?.name === "ForbiddenError" ||
      msg.includes("Forbidden") ||
      msg.includes("Access denied")
    ) {
      status = 403;
    } else if (
      error?.name === "ValidationError" ||
      msg.includes("already") ||
      msg.includes("Invalid") ||
      msg.includes("exceeds") ||
      msg.includes("occupied") ||
      msg.includes("required") ||
      msg.includes("not found") ||
      msg.includes("greater") ||
      msg.includes("must be") ||
      msg.includes("Cannot") ||
      msg.includes("Only PENDING")
    ) {
      status = 400;
    }
  }

  const isDbError = isInternalDatabaseError(error);
  const responseStatus = isDbError
    ? status === 503
      ? 503
      : 500
    : status === 503
      ? 503
      : status >= 500
        ? 500
        : status;
  const clientErrorMsg =
    responseStatus >= 500 && responseStatus !== 503
      ? "An unexpected error occurred in Institution Admin portal."
      : responseStatus === 503
        ? isDbError
          ? "This feature is temporarily unavailable while database setup completes."
          : msg || "Service temporarily unavailable."
        : msg || "An unexpected error occurred in Institution Admin portal.";
  const errorCode =
    typeof error?.code === "string" && (responseStatus < 500 || responseStatus === 503)
      ? error.code
      : undefined;

  return NextResponse.json(
    {
      success: false,
      error: clientErrorMsg,
      ...(errorCode ? { code: errorCode } : {}),
    },
    { status: responseStatus }
  );
}
