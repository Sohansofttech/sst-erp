import { NextResponse } from "next/server";

const SUPER_ADMIN_INSTITUTIONS_PATH = "/super-admin/institutions";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Return only to the fixed institution management route, optionally restoring
 * the verified institution context from the signed support-access cookie.
 */
export function getSuperAdminSupportReturnPath(institutionId?: string | null): string {
  if (!institutionId || !UUID_PATTERN.test(institutionId)) return SUPER_ADMIN_INSTITUTIONS_PATH;
  return `${SUPER_ADMIN_INSTITUTIONS_PATH}/${institutionId}`;
}

/** POST/Redirect/GET so browsers issue a GET for the protected page after exit. */
export function redirectToSuperAdminAfterSupportExit(requestUrl: string, institutionId?: string | null) {
  return NextResponse.redirect(
    new URL(getSuperAdminSupportReturnPath(institutionId), requestUrl),
    303,
  );
}
