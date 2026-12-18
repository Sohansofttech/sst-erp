import {
  isAdminPathAllowed,
  isSchoolInstitution,
  normalizeInstitutionType,
  type InstitutionTypeKey,
} from "@/lib/institution-type-config";

export const DEPARTMENTAL_ROLES = [
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ADMISSIONS_OFFICER",
  "ACCOUNTANT",
  "HOSTEL_WARDEN",
  "TRANSPORT_OFFICER",
  "LIBRARIAN",
  "INVENTORY_STAFF",
] as const;

export const EXECUTIVE_SCHOOL_ROLES = [
  "PRINCIPAL",
  "VICE_PRINCIPAL",
] as const;

export const SCHOOL_ONLY_ROLES = [
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "LIBRARIAN",
  "INVENTORY_STAFF",
] as const;

export type DepartmentalRole = (typeof DEPARTMENTAL_ROLES)[number];

export const FULL_ADMIN_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "INSTITUTION_ADMIN",
] as const;

export const RESERVED_PRIVILEGED_ROLE_CODES = new Set<string>(FULL_ADMIN_ROLES);

export const BUILT_IN_ROLE_CODES = new Set<string>([
  ...FULL_ADMIN_ROLES,
  ...DEPARTMENTAL_ROLES,
  "SECURITY_GUARD",
  "SECURITY_SUPERVISOR",
]);

export const ADMIN_PORTAL_ROLES = [
  ...FULL_ADMIN_ROLES,
  ...DEPARTMENTAL_ROLES,
] as const;

export const PERMISSIONS = {
  ADMIN_ALL: "admin:all",
  ADMISSIONS_READ: "admissions:read",
  ADMISSIONS_WRITE: "admissions:write",
  ADMISSIONS_APPROVE: "admissions:approve",
  FEES_READ: "fees:read",
  FEES_WRITE: "fees:write",
  FEES_IMPORT: "fees:import",
  FEES_CONCESSION: "fees:concession",
  FEES_REFUND: "fees:refund",
  REPORTS_FINANCE: "reports:finance",
  EXPENSE_READ: "expense:read",
  EXPENSE_WRITE: "expense:write",
  EXPENSE_APPROVE: "expense:approve",
  EXPENSE_PAY: "expense:pay",
  EXPENSE_ARCHIVE: "expense:archive",
  EXPENSE_REPORT: "expense:report",
  HOSTEL_READ: "hostel:read",
  HOSTEL_WRITE: "hostel:write",
  TRANSPORT_READ: "transport:read",
  TRANSPORT_WRITE: "transport:write",
  STUDENTS_READ: "students:read",
  STUDENTS_IMPORT: "students:import",
  STAFF_READ: "staff:read",
  ACADEMICS_READ: "academics:read",
  ACADEMICS_WRITE: "academics:write",
  POLICIES_READ: "policies:read",
  POLICIES_WRITE: "policies:write",
  ATTENDANCE_READ: "attendance:read",
  ATTENDANCE_WRITE: "attendance:write",
  TIMETABLE_READ: "timetable:read",
  TIMETABLE_WRITE: "timetable:write",
  EXAMS_READ: "exams:read",
  EXAMS_WRITE: "exams:write",
  APPROVALS_MANAGE: "approvals:manage",
  REPORTS_ACADEMIC: "reports:academic",
  LIBRARY_READ: "library:read",
  LIBRARY_WRITE: "library:write",
  INVENTORY_READ: "inventory:read",
  INVENTORY_WRITE: "inventory:write",
  WELFARE_READ: "welfare:read",
  WELFARE_WRITE: "welfare:write",
  SECURITY_GATE_READ: "security:gate:read",
  SECURITY_GATE_WRITE: "security:gate:write",
  SECURITY_VISITOR_READ: "security:visitor:read",
  SECURITY_VISITOR_WRITE: "security:visitor:write",
  SECURITY_CAMPUS_READ: "security:campus:read",
} as const;

