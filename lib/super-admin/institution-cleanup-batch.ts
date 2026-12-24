import "server-only";
import type { RolePrismaClient } from "@/lib/db/role-pools";
import { getRoleDatabaseConfigSource } from "@/lib/db/role-pools";
import { assertInstitutionIsNotProtected, isProtectedApplicationInstitutionId } from "@/lib/super-admin/protected-institutions";
import { inspectFilteredRecordForeignKeys, inspectInstitutionForeignKeys } from "@/lib/super-admin/deletion-foreign-keys";

/** Exact production-provided allowlist. Do not regenerate from names or query results. */
export const INSTITUTION_CLEANUP_TARGET_IDS = [
  "09854157-8ad2-4309-b3cd-c31f171d9b54",
  "102e4125-2256-43b1-8f8f-db9fd13c2692",
  "11823dfb-ed3d-4a7c-b18c-18d9209f2b55",
  "11fa0510-6358-4354-8328-c2f9f79e9d22",
  "12245d66-d7fa-412f-b529-a3660d6c9bc4",
  "1338072c-69d7-4c69-b362-22419023cfbf",
  "2b49d3be-1774-43f5-915c-3de5e642a895",
  "3325cce9-e7bb-4519-89aa-83b7ef84c3bd",
  "35880477-2273-4e51-8bdf-81fa465441f2",
  "3af49464-fa3b-4270-a254-27833627ffea",
  "3d77e529-b39b-480d-860d-0a7f707f91c1",
  "42dff74c-9cf3-4f2b-afba-74bf3cc6c54e",
  "4bc5d4bf-d750-4a86-8d66-fe008b770670",
  "586d876b-476c-4761-afe5-8e36842be1a6",
  "5d63c0eb-07a0-4b26-a612-4c24a5e6d0df",
  "75505c94-8adf-44da-bc87-f0362d7591b8",
  "79ed40c0-1d9f-40f7-9b93-6f6a31833340",
  "8e3ad955-ad39-40df-953e-a50ffde35ea8",
  "93113d5f-66b0-4545-8cf0-9f4ebad2a033",
  "b580953c-996b-4739-b0ce-53e83189e907",
  "c88767d3-4ab3-4dbe-a9a8-740b5c7028cf",
  "cc921526-59a1-4d2f-a0bf-85a53208efe8",
  "d7f99c44-96f9-42f9-ab1f-274532045de0",
  "df09225e-addc-40c1-ba5e-8b569f1b1c58",
  "f77c64ca-9c54-4eb5-a737-b6730279ee34",
] as const;

const RETAINED_TABLES = new Set([
  "public.users",
  "public.audit_logs",
  "public.AuditLog",
  "public.InstitutionSubscription",
  "public.SubscriptionEvent",
  "public.Invoice",
  "public.Payment",
]);

const STORAGE_REVIEW_TABLES = new Set([
  "public.InstitutionStorageUsage",
  "public.StorageUploadReservation",
]);

export type CleanupDisposition = "DELETE" | "RETAIN" | "BLOCKED";

export type CleanupDryRunEntry = {
  institutionId: string;
  table: string;
  /** Separates institutionId-scoped row inventories from FK and downstream counts. */
  source: "DIRECT_INSTITUTION_ROWS" | "REGISTRY_FOREIGN_KEY" | "DOWNSTREAM_FOREIGN_KEY" | "REGISTRY_VALIDATION";
  count: number;
  disposition: CleanupDisposition;
  reason: string;
  constraint?: string;
  onDelete?: string;
  foreignKeys?: Array<{ constraint: string; rows: number; onDelete: string }>;
};

export type CleanupDryRunInstitution = {
  id: string;
  name: string | null;
  code: string | null;
  platformIdentity: { id: string; name: string; code: string | null } | null;
  applicationIdentity: { id: string; name: string; code: null } | null;
  idMapping: "MATCH" | "MISMATCH" | "MISSING";
  registryStatus: "MATCHED" | "MISSING_APPLICATION" | "MISSING_PLATFORM" | "IDENTITY_MISMATCH" | "PROTECTED";
  databaseName: string;
  registrySchema: "public";
  connectionConfig: "SUPER_ADMIN_DATABASE_URL" | "DATABASE_URL" | "UNCONFIGURED";
  entries: CleanupDryRunEntry[];
};

