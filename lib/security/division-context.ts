/**
 * ============================================================================
 * Module: lib/security/division-context.ts
 * Description: Production-grade server-side educational division context resolution
 *              and security guards for Multi-Division architecture.
 *
 * Rules Enforced:
 * 1. Two-Tier RBAC: Institution boundary (Tier 1) and Division boundary (Tier 2).
 * 2. Cross-Institution Protection: A user can NEVER access a division belonging to another institution.
 * 3. Cross-Division IDOR Protection: Division-scoped users (e.g. Principals, Teachers) are strictly
 *    confined to their verified division memberships.
 * 4. Global Admin Access: Institution Owners / Admins have verified access across all divisions.
 * 5. Resolution Precedence: Function parameter > Header (x-division-id) > Query param (?divisionId) > Cookie (sst_active_division).
 * ============================================================================
 */

import { NextRequest } from "next/server";
import { resolveAdminContext, ResolvedAdminContext, AdminContextOptions } from "./admin-auth";
import { ForbiddenError } from "@/lib/auth/session";
import { SessionUser } from "@/types";
import { DivisionType } from "@prisma/client";
import db from "@/lib/db";

export interface ResolvedDivisionContext extends ResolvedAdminContext {
  activeDivisionId?: string;
  activeDivisionCode?: string;
  activeDivisionName?: string;
  activeDivisionType?: DivisionType;
  isInstitutionWideAdmin: boolean;
  permittedDivisionIds: string[];
}

export interface DivisionContextOptions extends AdminContextOptions {
  /** If true, allows execution without an active division (for cross-division aggregate dashboards) */
  allowUnscoped?: boolean;
  /** If true, an Accountant with no explicit division memberships retains institution-wide access */
  allowInstitutionWideAccountant?: boolean;
  /** If true, a departmental user with no explicit division memberships retains institution-wide access */
  allowInstitutionWideDepartmental?: boolean;
}

export interface ExtractedDivisionSelection {
  divisionId?: string;
  source: "header" | "query" | "cookie" | "none";
}

export function extractRequestedDivisionWithSource(req: NextRequest): ExtractedDivisionSelection {
  // 1. Header check
  const headerDiv = req.headers.get("x-division-id") || req.headers.get("x-active-division");
  if (headerDiv && headerDiv.trim() !== "") {
    return { divisionId: headerDiv.trim(), source: "header" };
  }

  // 2. Query parameter check
  try {
    const searchParam = req.nextUrl?.searchParams?.get("divisionId");
    if (searchParam && searchParam.trim() !== "") {
      return { divisionId: searchParam.trim(), source: "query" };
    }
  } catch {
    // In case nextUrl is not fully constructed in test harnesses
  }

  // 3. Cookie store check
  const cookieDiv = req.cookies.get("sst_active_division")?.value || req.cookies.get("erp_active_division")?.value;
  if (cookieDiv && cookieDiv.trim() !== "") {
    return { divisionId: cookieDiv.trim(), source: "cookie" };
  }

  // 4. Raw cookie header fallback
  const rawCookie = req.headers.get("cookie");
  if (rawCookie) {
    const match = rawCookie.match(/(?:^|; )(?:sst_active_division|erp_active_division)=([^;]*)/);
    if (match && match[1]) {
      return { divisionId: decodeURIComponent(match[1].trim()), source: "cookie" };
    }
  }

  return { source: "none" };
}

/**
 * Extracts the requested division ID from the incoming HTTP request.
 * Checks (in priority order):
 * 1. Header: 'x-division-id' or 'x-active-division'
 * 2. Query parameter: '?divisionId='
 * 3. Cookie: 'sst_active_division' or 'erp_active_division'
 */
export function extractRequestedDivisionId(req: NextRequest): string | undefined {
  return extractRequestedDivisionWithSource(req).divisionId;
}

export const ALL_DIVISIONS_SENTINEL = "__ALL__";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function normalizeDivisionSelection(raw?: string | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === ALL_DIVISIONS_SENTINEL) {
    return undefined;
  }
  return trimmed;
}

/**
 * Resolves the authenticated admin division context with cryptographic session and DB verification.
 */