export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  SUPER_ADMIN: [PERMISSIONS.ADMIN_ALL],
  ADMIN: [PERMISSIONS.ADMIN_ALL],
  INSTITUTION_ADMIN: [PERMISSIONS.ADMIN_ALL],
  PRINCIPAL: [
    PERMISSIONS.ACADEMICS_READ,
    PERMISSIONS.ACADEMICS_WRITE,
    PERMISSIONS.POLICIES_READ,
    PERMISSIONS.POLICIES_WRITE,
    PERMISSIONS.ADMISSIONS_READ,
    PERMISSIONS.ADMISSIONS_APPROVE,
    PERMISSIONS.STUDENTS_READ,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.ATTENDANCE_READ,
    PERMISSIONS.ATTENDANCE_WRITE,
    PERMISSIONS.TIMETABLE_READ,
    PERMISSIONS.TIMETABLE_WRITE,
    PERMISSIONS.EXAMS_READ,
    PERMISSIONS.EXAMS_WRITE,
    PERMISSIONS.APPROVALS_MANAGE,
    PERMISSIONS.REPORTS_ACADEMIC,
    PERMISSIONS.REPORTS_FINANCE,
    PERMISSIONS.FEES_READ,
    PERMISSIONS.FEES_CONCESSION,
    PERMISSIONS.LIBRARY_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.HOSTEL_READ,
    PERMISSIONS.TRANSPORT_READ,
    PERMISSIONS.WELFARE_READ,
    PERMISSIONS.WELFARE_WRITE,
  ],
  VICE_PRINCIPAL: [
    PERMISSIONS.ACADEMICS_READ,
    PERMISSIONS.ACADEMICS_WRITE,
    PERMISSIONS.POLICIES_READ,
    PERMISSIONS.POLICIES_WRITE,
    PERMISSIONS.ADMISSIONS_READ,
    PERMISSIONS.ADMISSIONS_APPROVE,
    PERMISSIONS.STUDENTS_READ,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.ATTENDANCE_READ,
    PERMISSIONS.ATTENDANCE_WRITE,
    PERMISSIONS.TIMETABLE_READ,
    PERMISSIONS.TIMETABLE_WRITE,
    PERMISSIONS.EXAMS_READ,
    PERMISSIONS.EXAMS_WRITE,
    PERMISSIONS.APPROVALS_MANAGE,
    PERMISSIONS.REPORTS_ACADEMIC,
    PERMISSIONS.FEES_READ,
    PERMISSIONS.LIBRARY_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.HOSTEL_READ,
    PERMISSIONS.TRANSPORT_READ,
    PERMISSIONS.WELFARE_READ,
    PERMISSIONS.WELFARE_WRITE,
  ],
  ADMISSIONS_OFFICER: [
    PERMISSIONS.ADMISSIONS_READ,
    PERMISSIONS.ADMISSIONS_WRITE,
    PERMISSIONS.ADMISSIONS_APPROVE,
    PERMISSIONS.STUDENTS_READ,
    PERMISSIONS.STUDENTS_IMPORT,
  ],
  ACCOUNTANT: [
    PERMISSIONS.FEES_READ,
    PERMISSIONS.FEES_WRITE,
    PERMISSIONS.FEES_IMPORT,
    PERMISSIONS.FEES_CONCESSION,
    PERMISSIONS.FEES_REFUND,
    PERMISSIONS.REPORTS_FINANCE,
    PERMISSIONS.EXPENSE_READ,
    PERMISSIONS.EXPENSE_WRITE,
    PERMISSIONS.EXPENSE_APPROVE,
    PERMISSIONS.EXPENSE_PAY,
    PERMISSIONS.EXPENSE_ARCHIVE,
    PERMISSIONS.EXPENSE_REPORT,
    PERMISSIONS.STUDENTS_READ,
  ],
  HOSTEL_WARDEN: [
    PERMISSIONS.HOSTEL_READ,
    PERMISSIONS.HOSTEL_WRITE,
    PERMISSIONS.STUDENTS_READ,
  ],
  TRANSPORT_OFFICER: [
    PERMISSIONS.TRANSPORT_READ,
    PERMISSIONS.TRANSPORT_WRITE,
    PERMISSIONS.STUDENTS_READ,
  ],
  LIBRARIAN: [
    PERMISSIONS.LIBRARY_READ,
    PERMISSIONS.LIBRARY_WRITE,
    PERMISSIONS.STUDENTS_READ,
  ],
  INVENTORY_STAFF: [
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_WRITE,
  ],
  SECURITY_GUARD: [
    PERMISSIONS.SECURITY_GATE_READ,
    PERMISSIONS.SECURITY_VISITOR_READ,
  ],
  SECURITY_SUPERVISOR: [
    PERMISSIONS.SECURITY_GATE_READ,
    PERMISSIONS.SECURITY_GATE_WRITE,
    PERMISSIONS.SECURITY_VISITOR_READ,
    PERMISSIONS.SECURITY_VISITOR_WRITE,
    PERMISSIONS.SECURITY_CAMPUS_READ,
  ],
};

