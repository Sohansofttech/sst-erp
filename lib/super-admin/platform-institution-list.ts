import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/super-admin/prisma";

/** Shared registry query used by Institution Management and Safe Deletion. */
export function findPlatformInstitutionList(
  where: Prisma.PlatformInstitutionWhereInput,
  pagination?: { skip: number; take: number },
  database = prisma,
) {
  return database.platformInstitution.findMany({
    where,
    orderBy: { createdAt: "desc" },
    ...(pagination ?? {}),
    include: { _count: { select: { memberships: true, subscriptions: true } } },
  });
}