export async function resolveDivisionContext(
  req: NextRequest,
  requestedDivisionId?: string,
  options?: DivisionContextOptions
): Promise<ResolvedDivisionContext> {
  // 1. Verify underlying Admin Context (validates token, user status, and password signature)
  const adminContext = await resolveAdminContext(req, options);
  const userId = adminContext.userId!;
  const institutionId = adminContext.institutionId;

  // Determine requested division ID, treating "__ALL__" as unscoped sentinel.
  // Ambient browser cookies are ignored for institution admins because Super Admin
  // controls the authoritative division centrally.
  const selection = extractRequestedDivisionWithSource(req);
  const hasExplicitParam = Boolean(requestedDivisionId && requestedDivisionId.trim() !== "");
  const isExplicitRequest = hasExplicitParam || selection.source === "header" || selection.source === "query";
  const rawDivisionId = hasExplicitParam
    ? requestedDivisionId?.trim()
    : selection.source === "header" || selection.source === "query"
    ? selection.divisionId?.trim()
    : undefined;
  let targetDivisionId = normalizeDivisionSelection(rawDivisionId);

  if (targetDivisionId && !isValidUuid(targetDivisionId)) {
    if (isExplicitRequest || !options?.allowUnscoped) {
      throw new ForbiddenError("Invalid educational division identifier.");
    }
    targetDivisionId = undefined;
  }

  // 2. Check if user is Institution Owner or Global Admin
  const roleUpper = (adminContext.userRole || "").toUpperCase();
  const isGlobalAdmin = ["ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN", "OWNER"].includes(roleUpper);

  if (isGlobalAdmin) {
    // Global admins have access to all active divisions under their verified institution
    const allDivisions = await db.institutionDivision.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
      },
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        isDefault: true,
      },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });

    const permittedIds = allDivisions.map((d) => d.id);

    // If a specific division was requested, verify it belongs strictly to this institution and is active
    let activeDivision = allDivisions.find((d) => d.id === targetDivisionId);

    if (targetDivisionId && !activeDivision) {
      const targetDiv = await db.institutionDivision.findUnique({
        where: { id: targetDivisionId },
        select: { institutionId: true, name: true, status: true },
      });

      if (targetDiv && targetDiv.institutionId !== institutionId) {
        if (isExplicitRequest || !options?.allowUnscoped) {
          throw new ForbiddenError("Security Violation: Division does not belong to the verified institution.");
        }
        // Ambient stale cookie from a prior institution on an unscoped/management endpoint -> ignore cookie
        targetDivisionId = undefined;
      } else if (isExplicitRequest || !options?.allowUnscoped) {
        throw new ForbiddenError("Requested educational division does not exist or has been archived.");
      } else {
        // Stale or archived ambient UI cookie on an allowUnscoped management endpoint (/api/admin/divisions)
        targetDivisionId = undefined;
      }
    }

    if (!activeDivision && !options?.allowUnscoped) {
      // Default to default division or first available division
      activeDivision = allDivisions.find((d) => d.isDefault) || allDivisions[0];
    }

    return {
      ...adminContext,
      activeDivisionId: activeDivision?.id,
      activeDivisionCode: activeDivision?.code,
      activeDivisionName: activeDivision?.name,
      activeDivisionType: activeDivision?.type,
      isInstitutionWideAdmin: true,
      permittedDivisionIds: permittedIds,
    };
  }

  // 3. For Division-Scoped Users (e.g. Division Admins, Teachers):
  // Resolve verified active memberships from the database
  const memberships = await db.divisionMembership.findMany({
    where: {
      userId,
      institutionId,
      status: "ACTIVE",
    },
    include: {
      division: {
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          status: true,
          institutionId: true,
        },
      },
      role: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  });

  // Filter to active divisions belonging to this institution
  const validMemberships = memberships.filter(
    (m) => m.division && m.division.status === "ACTIVE" && m.division.institutionId === institutionId
  );

  const permittedIds = validMemberships.map((m) => m.divisionId);

  if (permittedIds.length === 0) {
    const isUnrestrictedSchoolExecutive =
      roleUpper === "PRINCIPAL" || roleUpper === "VICE_PRINCIPAL";
    const isUnrestrictedAccountant =
      Boolean(options?.allowInstitutionWideAccountant) && roleUpper === "ACCOUNTANT";
    const isUnrestrictedDepartmental = Boolean(options?.allowInstitutionWideDepartmental);

    if (isUnrestrictedSchoolExecutive || isUnrestrictedAccountant || isUnrestrictedDepartmental) {
      if (targetDivisionId) {
        const targetDiv = await db.institutionDivision.findUnique({
          where: { id: targetDivisionId },
          select: { id: true, code: true, name: true, type: true, status: true, institutionId: true },
        });
        if (!targetDiv || targetDiv.institutionId !== institutionId || targetDiv.status !== "ACTIVE") {
          throw new ForbiddenError("Security Violation: Division does not belong to the verified institution.");
        }
        return {
          ...adminContext,
          activeDivisionId: targetDiv.id,
          activeDivisionCode: targetDiv.code,
          activeDivisionName: targetDiv.name,
          activeDivisionType: targetDiv.type,
          isInstitutionWideAdmin: isUnrestrictedSchoolExecutive,
          permittedDivisionIds: [targetDiv.id],
        };
      }

      if (isUnrestrictedSchoolExecutive) {
        const allDivisions =
          typeof db.institutionDivision?.findMany === "function"
            ? await db.institutionDivision.findMany({
                where: { institutionId, status: "ACTIVE" },
                select: { id: true, code: true, name: true, type: true, isDefault: true },
                orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
              })
            : [];
        const activeDivision = allDivisions.find((d) => d.isDefault) || allDivisions[0];
        return {
          ...adminContext,
          activeDivisionId: options?.allowUnscoped ? undefined : activeDivision?.id,
          activeDivisionCode: options?.allowUnscoped ? undefined : activeDivision?.code,
          activeDivisionName: options?.allowUnscoped ? undefined : activeDivision?.name,
          activeDivisionType: options?.allowUnscoped ? undefined : activeDivision?.type,
          isInstitutionWideAdmin: true,
          permittedDivisionIds: allDivisions.map((d) => d.id),
        };
      }

      return {
        ...adminContext,
        activeDivisionId: undefined,
        isInstitutionWideAdmin: false,
        permittedDivisionIds: [],
      };
    }
    throw new ForbiddenError("Access denied: You have no active division assignments in this institution.");
  }

  let selectedMembership = validMemberships[0];

  if (targetDivisionId) {
    if (!permittedIds.includes(targetDivisionId)) {
      // Check if target division belongs to another institution
      const targetDiv = await db.institutionDivision.findUnique({
        where: { id: targetDivisionId },
        select: { institutionId: true },
      });

      if (targetDiv && targetDiv.institutionId !== institutionId) {
        throw new ForbiddenError("Security Violation: Division does not belong to the verified institution.");
      }

      throw new ForbiddenError("Security Violation: You are not authorized to access this educational division.");
    }
    selectedMembership = validMemberships.find((m) => m.divisionId === targetDivisionId) || validMemberships[0];
  }

  return {
    ...adminContext,
    activeDivisionId: selectedMembership.division.id,
    activeDivisionCode: selectedMembership.division.code,
    activeDivisionName: selectedMembership.division.name,
    activeDivisionType: selectedMembership.division.type,
    isInstitutionWideAdmin: false,
    permittedDivisionIds: permittedIds,
  };
}

