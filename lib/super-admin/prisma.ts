import "server-only";
import { createLazyRoleDbProxy, getRoleDb, type RolePrismaClient } from "@/lib/db/role-pools";

/**
 * Server-only Prisma client for Super Admin operations. Requires SUPER_ADMIN_DATABASE_URL.
 */
export const prisma: RolePrismaClient = createLazyRoleDbProxy("SUPER_ADMIN");

export function getSuperAdminDb(): RolePrismaClient {
  return getRoleDb("SUPER_ADMIN");
}
