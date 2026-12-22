import {
  canAccessAdminPage,
  getRoleLandingRoute,
} from "@/lib/security/rbac";
import {
  isSchoolInstitution,
  type InstitutionTypeKey,
} from "@/lib/institution-type-config";

/**
 * Pure route authorization check for admin portal pages.
 * The server layout enforces it using live DB permissions and institution type.
 */
export function isAdminPageAuthorized(
  pathname: string,
  role: string,
  permissions: string[],
  institutionType?: string | InstitutionTypeKey | null
): boolean {
  const cleanPath = (pathname || "/admin").split("?")[0];
  return canAccessAdminPage(role, permissions, cleanPath, institutionType);
}

export function getAuthorizedAdminLandingRoute(
  role: string,
  permissions: string[],
  institutionType?: string | InstitutionTypeKey | null
): string | null {
  const preferredRoute = getRoleLandingRoute(role, institutionType);
  if (isAdminPageAuthorized(preferredRoute, role, permissions, institutionType)) {
    return preferredRoute;
  }

  const allowSchoolRoutes =
    institutionType === undefined || isSchoolInstitution(institutionType);
  const availableRoutes = [
    "/admin",
    "/admin/admissions",
    "/admin/fees",
    "/admin/expenses",
    "/admin/hostel",
    "/admin/transport",
    ...(allowSchoolRoutes ? ["/admin/library", "/admin/inventory"] : []),
    "/admin/attendance",
    "/admin/timetable",
    "/admin/students",
    "/admin/reports",
  ];
  return (
    availableRoutes.find((route) =>
      isAdminPageAuthorized(route, role, permissions, institutionType)
    ) || null
  );
}