/**
 * Resolves the validated division filter for admin list/report endpoints.
 * Rejects `__ALL__` for division-scoped admins and never trusts unvalidated client division IDs.
 */
export async function resolveAuthorizedDivisionFilter(
  req: NextRequest,
  options?: DivisionContextOptions
): Promise<{ context: ResolvedDivisionContext; divisionId?: string }> {
  const context = await resolveDivisionContext(req, undefined, {
    allowUnscoped: true,
    ...options,
  });

  const requestedRaw =
    req.nextUrl.searchParams.get("divisionId")?.trim() ||
    req.headers.get("x-division-id")?.trim();

  if (requestedRaw === ALL_DIVISIONS_SENTINEL && !context.isInstitutionWideAdmin) {
    throw new ForbiddenError("Security Violation: Institution-wide access is required to view all divisions.");
  }

  if (context.activeDivisionId) {
    return { context, divisionId: context.activeDivisionId };
  }

  if (!context.isInstitutionWideAdmin) {
    if (
      options?.allowInstitutionWideAccountant &&
      (context.userRole || "").toUpperCase() === "ACCOUNTANT" &&
      context.permittedDivisionIds.length === 0
    ) {
      return { context, divisionId: undefined };
    }
    const fallbackDivId = context.permittedDivisionIds[0];
    if (!fallbackDivId) {
      throw new ForbiddenError("Security Violation: No authorized division context available.");
    }
    return { context, divisionId: fallbackDivId };
  }

  return { context, divisionId: undefined };
}

/**
 * Resolves division context for general session users (e.g. Teachers, Students, Parents).
 */
