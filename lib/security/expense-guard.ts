import { NextRequest } from "next/server";
import { resolveAdminContext, ResolvedAdminContext } from "@/lib/security/admin-auth";
import { hasPermission } from "@/lib/security/rbac";
import { ForbiddenError } from "@/lib/auth/session";

/**
 * Resolves the authenticated admin context and enforces an explicit expense
 * permission. institutionId is always derived from the session — never from the
 * request body or query string.
 */
export async function requireExpensePermission(
  req: NextRequest,
  permission: string
): Promise<ResolvedAdminContext> {
  const context = await resolveAdminContext(req, { requiredPermission: permission });
  if (!hasPermission(context.permissions, permission, context.userRole)) {
    throw new ForbiddenError("Forbidden: you do not have the required expense permission.");
  }
  return context;
}