export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Institution Admin",
  INSTITUTION_ADMIN: "Institution Admin",
  PRINCIPAL: "Principal",
  VICE_PRINCIPAL: "Vice Principal",
  ADMISSIONS_OFFICER: "Admissions Officer",
  ACCOUNTANT: "Accountant",
  HOSTEL_WARDEN: "Hostel Warden",
  TRANSPORT_OFFICER: "Transport Officer",
  LIBRARIAN: "Librarian",
  INVENTORY_STAFF: "Inventory Staff",
  TEACHER: "Faculty / Teacher",
  STUDENT: "Student",
  PARENT: "Parent / Guardian",
  SECURITY_GUARD: "Security Guard",
  SECURITY_SUPERVISOR: "Security Supervisor",
};

export function isSchoolExecutiveRole(role?: string | null): boolean {
  const upper = (role || "").toUpperCase();
  return (EXECUTIVE_SCHOOL_ROLES as readonly string[]).includes(upper);
}

export function isSchoolOnlyRole(role?: string | null): boolean {
  const upper = (role || "").toUpperCase();
  return (SCHOOL_ONLY_ROLES as readonly string[]).includes(upper);
}

export function isRoleAllowedForInstitutionType(
  role?: string | null,
  institutionType?: string | InstitutionTypeKey | null
): boolean {
  if (!isSchoolOnlyRole(role)) return true;
  return isSchoolInstitution(institutionType);
}

export const SCHOOL_ONLY_PERMISSIONS: ReadonlySet<string> = new Set<string>([
  PERMISSIONS.STAFF_READ,
  PERMISSIONS.ACADEMICS_READ,
  PERMISSIONS.ACADEMICS_WRITE,
  PERMISSIONS.POLICIES_READ,
  PERMISSIONS.POLICIES_WRITE,
  PERMISSIONS.ATTENDANCE_READ,
  PERMISSIONS.ATTENDANCE_WRITE,
  PERMISSIONS.TIMETABLE_READ,
  PERMISSIONS.TIMETABLE_WRITE,
  PERMISSIONS.EXAMS_READ,
  PERMISSIONS.EXAMS_WRITE,
  PERMISSIONS.APPROVALS_MANAGE,
  PERMISSIONS.REPORTS_ACADEMIC,
  PERMISSIONS.LIBRARY_READ,
  PERMISSIONS.LIBRARY_WRITE,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_WRITE,
  PERMISSIONS.WELFARE_READ,
  PERMISSIONS.WELFARE_WRITE,
]);

export function isSchoolOnlyPermission(code?: string | null): boolean {
  return SCHOOL_ONLY_PERMISSIONS.has(String(code || "").trim().toLowerCase());
}