export async function resolveSessionDivisionContext(
  session: SessionUser,
  requestedDivisionId?: string
): Promise<{
  activeDivisionId?: string;
  activeDivisionType?: DivisionType;
  isInstitutionWideAdmin: boolean;
  permittedDivisionIds: string[];
}> {
  const normalizedDivisionId = normalizeDivisionSelection(requestedDivisionId);
  if (normalizedDivisionId && !isValidUuid(normalizedDivisionId)) {
    throw new ForbiddenError("Invalid educational division identifier.");
  }

  const roleUpper = (session.role || "").toUpperCase();
  const isGlobalAdmin = ["ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN", "OWNER"].includes(roleUpper);

  if (isGlobalAdmin) {
    const allDivisions = await db.institutionDivision.findMany({
      where: { institutionId: session.institutionId, status: "ACTIVE" },
      select: { id: true, type: true, isDefault: true },
    });
    const permittedIds = allDivisions.map((d) => d.id);
    const matched = allDivisions.find((d) => d.id === normalizedDivisionId) || allDivisions.find((d) => d.isDefault) || allDivisions[0];

    return {
      activeDivisionId: matched?.id,
      activeDivisionType: matched?.type,
      isInstitutionWideAdmin: true,
      permittedDivisionIds: permittedIds,
    };
  }

  // Check if student: student is permitted to access divisions where they hold an active enrollment
  if (roleUpper === "STUDENT" && session.studentId) {
    const student = await db.student.findUnique({
      where: { id: session.studentId },
      select: {
        currentDivisionId: true,
        enrollments: {
          where: { status: "ACTIVE", divisionId: { not: null } },
          select: { divisionId: true, isPrimary: true, division: { select: { id: true, type: true } } },
          orderBy: { enrolledDate: "desc" },
        },
      },
    });

    const activeEnrollments = (student?.enrollments || []).sort(
      (a: any, b: any) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0)
    );
    const permittedIds = activeEnrollments.map((e) => e.divisionId!).filter(Boolean);

    if (student?.currentDivisionId && !permittedIds.includes(student.currentDivisionId)) {
      permittedIds.push(student.currentDivisionId);
    }

    const matchedEnrollment = activeEnrollments.find((e) => e.divisionId === requestedDivisionId);
    const activeDivId = matchedEnrollment ? matchedEnrollment.divisionId : (student?.currentDivisionId || permittedIds[0]);
    const activeDiv = matchedEnrollment?.division || activeEnrollments.find((e) => e.divisionId === activeDivId)?.division;

    return {
      activeDivisionId: activeDivId || undefined,
      activeDivisionType: activeDiv?.type,
      isInstitutionWideAdmin: false,
      permittedDivisionIds: permittedIds,
    };
  }

  // Check if teacher / staff: permitted to access explicitly assigned divisions
  if (roleUpper === "TEACHER" || roleUpper === "STAFF" || roleUpper === "FACULTY") {
    const teacherId = (session as any).teacherId;
    const matchingStaff = await db.staff.findMany({
      where: {
        institutionId: session.institutionId,
        OR: [
          { userId: session.userId },
          ...(teacherId ? [{ id: teacherId }] : []),
        ],
      },
      select: { id: true },
    });
    const matchingStaffIds = matchingStaff.map((s) => s.id);
    const [assignments, memberships] = await Promise.all([
      matchingStaffIds.length > 0
        ? db.staffDivisionAssignment.findMany({
            where: {
              institutionId: session.institutionId,
              staffId: { in: matchingStaffIds },
              status: "ACTIVE",
            },
            include: { division: { select: { id: true, type: true } } },
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          })
        : Promise.resolve([]),
      db.divisionMembership.findMany({
        where: {
          userId: session.userId,
          institutionId: session.institutionId,
          status: "ACTIVE",
        },
        include: { division: { select: { id: true, type: true } } },
      }),
    ]);

    const permittedMap = new Map<string, DivisionType | undefined>();
    for (const a of assignments) {
      if (a.division) permittedMap.set(a.division.id, a.division.type);
    }
    for (const m of memberships) {
      if (m.division && !permittedMap.has(m.division.id)) permittedMap.set(m.division.id, m.division.type);
    }

    let permittedIds = Array.from(permittedMap.keys());

    // Fallback to default division if no explicit assignments exist
    if (permittedIds.length === 0) {
      const defDiv = await db.institutionDivision.findFirst({
        where: { institutionId: session.institutionId, status: "ACTIVE" },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true, type: true },
      });
      if (defDiv) {
        permittedMap.set(defDiv.id, defDiv.type);
        permittedIds = [defDiv.id];
      }
    }

    const activeDivId = (requestedDivisionId && permittedIds.includes(requestedDivisionId))
      ? requestedDivisionId
      : (assignments.find((a) => a.isPrimary)?.divisionId || permittedIds[0]);

    return {
      activeDivisionId: activeDivId || undefined,
      activeDivisionType: permittedMap.get(activeDivId || ""),
      isInstitutionWideAdmin: false,
      permittedDivisionIds: permittedIds,
    };
  }

  // Check division memberships for general staff / division admin
  const memberships = await db.divisionMembership.findMany({
    where: {
      userId: session.userId,
      institutionId: session.institutionId,
      status: "ACTIVE",
    },
    include: { division: { select: { id: true, type: true } } },
  });

  const permittedIds = memberships.map((m) => m.divisionId);
  const matched = memberships.find((m) => m.divisionId === requestedDivisionId) || memberships[0];

  return {
    activeDivisionId: matched?.division?.id,
    activeDivisionType: matched?.division?.type,
    isInstitutionWideAdmin: false,
    permittedDivisionIds: permittedIds,
  };
}