export type ApplicationOnlyCleanupPreview = {
  mode: "APPLICATION_ONLY_PREVIEW";
  provenance: { freshness: "LIVE_READ_ONLY"; generatedAt: string; databaseName: string; schema: "public" };
  databaseName: string;
  schema: "public";
  crossRegistryColumns: string[];
  platformColumnsExcluded: string[];
  targetCount: number;
  exactAllowlist: readonly string[];
  transactionStrategy: string;
  sequence: Array<{ order: number; step: string; disposition: "PROPOSED" | "RETAIN" | "BLOCKED"; reason: string }>;
  institutions: Array<{
    id: string;
    name: string | null;
    exists: boolean;
    registryStatus: "APPLICATION_PRESENT" | "APPLICATION_MISSING";
    dependentRows: Array<{ table: string; constraint: string; count: number; onDelete: string; category: "USER_AUTH" | "AUDIT_RETENTION" | "DIVISION" | "ACADEMIC" | "EXAMINATION" | "FINANCE" | "STORAGE" | "UNKNOWN"; disposition: "DELETE_CANDIDATE" | "RETAIN" | "BLOCKED"; reason: string }>;
    users: { total: number; superAdmins: number; platformAccountMatches: number; preserveAll: true; reason: string };
    userLinkedRecords: { status: "NOT_INVENTORIED"; reason: string };
    authentication: { status: "NOT_INVENTORIED"; reason: string };
    audit: { count: number; institutionIdNullable: boolean; snapshotColumnJsonbNullable: boolean; snapshotsWithIdentity: number; snapshotsMissingIdentity: number; disposition: "RETAIN" | "BLOCKED"; reason: string };
    storage: { status: "REVIEW_REQUIRED"; databaseObjectReferences: "UNVERIFIED"; externalFileOwnership: "UNVERIFIED"; tables: string[]; reason: string };
    unknownReferences: Array<{ table: string; column: string; count: number; status: "BLOCKED"; reason: string }>;
    blockers: string[];
  }>;
  foreignKeyGraph: Array<{ parentTable: string; childTable: string; constraint: string; onDelete: string; depth: number; scope: "APPLICATION" | "PLATFORM_CROSS_BOUNDARY"; rowCountStatus: "DIRECT_COUNTED" | "DOWNSTREAM_UNVERIFIED" | "CROSS_REGISTRY_UNVERIFIED" }>;
};

export function compareCleanupRegistryIdentity(id: string, platform: { id: string; name: string; code: string | null } | undefined, application: { id: string; name: string; code: string | null } | undefined): CleanupDryRunInstitution["registryStatus"] {
  if (isProtectedApplicationInstitutionId(id)) return "PROTECTED";
  if (!platform) return "MISSING_PLATFORM";
  if (!application) return "MISSING_APPLICATION";
  if (platform.id !== id || application.id !== id || platform.id !== application.id || platform.name !== application.name) return "IDENTITY_MISMATCH";
  return "MATCHED";
}

export function assertExactInstitutionCleanupTargetSet(ids: readonly string[]) {
  const expected = new Set<string>(INSTITUTION_CLEANUP_TARGET_IDS);
  const actual = new Set(ids);
  if (ids.length !== expected.size || actual.size !== ids.length || actual.size !== expected.size || [...expected].some((id) => !actual.has(id))) {
    throw new Error("Cleanup target IDs must exactly match the reviewed 25-ID allowlist, with no duplicates or extras.");
  }
  for (const id of actual) assertInstitutionIsNotProtected(id);
}

function classifyTable(table: string): Pick<CleanupDryRunEntry, "disposition" | "reason"> {
  if (table === "public.institutions" || table === "public.Institution") {
    return { disposition: "DELETE", reason: "Exact target registry identity; both registries must match before any execution." };
  }
  if (RETAINED_TABLES.has(table)) {
    return { disposition: "RETAIN", reason: "Identity, audit or billing history must be preserved; detachment requires verified snapshot/FK compatibility." };
  }
  if (STORAGE_REVIEW_TABLES.has(table)) {
    return { disposition: "BLOCKED", reason: "Storage metadata and object retention require a separate verified plan." };
  }
  if (table === "public.SubscriptionCheckoutRequest") {
    return { disposition: "BLOCKED", reason: "Checkout ownership and linked invoice behavior require explicit review." };
  }
  return { disposition: "DELETE", reason: "Institution-scoped row candidate; downstream ownership and FK order must pass before execution." };
}

function readableDeleteAction(action: string): string {
  const labels: Record<string, string> = { a: "NO ACTION", r: "RESTRICT", c: "CASCADE", n: "SET NULL", d: "SET DEFAULT" };
  return labels[action] ?? `UNKNOWN (${action})`;
}

function dependencyCategory(table: string): ApplicationOnlyCleanupPreview["institutions"][number]["dependentRows"][number]["category"] {
  const lower = table.toLowerCase();
  if (lower.endsWith(".users") || /identity|auth|credential|session/.test(lower)) return "USER_AUTH";
  if (/audit|compliance/.test(lower)) return "AUDIT_RETENTION";
  if (/division/.test(lower)) return "DIVISION";
  if (/exam|assessment|question|paper|result/.test(lower)) return "EXAMINATION";
  if (/student|teacher|staff|class|course|enrollment|academic|attendance|timetable|assignment|subject|grade|section/.test(lower)) return "ACADEMIC";
  if (/fee|invoice|payment|receipt|subscription|billing|transaction/.test(lower)) return "FINANCE";
  if (/storage|upload|document|attachment|asset|file|media/.test(lower)) return "STORAGE";
  return "UNKNOWN";
}

