/**
 * Post first-time-password-setup redirect resolution.
 *
 * After a user sets their password for the first time they must land on the
 * role-specific LOGIN page (never a dashboard, which would bypass login).
 *
 * The role is derived server-side from the token-linked account — never from a
 * browser-supplied query parameter. Only recognized roles are allowed; unknown
 * roles return `null` so callers can surface a safe error instead of guessing.
 *
 * All returned paths are fixed, relative, and contain no user input, so there
 * is no open-redirect surface.
 */

export const RECOGNIZED_ONBOARDING_ROLES = [
  "STUDENT",
  "TEACHER",
  "HOD",
  "PARENT",
  "GUARDIAN",
  "ADMIN",
  "INSTITUTION_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ADMISSIONS_OFFICER",
  "ACCOUNTANT",
  "HOSTEL_WARDEN",
  "TRANSPORT_OFFICER",
  "LIBRARIAN",
  "INVENTORY_STAFF",
  "STAFF",
  "SUPER_ADMIN",
  "SECURITY_SUPERVISOR",
  "SECURITY_GUARD",
] as const;

export type OnboardingRole = (typeof RECOGNIZED_ONBOARDING_ROLES)[number];

const ADMIN_PORTAL_ROLES = new Set<string>([
  "ADMIN",
  "INSTITUTION_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ADMISSIONS_OFFICER",
  "ACCOUNTANT",
  "HOSTEL_WARDEN",
  "TRANSPORT_OFFICER",
  "LIBRARIAN",
  "INVENTORY_STAFF",
]);

import {
  isRoleAllowedForInstitutionType,
} from "@/lib/security/rbac";
import type { InstitutionTypeKey } from "@/lib/institution-type-config";

/**
 * Returns the role-specific login path for a recognized role, or `null` when
 * the role is not recognized or not permitted for the institution type.
 */
export function resolvePostSetupLoginRedirect(
  role: string | null | undefined,
  institutionType?: string | InstitutionTypeKey | null
): string | null {
  const norm = (role || "").toUpperCase();
  if (!RECOGNIZED_ONBOARDING_ROLES.includes(norm as OnboardingRole)) {
    return null;
  }
  if (
    institutionType !== undefined &&
    !isRoleAllowedForInstitutionType(norm, institutionType)
  ) {
    return null;
  }
  switch (norm) {
    case "STUDENT":
      return "/login?role=student";
    case "TEACHER":
    case "HOD":
      return "/login?role=teacher";
    case "PARENT":
    case "GUARDIAN":
      return "/login?role=parent";
    case "SUPER_ADMIN":
      return "/super-admin/login";
    case "SECURITY_SUPERVISOR":
    case "SECURITY_GUARD":
      return "/login";
    default:
      if (ADMIN_PORTAL_ROLES.has(norm)) {
        return "/admin/login";
      }
      // STAFF and any other recognized role use the unified gateway.
      return "/login";
  }
}