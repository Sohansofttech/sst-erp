import type { Prisma } from "@prisma/client";

/**
 * Institution Management displays every non-archived record from the platform
 * registry. Subscription reporting scopes may be narrower, but must not hide
 * institutions created through Super Admin onboarding.
 */
export const platformInstitutionManagementBaseWhere = {
  archivedAt: null,
  status: { not: "ARCHIVED" },
} satisfies Prisma.PlatformInstitutionWhereInput;

export function buildPlatformInstitutionManagementWhere(input: {
  search?: string;
  type?: "SCHOOL" | "COLLEGE" | "ACADEMY" | "OTHER";
  status?: "PENDING" | "ACTIVE" | "SUSPENDED";
}): Prisma.PlatformInstitutionWhereInput {
  const search = input.search?.trim().slice(0, 100) ?? "";
  return {
    ...platformInstitutionManagementBaseWhere,
    ...(input.type ? { type: input.type } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { slug: { contains: search, mode: "insensitive" } },
            { code: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}