export function filterPermissionsForInstitutionType(
  permissions: readonly string[] = [],
  institutionType?: string | InstitutionTypeKey | null
): string[] {
  if (isSchoolInstitution(institutionType)) return [...permissions];
  return permissions.filter((p) => !isSchoolOnlyPermission(p));
}

export function isDepartmentalRole(role?: string | null): boolean {
  const upper = (role || "").toUpperCase();
  return (DEPARTMENTAL_ROLES as readonly string[]).includes(upper);
}

export function isFullAdminRole(role?: string | null): boolean {
  const upper = (role || "").toUpperCase();
  return (FULL_ADMIN_ROLES as readonly string[]).includes(upper);
}

export function isAdminPortalRole(role?: string | null): boolean {
  const upper = (role || "").toUpperCase();
  return (ADMIN_PORTAL_ROLES as readonly string[]).includes(upper);
}

export function isAdminRouteRoleAllowed(
  userRole: string,
  assignedRoles: readonly string[],
  allowedRoles?: readonly string[],
): boolean {
  if (isFullAdminRole(userRole)) return true;
  if (!allowedRoles) return false;
  const assigned = new Set(assignedRoles.map((role) => role.toUpperCase()));
  return allowedRoles.some((role) => assigned.has(role.toUpperCase()));
}

export function getRoleLandingRoute(
  role?: string | null,
  institutionType?: string | InstitutionTypeKey | null
): string {
  const upper = (role || "").toUpperCase();
  if (
    institutionType !== undefined &&
    isSchoolOnlyRole(upper) &&
    !isSchoolInstitution(institutionType)
  ) {
    return "/admin";
  }
  switch (upper) {
    case "STUDENT":
      return "/student/dashboard";
    case "PARENT":
    case "GUARDIAN":
      return "/parent";
    case "TEACHER":
      return "/teacher";
    case "ADMISSIONS_OFFICER":
      return "/admin/admissions";
    case "ACCOUNTANT":
      return "/admin/fees";
    case "HOSTEL_WARDEN":
      return "/admin/hostel";
    case "TRANSPORT_OFFICER":
      return "/admin/transport";
    case "LIBRARIAN":
      return "/admin/library";
    case "INVENTORY_STAFF":
      return "/admin/inventory";
    case "PRINCIPAL":
    case "VICE_PRINCIPAL":
      return "/admin";
    case "SECURITY_GUARD":
    case "SECURITY_SUPERVISOR":
      return "/security/dashboard";
    case "SUPER_ADMIN":
      return "/super-admin";
    case "ADMIN":
    case "INSTITUTION_ADMIN":
    default:
      return "/admin";
  }
}

export function getDefaultPermissionsForRole(role?: string | null): string[] {
  const upper = (role || "").toUpperCase();
  return [...(DEFAULT_ROLE_PERMISSIONS[upper] || [])];
}

export interface RoleAssignmentInput {
  roleCode: string;
  explicitPermissions: string[];
}

/**
 * Deterministic, pure permission resolution across primary role and tenant-assigned roles:
 * - Full-admin system roles always retain `admin:all`.
 * - Tenant-defined roles can NEVER grant `admin:all` or escalate to privileged system roles.
 * - If no UserRoleAssignment rows exist, falls back to primary departmental role defaults.
 * - If UserRoleAssignment rows exist, each assigned role with explicit RolePermission rows
 *   uses ONLY those explicit permissions (allowing admins to restrict defaults); an assigned
 *   departmental role with 0 RolePermission rows falls back to its own departmental defaults.
 */
