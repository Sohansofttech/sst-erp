import { canAccessAdminPage, getRoleLandingRoute } from "@/lib/security/rbac";

/**
 * Pure route authorization check for admin portal pages.
 * The server layout enforces it using live DB permissions.
 */
export function isAdminPageAuthorized(
  pathname: string,
  role: string,
  permissions: string[]
): boolean {
  const cleanPath = (pathname || "/admin").split("?")[0];
  return canAccessAdminPage(role, permissions, cleanPath);
}

export function getAuthorizedAdminLandingRoute(
  role: string,
  permissions: string[]
): string | null {
  const preferredRoute = getRoleLandingRoute(role);
  if (isAdminPageAuthorized(preferredRoute, role, permissions)) {
    return preferredRoute;
  }

  const availableRoutes = [
    "/admin",
    "/admin/admissions",
    "/admin/fees",
    "/admin/expenses",
    "/admin/hostel",
    "/admin/transport",
    "/admin/library",
    "/admin/inventory",
    "/admin/attendance",
    "/admin/timetable",
    "/admin/students",
    "/admin/reports",
  ];
  return availableRoutes.find((route) => isAdminPageAuthorized(route, role, permissions)) || null;
}