/** Read-only design preview scoped to the application registry. It never queries or targets platform registry records for cleanup. */
export async function previewApplicationOnlyInstitutionCleanup(database: RolePrismaClient): Promise<ApplicationOnlyCleanupPreview> {
  const ids = [...INSTITUTION_CLEANUP_TARGET_IDS];
  const [identity, applications, fkColumns, allFkColumns, auditShape, auditRows, userRows, tenantColumns] = await Promise.all([
    database.$queryRawUnsafe<Array<{ databaseName: string; schemaName: string }>>(`SELECT current_database()::text AS "databaseName", current_schema()::text AS "schemaName"`),
    database.$queryRawUnsafe<Array<{ id: string; name: string }>>(`SELECT id::text AS id, name::text AS name FROM public.institutions WHERE id::text = ANY($1::text[])`, ids),
    database.$queryRawUnsafe<Array<{ tableName: string; constraintName: string; deleteAction: string; localColumn: string; referencedColumn: string; targetTable: string }>>(`
      SELECT child.relname::text AS "tableName", fk.conname::text AS "constraintName", fk.confdeltype::text AS "deleteAction",
             child_attr.attname::text AS "localColumn", parent_attr.attname::text AS "referencedColumn", parent.relname::text AS "targetTable"
        FROM pg_constraint fk JOIN pg_class child ON child.oid=fk.conrelid JOIN pg_namespace child_ns ON child_ns.oid=child.relnamespace
        JOIN pg_class parent ON parent.oid=fk.confrelid JOIN pg_namespace parent_ns ON parent_ns.oid=parent.relnamespace
        CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) WITH ORDINALITY keys(local_attnum,parent_attnum,ord)
        JOIN pg_attribute child_attr ON child_attr.attrelid=child.oid AND child_attr.attnum=keys.local_attnum
        JOIN pg_attribute parent_attr ON parent_attr.attrelid=parent.oid AND parent_attr.attnum=keys.parent_attnum
       WHERE fk.contype='f' AND child_ns.nspname='public' AND parent_ns.nspname='public' AND parent.relname='institutions'
       ORDER BY child.relname,fk.conname,keys.ord
    `),
    database.$queryRawUnsafe<Array<{ tableName: string; constraintName: string; deleteAction: string; targetTable: string }>>(`
      SELECT child.relname::text AS "tableName", fk.conname::text AS "constraintName", fk.confdeltype::text AS "deleteAction", parent.relname::text AS "targetTable"
        FROM pg_constraint fk JOIN pg_class child ON child.oid=fk.conrelid JOIN pg_namespace child_ns ON child_ns.oid=child.relnamespace
        JOIN pg_class parent ON parent.oid=fk.confrelid JOIN pg_namespace parent_ns ON parent_ns.oid=parent.relnamespace
       WHERE fk.contype='f' AND child_ns.nspname='public' AND parent_ns.nspname='public'
       ORDER BY parent.relname, child.relname, fk.conname
    `),
    database.$queryRawUnsafe<Array<{ institutionIdNullable: boolean; snapshotType: string | null; snapshotNullable: boolean | null }>>(`
      SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='institutionId' AND is_nullable='YES') AS "institutionIdNullable",
             (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='institutionSnapshot') AS "snapshotType",
             (SELECT is_nullable='YES' FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='institutionSnapshot') AS "snapshotNullable"
    `),
    database.$queryRawUnsafe<Array<{ id: string; count: number; snapshotsWithIdentity: number; snapshotsMissingIdentity: number }>>(`
      SELECT "institutionId"::text AS id, count(*)::int AS count,
             count(*) FILTER (WHERE jsonb_typeof("institutionSnapshot")='object' AND NULLIF("institutionSnapshot"->>'id','') IS NOT NULL AND NULLIF("institutionSnapshot"->>'name','') IS NOT NULL)::int AS "snapshotsWithIdentity",
             count(*) FILTER (WHERE jsonb_typeof("institutionSnapshot") IS DISTINCT FROM 'object' OR NULLIF("institutionSnapshot"->>'id','') IS NULL OR NULLIF("institutionSnapshot"->>'name','') IS NULL)::int AS "snapshotsMissingIdentity"
        FROM public.audit_logs WHERE "institutionId"::text=ANY($1::text[]) GROUP BY "institutionId"
    `, ids),
    database.$queryRawUnsafe<Array<{ id: string; total: number; superAdmins: number; platformAccountMatches: number }>>(`
      SELECT u."institutionId"::text AS id, count(*)::int AS total,
             count(*) FILTER (WHERE upper(coalesce(u.role,''))='SUPER_ADMIN' OR upper(coalesce(u."platformRole",''))='SUPER_ADMIN')::int AS "superAdmins",
             count(*) FILTER (WHERE p.id IS NOT NULL)::int AS "platformAccountMatches"
        FROM public.users u LEFT JOIN public."User" p ON p.id::text=u.id::text OR lower(p.email)=lower(u.email)
       WHERE u."institutionId"::text=ANY($1::text[]) GROUP BY u."institutionId"
    `, ids),
    database.$queryRawUnsafe<Array<{ tableName: string; columnName: string; dataType: string; referencedTable: string | null; deleteAction: string | null }>>(`
      SELECT DISTINCT c.relname::text AS "tableName", a.attname::text AS "columnName",
             format_type(a.atttypid, a.atttypmod)::text AS "dataType", parent.relname::text AS "referencedTable",
             fk.confdeltype::text AS "deleteAction"
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
        LEFT JOIN pg_constraint fk ON fk.contype='f' AND fk.conrelid=c.oid AND a.attnum=ANY(fk.conkey)
        LEFT JOIN pg_class parent ON parent.oid=fk.confrelid
       WHERE n.nspname='public' AND c.relkind IN ('r','p') AND a.attname ~* '(institution|tenant).*(id|uuid|key)$' AND a.attnum>0 AND NOT a.attisdropped
       ORDER BY "tableName","columnName","referencedTable"
    `),
  ]);
  const session = identity[0];
  if (!session || session.schemaName !== "public") throw new Error("Application-only preview could not verify the public schema.");
  const appById = new Map(applications.map((row) => [row.id, row]));
  const auditById = new Map(auditRows.map((row) => [row.id, row]));
  const usersById = new Map(userRows.map((row) => [row.id, row]));
  const dependentRows: Map<string, ApplicationOnlyCleanupPreview["institutions"][number]["dependentRows"]> = new Map(ids.map((id) => [id, []]));
  const groupedFk = new Map<string, typeof fkColumns>();
  for (const fk of fkColumns) {
    const key = `${fk.tableName}:${fk.constraintName}`;
    const group = groupedFk.get(key) ?? [];
    group.push(fk);
    groupedFk.set(key, group);
  }
  for (const [groupKey, columns] of groupedFk) {
    const first = columns[0];
    const table = first.tableName;
    if (![table, ...columns.map(({ localColumn }) => localColumn)].every((part) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part))) throw new Error("Unsafe application foreign-key identifier in preview.");
    const join = columns.map(({ localColumn, referencedColumn }) => `child_row."${localColumn}"::text = parent_row."${referencedColumn}"::text`).join(" AND ");
    const rows = await database.$queryRawUnsafe<Array<{ id: string; count: number }>>(`
      SELECT parent_row.id::text AS id, count(*)::int AS count
        FROM public."${table}" child_row JOIN public.institutions parent_row ON ${join}
       WHERE parent_row.id::text=ANY($1::text[]) GROUP BY parent_row.id
    `, ids);
    const action = readableDeleteAction(first.deleteAction);
    for (const row of rows) {
      const disposition = table === "audit_logs" || table === "users" ? "RETAIN" : /storage|upload|document|attachment|asset|file/i.test(table) ? "BLOCKED" : "DELETE_CANDIDATE";
      const reason = table === "audit_logs"
        ? "Preserve audit rows and payloads. Detachment is safe only when the nullable FK and complete identity snapshot are verified."
        : table === "users"
          ? "Preserve account identity and authentication dependencies. Review ownership separately before any institution detachment."
          : disposition === "BLOCKED"
            ? "Storage metadata or external object ownership needs a retention decision."
            : `Application-owned FK row. Proposed child-first processing must inspect downstream references. Current FK action is ${action}.`;
      dependentRows.get(row.id)?.push({ table: `public.${table}`, constraint: first.constraintName, count: row.count, onDelete: action, category: dependencyCategory(`public.${table}`), disposition, reason });
    }
    void groupKey;
  }
  const platformOnlyTables = new Set(["Institution", "User", "InstitutionMembership", "Role", "RolePermission", "MembershipRole", "InstitutionSubscription", "SubscriptionEvent", "Invoice", "Payment", "InstitutionBranding", "InstitutionDomain", "InstitutionUsageMetric", "InstitutionFeatureOverride", "SupportTicket", "SupportAccessSession", "InstitutionAdminInvitation", "PlatformNotificationTarget", "PlatformNotification", "InstitutionDeletionRequest", "InstitutionStorageUsage", "StorageUploadReservation", "AuditLog"]);
  const foreignKeyScopedKeys = new Set(fkColumns.map(({ tableName, localColumn }) => `${tableName}.${localColumn}`));
  const unknownReferences = new Map<string, ApplicationOnlyCleanupPreview["institutions"][number]["unknownReferences"]>();
  const crossRegistryColumns = new Set<string>();
  const platformColumnsExcluded = new Set<string>();
  for (const { tableName, columnName, dataType, referencedTable } of tenantColumns) {
    if (platformOnlyTables.has(tableName)) { platformColumnsExcluded.add(`public.${tableName}.${columnName}`); continue; }
    if (referencedTable === "Institution") { crossRegistryColumns.add(`public.${tableName}.${columnName}`); continue; }
    if (foreignKeyScopedKeys.has(`${tableName}.${columnName}`)) continue;
    if (![tableName, columnName].every((part) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part))) throw new Error("Unsafe unlinked tenant-column identifier in preview.");
    if (!/^(uuid|text|character varying(?:\(\d+\))?|character(?:\(\d+\))?)$/i.test(dataType)) {
      for (const id of ids) unknownReferences.set(id, [...(unknownReferences.get(id) ?? []), { table: `public.${tableName}`, column: columnName, count: 0, status: "BLOCKED", reason: `Institution-like column has unsupported ${dataType} type; value-to-ID matching was not attempted.` }]);
      continue;
    }
    const rows = await database.$queryRawUnsafe<Array<{ id: string; count: number }>>(`SELECT "${columnName}"::text AS id, count(*)::int AS count FROM public."${tableName}" WHERE "${columnName}"::text=ANY($1::text[]) GROUP BY "${columnName}"`, ids);
    for (const row of rows) {
      const reason = referencedTable ? `Institution-like reference points to public.${referencedTable}, not the application registry; it is not eligible for application cleanup.` : "Institution-scoped values exist without a foreign key to public.institutions. Ownership is plausible from the column name, but downstream references and deletion semantics need explicit review.";
      if (!referencedTable) dependentRows.get(row.id)?.push({ table: `public.${tableName}`, constraint: "NO_FOREIGN_KEY", count: row.count, onDelete: "NO ACTION (no FK)", category: "UNKNOWN", disposition: "BLOCKED", reason });
      unknownReferences.set(row.id, [...(unknownReferences.get(row.id) ?? []), { table: `public.${tableName}`, column: columnName, count: row.count, status: "BLOCKED", reason }]);
    }
  }
  const auditColumns = auditShape[0];
  const fkGraphEdges: ApplicationOnlyCleanupPreview["foreignKeyGraph"] = [];
  const reachableDepth = new Map<string, number>([["institutions", 0]]);
  let graphChanged = true;
  while (graphChanged) {
    graphChanged = false;
    for (const fk of allFkColumns) {
      const parentDepth = reachableDepth.get(fk.targetTable);
      if (parentDepth === undefined) continue;
      const depth = parentDepth + 1;
      const key = `${fk.targetTable}:${fk.tableName}:${fk.constraintName}`;
      if (!fkGraphEdges.some((edge) => `${edge.parentTable.slice("public.".length)}:${edge.childTable.slice("public.".length)}:${edge.constraint}` === key)) {
        const platformCrossing = platformOnlyTables.has(fk.tableName);
        fkGraphEdges.push({ parentTable: `public.${fk.targetTable}`, childTable: `public.${fk.tableName}`, constraint: fk.constraintName, onDelete: readableDeleteAction(fk.deleteAction), depth, scope: platformCrossing ? "PLATFORM_CROSS_BOUNDARY" : "APPLICATION", rowCountStatus: platformCrossing ? "CROSS_REGISTRY_UNVERIFIED" : depth === 1 ? "DIRECT_COUNTED" : "DOWNSTREAM_UNVERIFIED" });
      }
      if (!reachableDepth.has(fk.tableName)) { reachableDepth.set(fk.tableName, depth); graphChanged = true; }
    }
  }
  const sequence: ApplicationOnlyCleanupPreview["sequence"] = [
    { order: 1, step: "Lock and verify each exact ID in public.institutions", disposition: "PROPOSED", reason: "Application registry only. Missing rows block that target." },
    { order: 2, step: "Inventory direct and institution-like references, downstream foreign keys, and cross-tenant links", disposition: "PROPOSED", reason: "Direct application FK and matching scalar-column counts are read-only. A complete downstream row-count closure, external ownership, and auth-provider link verification are still required; unknown relationships block cleanup." },
    { order: 3, step: "Retain all public.audit_logs rows and existing JSON payloads", disposition: auditColumns?.institutionIdNullable && auditColumns.snapshotType === "jsonb" && auditColumns.snapshotNullable ? "RETAIN" : "BLOCKED", reason: "Before any detach, verify each audit snapshot contains institution ID and name. Existing application snapshot rows with missing identity block." },
    { order: 4, step: "Retain all public.users identities and authentication links", disposition: "RETAIN", reason: "All application identities are preserved. User-linked application rows and auth-provider records require an explicit, fresh dependency query before any association is detached." },
    { order: 5, step: "Resolve storage objects and external references", disposition: "BLOCKED", reason: "Database storage references do not establish ownership or retention state of external bucket objects." },
    { order: 6, step: "Remove approved application-owned leaf records, then parents", disposition: "BLOCKED", reason: "Preview provides counts only. Full downstream graph and explicit per-table approval are required before an executor can be designed." },
    { order: 7, step: "Remove exact rows from public.institutions last", disposition: "BLOCKED", reason: "Any retained or unverified application FK reference must abort the transaction." },
  ];
  return {
    mode: "APPLICATION_ONLY_PREVIEW",
    provenance: { freshness: "LIVE_READ_ONLY", generatedAt: new Date().toISOString(), databaseName: session.databaseName, schema: "public" },
    databaseName: session.databaseName,
    schema: "public",
    crossRegistryColumns: [...crossRegistryColumns].sort(),
    platformColumnsExcluded: [...platformColumnsExcluded].sort(),
    targetCount: ids.length,
    exactAllowlist: INSTITUTION_CLEANUP_TARGET_IDS,
    transactionStrategy: "A future executor must process the exact 25 IDs in one PostgreSQL transaction, validate every target and FK under locks, write only to public.institutions and approved application-owned tables, and roll back the entire batch on any mismatch, retained reference, unverified downstream edge, storage ambiguity, or audit snapshot failure.",
    sequence,
    institutions: ids.map((id) => {
      const app = appById.get(id);
      const audit = auditById.get(id);
      const users = usersById.get(id);
      const dependencies = dependentRows.get(id) ?? [];
      const blockers = [
        ...(!app ? ["Target ID is absent from public.institutions in this live preview."] : []),
        ...dependencies.filter(({ disposition }) => disposition === "BLOCKED").map(({ table, reason }) => `${table}: ${reason}`),
        ...(unknownReferences.get(id) ?? []).map(({ table, column, reason }) => `${table}.${column}: ${reason}`),
        ...(crossRegistryColumns.size ? ["Potential references to the separate platform Institution registry were discovered; mapping and row ownership are unverified and excluded from application cleanup."] : []),
        ...(users?.total ? ["User-linked child records and auth-provider identities are not inventoried; preserve users and block detachment until verified."] : []),
        ...(fkGraphEdges.some(({ rowCountStatus }) => rowCountStatus === "DOWNSTREAM_UNVERIFIED") && dependencies.some(({ disposition }) => disposition !== "RETAIN") ? ["Downstream FK edges exist in the application schema, but per-target child counts are unverified."] : []),
        ...(fkGraphEdges.some(({ rowCountStatus }) => rowCountStatus === "CROSS_REGISTRY_UNVERIFIED") ? ["A platform table is reachable in the FK graph; it is outside this cleanup and must not be changed."] : []),
        "External storage object ownership is unverified; this remains a cleanup blocker.",
        ...(auditColumns?.institutionIdNullable && auditColumns.snapshotType === "jsonb" && auditColumns.snapshotNullable ? [] : ["Audit institution reference/snapshot schema is not verified as nullable text FK plus nullable JSONB snapshot."]),
        ...((audit?.snapshotsMissingIdentity ?? 0) > 0 ? [`${audit?.snapshotsMissingIdentity} audit rows lack a complete institution ID/name snapshot.`] : []),
      ];
      const storageTables = dependencies.filter(({ table }) => /storage|upload|document|attachment|asset|file/i.test(table)).map(({ table }) => table);
      return {
        id,
        name: app?.name ?? null,
        exists: Boolean(app),
        registryStatus: app ? "APPLICATION_PRESENT" as const : "APPLICATION_MISSING" as const,
        dependentRows: dependencies,
        users: { total: users?.total ?? 0, superAdmins: users?.superAdmins ?? 0, platformAccountMatches: users?.platformAccountMatches ?? 0, preserveAll: true as const, reason: "All application user identities and auth-related rows are retained by this preview." },
        userLinkedRecords: { status: "NOT_INVENTORIED", reason: "Foreign keys referencing these users and non-FK user links were not counted by this preview. This is a mandatory blocker before detaching or deleting any account relationship." },
        authentication: { status: "NOT_INVENTORIED", reason: "Supabase auth.users/auth.identities and provider links were not queried. Preserve all accounts and block user detachment until this is verified." },
        audit: { count: audit?.count ?? 0, institutionIdNullable: Boolean(auditColumns?.institutionIdNullable), snapshotColumnJsonbNullable: auditColumns?.snapshotType === "jsonb" && Boolean(auditColumns.snapshotNullable), snapshotsWithIdentity: audit?.snapshotsWithIdentity ?? 0, snapshotsMissingIdentity: audit?.snapshotsMissingIdentity ?? 0, disposition: blockers.some((item) => item.includes("audit")) ? "BLOCKED" as const : "RETAIN" as const, reason: "Retain all audit rows and old/new JSON payloads. SetNull is allowed only with verified ID/name snapshots." },
        storage: { status: "REVIEW_REQUIRED" as const, databaseObjectReferences: "UNVERIFIED" as const, externalFileOwnership: "UNVERIFIED" as const, tables: storageTables, reason: "Database storage path references and external bucket ownership have not been verified. A zero direct-FK count cannot establish that no objects exist." },
        unknownReferences: unknownReferences.get(id) ?? [],
        blockers,
      };
    }),
    foreignKeyGraph: fkGraphEdges,
  };
}

