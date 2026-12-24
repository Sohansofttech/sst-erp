import type { ApplicationOnlyCleanupPreview } from "@/lib/super-admin/institution-cleanup-batch";

/** Explicit allowlist for report export. Connection configuration and arbitrary fields never leave this projection. */
export function createSafeInstitutionCleanupExport(preview: ApplicationOnlyCleanupPreview) {
  return {
    reportType: "SST_ERP_APPLICATION_ONLY_INSTITUTION_CLEANUP_PREVIEW" as const,
    mode: preview.mode,
    provenance: {
      freshness: preview.provenance.freshness,
      generatedAt: preview.provenance.generatedAt,
      databaseName: preview.provenance.databaseName,
      schema: preview.provenance.schema,
    },
    databaseName: preview.databaseName,
    schema: preview.schema,
    targetCount: preview.targetCount,
    exactAllowlist: [...preview.exactAllowlist],
    crossRegistryColumns: [...preview.crossRegistryColumns],
    platformColumnsExcluded: [...preview.platformColumnsExcluded],
    transactionStrategy: preview.transactionStrategy,
    sequence: preview.sequence.map(({ order, step, disposition, reason }) => ({ order, step, disposition, reason })),
    foreignKeyGraph: preview.foreignKeyGraph.map(({ parentTable, childTable, constraint, onDelete, depth, scope, rowCountStatus }) => ({ parentTable, childTable, constraint, onDelete, depth, scope, rowCountStatus })),
    institutions: preview.institutions.map((institution) => ({
      id: institution.id,
      name: institution.name,
      exists: institution.exists,
      registryStatus: institution.registryStatus,
      dependentRows: institution.dependentRows.map(({ table, constraint, count, onDelete, category, disposition, reason }) => ({ table, constraint, count, onDelete, category, disposition, reason })),
      users: {
        total: institution.users.total,
        superAdmins: institution.users.superAdmins,
        platformAccountMatches: institution.users.platformAccountMatches,
        preserveAll: institution.users.preserveAll,
        reason: institution.users.reason,
      },
      userLinkedRecords: institution.userLinkedRecords,
      authentication: institution.authentication,
      audit: institution.audit,
      storage: institution.storage,
      unknownReferences: institution.unknownReferences,
      blockers: [...institution.blockers],
    })),
  };
}
