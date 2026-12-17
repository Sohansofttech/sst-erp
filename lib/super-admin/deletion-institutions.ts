import "server-only";
import type { PlatformInstitution } from "@prisma/client";
import type { RolePrismaClient } from "@/lib/db/role-pools";
import { prisma } from "@/lib/super-admin/prisma";
import { DeletionDependencyQueryError, getDeletionDependencyDiagnostic, getDeletionDependencyFailure, reconcileInstitutionRegistries, type RegistryMappingStatus } from "@/lib/super-admin/deletion-dependencies";

export type DeletionPlatformRecord = Pick<PlatformInstitution, "id" | "name" | "code" | "status" | "archivedAt"> & {
  mappingStatus: RegistryMappingStatus | "CHECK_FAILED";
  mappingCandidates: Array<{ id: string; name: string; code: string | null }>;
  applicationId: string | null;
  dependencyError: string | null;
};

function logDeletionDependencyFailure(model: string, operation: string, cause: unknown, correlationId: string) {
  const wrapped = new DeletionDependencyQueryError(model, operation, cause);
  const diagnostic = getDeletionDependencyDiagnostic(wrapped, correlationId);
  console.error("[SuperAdmin:Deletion] Registry verification failed", JSON.stringify(diagnostic));
  return getDeletionDependencyFailure(wrapped).message;
}

/** Loads only registry identities for the selector; dependency checks use the live foreign-key catalog at deletion time. */
export async function loadDeletionInstitutions(correlationId: string, database: RolePrismaClient = prisma): Promise<DeletionPlatformRecord[]> {
  let institutions: Array<Pick<PlatformInstitution, "id" | "name" | "code" | "status" | "archivedAt">>;
  try {
    institutions = await database.platformInstitution.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, code: true, status: true, archivedAt: true },
    });
  } catch (cause) {
    throw new DeletionDependencyQueryError("PlatformInstitution", "findMany institution registry identities", cause);
  }

  let applicationIdentities: Array<{ id: string; name: string; code: string | null }> = [];
  let mappingError: string | null = null;
  try {
    applicationIdentities = await database.institution.findMany({ select: { id: true, name: true, code: true } });
  } catch (cause) {
    mappingError = logDeletionDependencyFailure("Institution", "findMany application registry identities", cause, correlationId);
  }

  const reconciled = mappingError ? null : reconcileInstitutionRegistries(institutions, applicationIdentities);
  return institutions.map((platform) => {
    const mapped = reconciled?.find(({ platform: item }) => item.id === platform.id);
    return {
      ...platform,
      mappingStatus: mappingError ? "CHECK_FAILED" : mapped?.status ?? "MISSING_APPLICATION",
      mappingCandidates: mapped?.candidates.map(({ id, name, code }) => ({ id, name, code })) ?? [],
      applicationId: mapped?.status === "MATCHED" ? mapped.application?.id ?? null : null,
      dependencyError: mappingError,
    };
  });
}