export function resolveEffectivePermissions(
  primaryRole?: string | null,
  assignments: RoleAssignmentInput[] = []
): { assignedRoles: string[]; permissions: string[] } {
  const roleUpper = (primaryRole || "").toUpperCase();
  if (isFullAdminRole(roleUpper)) {
    return {
      assignedRoles: [roleUpper],
      permissions: [PERMISSIONS.ADMIN_ALL],
    };
  }

  const roleSet = new Set<string>(roleUpper ? [roleUpper] : []);
  const permSet = new Set<string>();

  if (assignments.length === 0) {
    for (const p of getDefaultPermissionsForRole(roleUpper)) {
      if (p !== PERMISSIONS.ADMIN_ALL) permSet.add(p);
    }
  } else {
    for (const a of assignments) {
      const code = (a.roleCode || "").toUpperCase();
      // Never allow a tenant-defined role matching a reserved system code to grant admin:all
      if (!code || RESERVED_PRIVILEGED_ROLE_CODES.has(code)) {
        continue;
      }
      roleSet.add(code);
      if (a.explicitPermissions.length > 0) {
        for (const p of a.explicitPermissions) {
          if (p && p !== PERMISSIONS.ADMIN_ALL) {
            permSet.add(p);
          }
        }
      } else if (isDepartmentalRole(code)) {
        for (const p of getDefaultPermissionsForRole(code)) {
          if (p !== PERMISSIONS.ADMIN_ALL) permSet.add(p);
        }
      }
    }
  }

  return {
    assignedRoles: Array.from(roleSet),
    permissions: Array.from(permSet),
  };
}

export function hasPermission(
  userPermissions: string[] = [],
  requiredPermission?: string,
  userRole?: string | null
): boolean {
  const perms = userPermissions || [];
  if (isFullAdminRole(userRole) || perms.includes(PERMISSIONS.ADMIN_ALL)) {
    return true;
  }
  if (!requiredPermission) {
    return false;
  }
  return perms.includes(requiredPermission);
}

/**
 * UI-level navigation helper (server APIs always enforce authorization independently).
 */
