import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/super-admin/prisma";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SuperAdminIdentity = string | { userId: string; email?: string | null };

export function isDatabaseUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

const hasSuperAdminRoleById = cache(async (userId: string) => {
  const platformUser = await prisma.platformUser.findUnique({
    where: { id: userId },
    select: { platformRole: true, status: true },
  });

  if (platformUser?.platformRole === "SUPER_ADMIN" && platformUser.status === "ACTIVE") {
    return true;
  }

  const erpUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, platformRole: true, isActive: true },
  });

  return Boolean(
    erpUser?.isActive &&
    (erpUser.role === "SUPER_ADMIN" || erpUser.platformRole === "SUPER_ADMIN")
  );
});

const hasSuperAdminRoleByEmail = cache(async (email: string) => {
  const erpUser = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { role: true, platformRole: true, isActive: true },
  });

  return Boolean(
    erpUser?.isActive &&
    (erpUser.role === "SUPER_ADMIN" || erpUser.platformRole === "SUPER_ADMIN")
  );
});

export function hasSuperAdminRole(identity: SuperAdminIdentity) {
  const userId = typeof identity === "string" ? identity : identity.userId;
  if (isDatabaseUuid(userId)) return hasSuperAdminRoleById(userId);

  const email = typeof identity === "string" ? null : identity.email?.trim().toLowerCase();
  return email ? hasSuperAdminRoleByEmail(email) : Promise.resolve(false);
}
