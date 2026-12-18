import {
  isRoleAllowedForInstitutionType,
} from "@/lib/security/rbac";
import type { InstitutionTypeKey } from "@/lib/institution-type-config";

const PORTAL_ROLE_ACCESS: Record<string, readonly string[]> = {
  STUDENT: ["STUDENT"],
  TEACHER: ["TEACHER"],
  ADMIN: [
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
    "SECURITY_GUARD",
    "SECURITY_SUPERVISOR",
  ],
  INSTITUTION_ADMIN: [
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
  ],
  SUPER_ADMIN: ["SUPER_ADMIN"],
  SECURITY: ["SECURITY_GUARD", "SECURITY_SUPERVISOR"],
};

export function isKnownPortalRole(value: unknown): value is string {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(PORTAL_ROLE_ACCESS, value.trim().toUpperCase())
  );
}

export function portalRoleAllows(
  portalRole: string,
  accountRole: string,
  institutionType?: string | InstitutionTypeKey | null
): boolean {
  const normalizedPortalRole = portalRole.trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(PORTAL_ROLE_ACCESS, normalizedPortalRole)) {
    return false;
  }
  const normalizedAccountRole = accountRole.trim().toUpperCase();
  if (!PORTAL_ROLE_ACCESS[normalizedPortalRole].includes(normalizedAccountRole)) {
    return false;
  }
  if (institutionType !== undefined) {
    return isRoleAllowedForInstitutionType(normalizedAccountRole, institutionType);
  }
  return true;
}
