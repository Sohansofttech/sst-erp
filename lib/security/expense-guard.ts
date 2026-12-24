import { NextRequest } from "next/server";
import { resolveAdminContext, ResolvedAdminContext } from "@/lib/security/admin-auth";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { ForbiddenError } from "@/lib/auth/session";

const READ_EXPENSE_PERMISSIONS = new Set<string>([
  PERMISSIONS.EXPENSE_READ,
  PERMISSIONS.EXPENSE_REPORT,
]);

/**
 * Resolves the authenticated admin context and enforces an explicit expense
 * permission + read/write support-access guard. institutionId is always derived
 * from the session — never from the request body or query string.
 */
export async function requireExpensePermission(
  req: NextRequest,
  permission: string
): Promise<ResolvedAdminContext> {
  const context = await resolveAdminContext(req, { requiredPermission: permission });
  if (!hasPermission(context.permissions, permission, context.userRole)) {
    throw new ForbiddenError("Forbidden: you do not have the required expense permission.");
  }
  if (READ_EXPENSE_PERMISSIONS.has(permission)) {
    await requireReadReq(req, context.institutionId);
  } else {
    await requireWriteReq(req, context.institutionId);
  }
  return context;
}