export function canAccessAdminPage(
  role?: string | null,
  permissions: string[] = [],
  pathname = "",
  institutionType?: string | InstitutionTypeKey | null
): boolean {
  const roleUpper = (role || "").toUpperCase();
  if (institutionType !== undefined) {
    if (isSchoolOnlyRole(roleUpper) && !isSchoolInstitution(institutionType)) {
      return pathname === "/admin/login";
    }
    const normalizedKind = normalizeInstitutionType(institutionType);
    if (!isAdminPathAllowed(normalizedKind, pathname)) {
      return false;
    }
  }
  if (roleUpper === "HOSTEL_WARDEN") {
    if (pathname === "/admin/login") return true;
    const isHostelRoute =
      pathname === "/admin/hostel" || pathname.startsWith("/admin/hostel/");
    return isHostelRoute && hasPermission(permissions, PERMISSIONS.HOSTEL_READ, roleUpper);
  }
  if (isFullAdminRole(role) || permissions.includes(PERMISSIONS.ADMIN_ALL)) {
    return true;
  }
  if (!isDepartmentalRole(role)) {
    return false;
  }
  if (pathname === "/admin/login") {
    return true;
  }
  if (pathname === "/admin" || pathname === "/admin/") {
    return (
      isSchoolExecutiveRole(role) ||
      hasPermission(permissions, PERMISSIONS.ACADEMICS_READ, role) ||
      hasPermission(permissions, PERMISSIONS.APPROVALS_MANAGE, role)
    );
  }
  if (pathname.startsWith("/admin/academics")) {
    return hasPermission(permissions, PERMISSIONS.ACADEMICS_READ, role);
  }
  if (pathname.startsWith("/admin/admissions")) {
    return hasPermission(permissions, PERMISSIONS.ADMISSIONS_READ, role);
  }
  if (pathname.startsWith("/admin/fees")) {
    return hasPermission(permissions, PERMISSIONS.FEES_READ, role);
  }
  if (pathname.startsWith("/admin/expenses")) {
    return hasPermission(permissions, PERMISSIONS.EXPENSE_READ, role);
  }
  if (pathname.startsWith("/admin/hostel")) {
    return hasPermission(permissions, PERMISSIONS.HOSTEL_READ, role);
  }
  if (pathname.startsWith("/admin/transport")) {
    return hasPermission(permissions, PERMISSIONS.TRANSPORT_READ, role);
  }
  if (pathname.startsWith("/admin/library")) {
    return hasPermission(permissions, PERMISSIONS.LIBRARY_READ, role);
  }
  if (pathname.startsWith("/admin/inventory")) {
    return hasPermission(permissions, PERMISSIONS.INVENTORY_READ, role);
  }
  if (pathname.startsWith("/admin/attendance")) {
    return hasPermission(permissions, PERMISSIONS.ATTENDANCE_READ, role);
  }
  if (pathname.startsWith("/admin/timetable")) {
    return hasPermission(permissions, PERMISSIONS.TIMETABLE_READ, role);
  }
  if (
    pathname.startsWith("/admin/examinations") ||
    pathname.startsWith("/admin/results") ||
    pathname.startsWith("/admin/ia")
  ) {
    return hasPermission(permissions, PERMISSIONS.EXAMS_READ, role);
  }
  if (
    pathname.startsWith("/admin/promotions") ||
    pathname.startsWith("/admin/certificates") ||
    pathname.startsWith("/admin/communication") ||
    pathname.startsWith("/admin/events")
  ) {
    return hasPermission(permissions, PERMISSIONS.ACADEMICS_READ, role);
  }
  if (pathname.startsWith("/admin/approvals")) {
    return hasPermission(permissions, PERMISSIONS.APPROVALS_MANAGE, role);
  }
  if (pathname.startsWith("/admin/staff")) {
    return hasPermission(permissions, PERMISSIONS.STAFF_READ, role);
  }
  if (pathname.startsWith("/admin/guardians")) {
    return (
      hasPermission(permissions, PERMISSIONS.ADMISSIONS_READ, role) ||
      hasPermission(permissions, PERMISSIONS.ADMIN_ALL, role)
    );
  }
  if (pathname.startsWith("/admin/settings")) {
    return hasPermission(permissions, PERMISSIONS.POLICIES_READ, role);
  }
  if (pathname.startsWith("/admin/students/import")) {
    return hasPermission(permissions, PERMISSIONS.STUDENTS_IMPORT, role);
  }
  if (pathname === "/admin/students" || pathname.startsWith("/admin/students/")) {
    return hasPermission(permissions, PERMISSIONS.STUDENTS_READ, role);
  }
  if (pathname.startsWith("/admin/welfare")) {
    return hasPermission(permissions, PERMISSIONS.WELFARE_READ, role);
  }
  if (pathname.startsWith("/admin/reports")) {
    return (
      hasPermission(permissions, PERMISSIONS.REPORTS_FINANCE, role) ||
      hasPermission(permissions, PERMISSIONS.EXPENSE_REPORT, role) ||
      hasPermission(permissions, PERMISSIONS.REPORTS_ACADEMIC, role) ||
      hasPermission(permissions, PERMISSIONS.LIBRARY_READ, role)
    );
  }
  return false;
}

/**
 * Resolves a safe post-login redirect target under /admin, preventing open
 * redirects and ensuring departmental roles only land on authorized pages.
 */
export function resolveSafeAdminRedirectTarget(
  requestedFrom: string | null | undefined,
  role?: string | null,
  permissions: string[] = [],
  fallback = "/admin",
  institutionType?: string | InstitutionTypeKey | null
): string {
  const safeFallback =
    fallback && fallback.startsWith("/") && !fallback.startsWith("//")
      ? fallback
      : "/admin";

  if (!requestedFrom || typeof requestedFrom !== "string") {
    return safeFallback;
  }

  const trimmed = requestedFrom.trim();
  if (
    !trimmed.startsWith("/admin") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("\r") ||
    trimmed.includes("\n")
  ) {
    return safeFallback;
  }

  const pathname = trimmed.split("?")[0].split("#")[0];
  if (pathname === "/admin/login" || pathname.startsWith("/admin/login/")) {
    return safeFallback;
  }

  if (canAccessAdminPage(role, permissions, pathname, institutionType)) {
    return trimmed;
  }

  return safeFallback;
}