/**
 * Read-only, count-only inventory for the exact allowlist. This does not perform
 * cleanup. Unknown FK references are reported as blockers rather than treated
 * as permission to cascade.
 */
export async function previewExactInstitutionCleanupBatch(database: RolePrismaClient): Promise<CleanupDryRunInstitution[]> {
  const ids = [...INSTITUTION_CLEANUP_TARGET_IDS];
  const [registryRows, connectionRows, tenantTables] = await Promise.all([
    database.$queryRawUnsafe<Array<{ registry: "platform" | "application"; id: string; name: string; code: string | null }>>(`
      SELECT 'platform'::text AS registry, id::text AS id, name::text AS name, code::text AS code
        FROM public."Institution" WHERE id::text = ANY($1::text[])
      UNION ALL
      SELECT 'application'::text AS registry, id::text AS id, name::text AS name, NULL::text AS code
        FROM public.institutions WHERE id::text = ANY($1::text[])
    `, ids),
    database.$queryRawUnsafe<Array<{ databaseName: string }>>(`SELECT current_database()::text AS "databaseName"`),
    database.$queryRawUnsafe<Array<{ schemaName: string; tableName: string; tenantColumn: string }>>(`
      SELECT DISTINCT n.nspname::text AS "schemaName", c.relname::text AS "tableName", a.attname::text AS "tenantColumn"
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid
       WHERE c.relkind IN ('r', 'p')
         AND n.nspname = 'public'
         AND a.attname IN ('institutionId', 'institution_id')
         AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY "schemaName", "tableName", "tenantColumn"
    `),
  ]);
  const platformById = new Map(registryRows.filter(({ registry }) => registry === "platform").map(({ id, name, code }) => [id, { id, name, code }]));
  const applicationById = new Map(registryRows.filter(({ registry }) => registry === "application").map(({ id, name, code }) => [id, { id, name, code: code as null }]));
  const databaseName = connectionRows[0]?.databaseName;
  if (!databaseName) throw new Error("Could not verify the active database for the cleanup dry-run.");
  const selectedConfig = getRoleDatabaseConfigSource("SUPER_ADMIN");
  const connectionConfig = selectedConfig === "SUPER_ADMIN_DATABASE_URL" || selectedConfig === "DATABASE_URL"
    ? selectedConfig
    : "UNCONFIGURED";
  const applicationSuperAdmins = await database.user.findMany({
    where: { institutionId: { in: ids }, OR: [{ platformRole: "SUPER_ADMIN" }, { role: "SUPER_ADMIN" }] },
    select: { id: true, institutionId: true },
  });
  const superAdminCounts = new Map<string, number>();
  for (const account of applicationSuperAdmins) if (account.institutionId) superAdminCounts.set(account.institutionId, (superAdminCounts.get(account.institutionId) ?? 0) + 1);

  const tableCounts = new Map<string, Map<string, number>>();
  for (const { schemaName, tableName, tenantColumn } of tenantTables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schemaName) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(tableName) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(tenantColumn)) {
      throw new Error("Database returned an unsafe relation identifier during cleanup dry-run.");
    }
    const qualified = `${schemaName}.${tableName}`;
    const countRows = await database.$queryRawUnsafe<Array<{ institutionId: string; count: number | bigint }>>(
      `SELECT "${tenantColumn}"::text AS "institutionId", count(*)::int AS count FROM "${schemaName}"."${tableName}" WHERE "${tenantColumn}"::text = ANY($1::text[]) GROUP BY "${tenantColumn}"`,
      ids,
    );
    tableCounts.set(`${qualified}.${tenantColumn}`, new Map(countRows.map((row) => [row.institutionId, Number(row.count)])));
  }

  const fkByInstitution = new Map<string, Awaited<ReturnType<typeof inspectInstitutionForeignKeys>>>();
  for (const id of ids) fkByInstitution.set(id, await inspectInstitutionForeignKeys(database, id, id));
  const downstreamByInstitution = new Map<string, Array<{ table: string; constraint: string; rows: number; deleteAction: string }>>();
  for (const id of ids) {
    const downstream = [] as Array<{ table: string; constraint: string; rows: number; deleteAction: string }>;
    const filteredParents: Array<{ table: string; column: string; ids: string[] }> = [
      { table: "InstitutionAdminInvitation", column: "institutionId", ids: [id] },
      { table: "MembershipRole", column: "institutionId", ids: [id] },
      { table: "InstitutionMembership", column: "institutionId", ids: [id] },
      { table: "SupportAccessSession", column: "institutionId", ids: [id] },
      { table: "division_memberships", column: "institutionId", ids: [id] },
      { table: "user_role_assignments", column: "institutionId", ids: [id] },
      { table: "Role", column: "institutionId", ids: [id] },
      { table: "InstitutionDeletionRequest", column: "institutionId", ids: [id] },
    ];
    const roles = await database.role.findMany({ where: { institutionId: id }, select: { id: true } });
    if (roles.length) filteredParents.push({ table: "RolePermission", column: "roleId", ids: roles.map(({ id: roleId }) => roleId) });
    for (const parent of filteredParents) {
      const references = await inspectFilteredRecordForeignKeys(database, parent.table, parent.column, parent.ids);
      downstream.push(...references);
    }
    downstreamByInstitution.set(id, downstream);
  }

  return ids.map((id) => {
    const platform = platformById.get(id);
    const application = applicationById.get(id);
    const registryStatus = compareCleanupRegistryIdentity(id, platform, application);

    const entries: CleanupDryRunEntry[] = [];
    for (const [tableColumn, counts] of tableCounts) {
      const count = counts.get(id) ?? 0;
      if (count === 0) continue;
      const table = tableColumn.slice(0, tableColumn.lastIndexOf("."));
      const classification = classifyTable(table);
      entries.push({ institutionId: id, table, source: "DIRECT_INSTITUTION_ROWS", count, ...classification });
    }
    for (const reference of fkByInstitution.get(id) ?? []) {
      const table = reference.table;
      const directEntry = entries.find((entry) => entry.table === table && entry.source === "DIRECT_INSTITUTION_ROWS");
      if (directEntry) {
        directEntry.foreignKeys ??= [];
        directEntry.foreignKeys.push({ constraint: reference.constraint, rows: reference.rows, onDelete: readableDeleteAction(reference.deleteAction) });
      } else {
        const classification = classifyTable(table);
        entries.push({
          institutionId: id,
          table,
          source: "REGISTRY_FOREIGN_KEY",
          count: reference.rows,
          disposition: classification.disposition === "RETAIN" ? "RETAIN" : "BLOCKED",
          reason: classification.disposition === "RETAIN"
            ? `${classification.reason} FK action ${reference.deleteAction} must be checked against snapshot/detachment behavior.`
            : "FK reference exists but no institutionId-scoped row inventory classifies its ownership; inspect before cleanup.",
          constraint: reference.constraint,
          onDelete: readableDeleteAction(reference.deleteAction),
          foreignKeys: [{ constraint: reference.constraint, rows: reference.rows, onDelete: readableDeleteAction(reference.deleteAction) }],
        });
      }
    }
    for (const reference of downstreamByInstitution.get(id) ?? []) {
      entries.push({
        institutionId: id,
        table: reference.table,
        source: "DOWNSTREAM_FOREIGN_KEY",
        count: reference.rows,
        disposition: "BLOCKED",
        reason: `Downstream FK rows reference explicitly managed child rows; dependency order and ownership require review before deletion (ON DELETE ${reference.deleteAction}).`,
        constraint: reference.constraint,
        onDelete: readableDeleteAction(reference.deleteAction),
      });
    }
    const protectedAdminCount = superAdminCounts.get(id) ?? 0;
    if (protectedAdminCount > 0) {
      entries.push({
        institutionId: id,
        table: "public.users (Super Admin accounts)",
        source: "DIRECT_INSTITUTION_ROWS",
        count: protectedAdminCount,
        disposition: "BLOCKED",
        reason: "Super Admin accounts are protected from institution cleanup; resolve the identity ownership before any operation.",
      });
    }
    if (registryStatus !== "MATCHED") {
      for (const entry of entries) {
        entry.disposition = "BLOCKED";
        entry.reason = `Registry validation status is ${registryStatus}; no target data may be changed. ${entry.reason}`;
      }
      entries.push({ institutionId: id, table: "registry mapping", source: "REGISTRY_VALIDATION", count: 1, disposition: "BLOCKED", reason: `Registry validation status is ${registryStatus}; no target data may be changed.` });
    }
    const idMapping = !platform || !application
      ? "MISSING"
      : platform.id === id && application.id === id && platform.id === application.id
        ? "MATCH"
        : "MISMATCH";
    return { id, name: platform?.name ?? application?.name ?? null, code: platform?.code ?? null, platformIdentity: platform ?? null, applicationIdentity: application ?? null, idMapping, registryStatus, databaseName, registrySchema: "public", connectionConfig, entries };
  });
}
