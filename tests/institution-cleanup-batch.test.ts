import "./helpers/server-only-shim";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  INSTITUTION_CLEANUP_TARGET_IDS,
  assertExactInstitutionCleanupTargetSet,
  compareCleanupRegistryIdentity,
  previewApplicationOnlyInstitutionCleanup,
  previewExactInstitutionCleanupBatch,
} from "../lib/super-admin/institution-cleanup-batch";
import { inspectFilteredRecordForeignKeys, inspectInstitutionForeignKeys } from "../lib/super-admin/deletion-foreign-keys";
import { getRoleDatabaseConfigSource, getSafeDatabaseConnectionDiagnostics } from "../lib/db/role-pools";
import { createSafeInstitutionCleanupExport } from "../lib/super-admin/institution-cleanup-export";
import type { RolePrismaClient } from "../lib/db/role-pools";

test("cleanup batch accepts only the exact 25-ID allowlist without duplicates", () => {
  assert.equal(INSTITUTION_CLEANUP_TARGET_IDS.length, 25);
  assert.equal(new Set(INSTITUTION_CLEANUP_TARGET_IDS).size, 25);
  assert.doesNotThrow(() => assertExactInstitutionCleanupTargetSet(INSTITUTION_CLEANUP_TARGET_IDS));
  assert.throws(() => assertExactInstitutionCleanupTargetSet(INSTITUTION_CLEANUP_TARGET_IDS.slice(1)), /exactly match/);
  assert.throws(() => assertExactInstitutionCleanupTargetSet([...INSTITUTION_CLEANUP_TARGET_IDS, INSTITUTION_CLEANUP_TARGET_IDS[0]]), /exactly match/);
  assert.throws(() => assertExactInstitutionCleanupTargetSet([...INSTITUTION_CLEANUP_TARGET_IDS.slice(1), "00000000-0000-4000-8000-000000000000"]), /exactly match/);
});

test("cleanup registry identity requires the exact ID in both registries", () => {
  const id = INSTITUTION_CLEANUP_TARGET_IDS[0];
  const platform = { id, name: "Alpha Academic Institute", code: "ALPHA-1" };
  assert.equal(compareCleanupRegistryIdentity(id, platform, { ...platform, code: null }), "MATCHED");
  assert.equal(compareCleanupRegistryIdentity(id, platform, undefined), "MISSING_APPLICATION");
  assert.equal(compareCleanupRegistryIdentity(id, undefined, platform), "MISSING_PLATFORM");
  assert.equal(compareCleanupRegistryIdentity(id, platform, { ...platform, name: "Different identity" }), "IDENTITY_MISMATCH");
  assert.equal(compareCleanupRegistryIdentity(id, platform, { ...platform, id: "11111111-1111-4111-8111-111111111111" }), "IDENTITY_MISMATCH");
});

test("Super Admin connection source is reported without exposing connection values", () => {
  assert.equal(getRoleDatabaseConfigSource("SUPER_ADMIN", { SUPER_ADMIN_DATABASE_URL: "private", DATABASE_URL: "fallback" }), "SUPER_ADMIN_DATABASE_URL");
  assert.equal(getRoleDatabaseConfigSource("SUPER_ADMIN", { DATABASE_URL: "private" }), null);
  assert.equal(getRoleDatabaseConfigSource("SUPER_ADMIN", {}), null);
  const diagnostics = getSafeDatabaseConnectionDiagnostics("SUPER_ADMIN", {
    SUPER_ADMIN_DATABASE_URL: "postgresql://postgres.qrlyvalbjtxavxmznfzz:secret-value@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require",
  });
  assert.deepEqual(diagnostics, {
    selectedVariable: "SUPER_ADMIN_DATABASE_URL",
    host: "aws-0-ap-south-1.pooler.supabase.com",
    port: 6543,
    database: "postgres",
    usernameFormat: "supabase-pooler-qualified",
    poolerMode: "transaction",
    pgbouncerParameter: "disabled",
    urlSslMode: "require",
    sslConfiguration: "tls-certificate-verification-disabled",
    cachedPrismaClient: false,
    errorCode: null,
  });
  assert.doesNotMatch(JSON.stringify(diagnostics), /secret-value|qrlyvalbjtxavxmznfzz/);
});

test("protected institution IDs cannot enter the exact cleanup allowlist", () => {
  assert.throws(() => assertExactInstitutionCleanupTargetSet([
    ...INSTITUTION_CLEANUP_TARGET_IDS.slice(1),
    "9b16966d-b271-4578-a26b-ecd6a1be51b9",
  ]), /exactly match/);
});

test("downstream FK inspection counts composite-key child rows for institution-owned links", async () => {
  const statements: string[] = [];
  const fakeDatabase = {
    $queryRawUnsafe: async (query: string) => {
      statements.push(query);
      if (statements.length === 1) return [{ referencingSchema: "public", referencingTable: "AuditExportLine", referencedTable: "MembershipRole", constraintName: "AuditExportLine_membershipRole_fkey", deleteAction: "c", localColumn: "membershipId", referencedColumn: "membershipId", ordinal: 1 }, { referencingSchema: "public", referencingTable: "AuditExportLine", referencedTable: "MembershipRole", constraintName: "AuditExportLine_membershipRole_fkey", deleteAction: "c", localColumn: "roleId", referencedColumn: "roleId", ordinal: 2 }];
      return [{ table: "public.AuditExportLine", constraint: "AuditExportLine_membershipRole_fkey", deleteAction: "c", count: 2 }];
    },
  } as unknown as RolePrismaClient;
  const references = await inspectFilteredRecordForeignKeys(fakeDatabase, "MembershipRole", "institutionId", [INSTITUTION_CLEANUP_TARGET_IDS[0]]);
  assert.deepEqual(references, [{ table: "public.AuditExportLine", constraint: "AuditExportLine_membershipRole_fkey", rows: 2, deleteAction: "c" }]);
  assert.equal(statements.length, 2);
  assert.match(statements[1], /parent_row\."institutionId"::text = ANY\(\$1::text\[\]\)/);
  assert.match(statements[1], /child_row\."membershipId" IS NOT DISTINCT FROM parent_row\."membershipId"/);
  assert.match(statements[1], /child_row\."roleId" IS NOT DISTINCT FROM parent_row\."roleId"/);
});

function registryRows(rows: Array<{ id: string; name: string; code: string | null }>) {
  return rows.flatMap((row) => [
    { registry: "platform", id: row.id, name: row.name, code: row.code },
    { registry: "application", id: row.id, name: row.name, code: null },
  ]);
}

test("batch dry-run uses explicit public registries and separates direct counts", async () => {
  const firstId = INSTITUTION_CLEANUP_TARGET_IDS[0];
  const rows = INSTITUTION_CLEANUP_TARGET_IDS.map((id, index) => ({ id, name: `Synthetic Institution ${index + 1}`, code: `SYN-${index + 1}` }));
  const statements: string[] = [];
  const fakeDatabase = {
    role: { findMany: async () => [] },
    user: { findMany: async () => [] },
    $queryRawUnsafe: async (query: string) => {
      statements.push(query);
      if (query.includes("FROM public.\"Institution\"")) return registryRows(rows);
      if (query.includes("current_database()")) return [{ databaseName: "synthetic_test" }];
      if (query.includes("FROM pg_class c")) return [{ schemaName: "public", tableName: "students", tenantColumn: "institutionId" }];
      if (query.includes("FROM pg_constraint constraint_row")) return [];
      return [{ institutionId: firstId, count: 7 }];
    },
  } as unknown as RolePrismaClient;
  const report = await previewExactInstitutionCleanupBatch(fakeDatabase);
  assert.equal(report.length, 25);
  assert.ok(report.every(({ registryStatus }) => registryStatus === "MATCHED"));
  assert.deepEqual(report[0].entries, [{ institutionId: firstId, table: "public.students", source: "DIRECT_INSTITUTION_ROWS", count: 7, disposition: "DELETE", reason: "Institution-scoped row candidate; downstream ownership and FK order must pass before execution." }]);
  assert.deepEqual(report.slice(1).map(({ entries }) => entries), Array.from({ length: 24 }, () => []));
  assert.ok(statements.every((query) => /^\s*SELECT\b/i.test(query)), "dry-run uses SELECT-only database queries");
  assert.match(statements[0], /FROM public\."Institution"/);
  assert.match(statements[0], /FROM public\.institutions/);
  assert.match(statements[2], /n\.nspname = 'public'/);
  assert.equal(report[0].databaseName, "synthetic_test");
  assert.equal(report[0].registrySchema, "public");
});

test("missing rows and different registry IDs are never inferred as a mapping", async () => {
  const id = INSTITUTION_CLEANUP_TARGET_IDS[0];
  const fakeDatabase = {
    role: { findMany: async () => [] },
    user: { findMany: async () => [] },
    $queryRawUnsafe: async (query: string) => {
      if (query.includes("FROM public.\"Institution\"")) return [
        { registry: "application", id, name: "Application identity", code: null },
        { registry: "platform", id: INSTITUTION_CLEANUP_TARGET_IDS[1], name: "Platform only", code: "P-2" },
        { registry: "platform", id: "11111111-1111-4111-8111-111111111111", name: "Similar name", code: "P-1" },
      ];
      if (query.includes("current_database()")) return [{ databaseName: "synthetic_test" }];
      return [];
    },
  } as unknown as RolePrismaClient;
  const report = await previewExactInstitutionCleanupBatch(fakeDatabase);
  assert.equal(report[0].registryStatus, "MISSING_PLATFORM");
  assert.equal(report[1].registryStatus, "MISSING_APPLICATION");
  assert.ok(report[0].entries.every(({ disposition }) => disposition === "BLOCKED"));
});

test("missing parent rows cannot count unrelated NULL audit references", async () => {
  const statements: string[] = [];
  const fakeDatabase = {
    $queryRawUnsafe: async (query: string) => {
      statements.push(query);
      if (statements.length === 1) return [{ referencingSchema: "public", referencingTable: "audit_logs", referencedTable: "institutions", constraintName: "audit_logs_institutionId_fkey", deleteAction: "n", localColumn: "institutionId", referencedColumn: "id", ordinal: 1 }];
      return [{ table: "public.audit_logs", constraint: "audit_logs_institutionId_fkey", deleteAction: "n", count: 0 }];
    },
  } as unknown as RolePrismaClient;
  const refs = await inspectInstitutionForeignKeys(fakeDatabase, "missing-application-id", "missing-platform-id");
  assert.deepEqual(refs, []);
  assert.match(statements[1], /\"institutionId\"::text = \(SELECT \"id\"::text/);
  assert.doesNotMatch(statements[1], /IS NOT DISTINCT FROM/);
});

test("a direct table count and its registry FK count appear once, with FK details attached", async () => {
  const id = INSTITUTION_CLEANUP_TARGET_IDS[0];
  const fakeDatabase = {
    role: { findMany: async () => [] },
    user: { findMany: async () => [] },
    $queryRawUnsafe: async (query: string) => {
      if (query.includes("FROM public.\"Institution\"")) return registryRows([{ id, name: "Synthetic", code: "S-1" }]);
      if (query.includes("current_database()")) return [{ databaseName: "synthetic_test" }];
      if (query.includes("FROM pg_class c")) return [{ schemaName: "public", tableName: "students", tenantColumn: "institutionId" }];
      if (query.includes("FROM pg_constraint constraint_row") && query.includes("parent.relname IN")) return [{ referencingSchema: "public", referencingTable: "students", referencedTable: "institutions", constraintName: "students_institutionId_fkey", deleteAction: "r", localColumn: "institutionId", referencedColumn: "id", ordinal: 1 }];
      if (query.includes("FROM pg_constraint constraint_row")) return [];
      if (query.includes("AS \"deleteAction\"")) return [{ table: "public.students", constraint: "students_institutionId_fkey", deleteAction: "r", count: 7 }];
      if (query.includes("FROM \"public\".\"students\"")) return [{ institutionId: id, count: 7 }];
      return [];
    },
  } as unknown as RolePrismaClient;
  const report = await previewExactInstitutionCleanupBatch(fakeDatabase);
  assert.equal(report[0].entries.length, 1);
  assert.equal(report[0].entries[0].count, 7);
  assert.deepEqual(report[0].entries[0].foreignKeys, [{ constraint: "students_institutionId_fkey", rows: 7, onDelete: "RESTRICT" }]);
});

test("application-only preview retains audit and user records without querying platform registry data", async () => {
  const id = INSTITUTION_CLEANUP_TARGET_IDS[0];
  const statements: string[] = [];
  const fakeDatabase = {
    $queryRawUnsafe: async (query: string) => {
      statements.push(query);
      if (query.includes("current_database()")) return [{ databaseName: "synthetic_test", schemaName: "public" }];
      if (query.includes("FROM public.institutions WHERE")) return [{ id, name: "Synthetic School" }];
      if (query.includes("information_schema.columns") && query.includes("snapshotType")) return [{ institutionIdNullable: true, snapshotType: "jsonb", snapshotNullable: true }];
      if (query.includes("FROM public.audit_logs WHERE")) return [{ id, count: 2, snapshotsWithIdentity: 2, snapshotsMissingIdentity: 0 }];
      if (query.includes("FROM public.users u")) return [{ id, total: 1, superAdmins: 0, platformAccountMatches: 0 }];
      // The no-FK tenant-column scan also contains a NOT EXISTS subquery over
      // pg_constraint, so match its owning pg_class query before FK catalog SQL.
      if (query.includes("FROM pg_class c") && query.includes("format_type")) return [{ tableName: "institution_divisions", columnName: "institutionId", dataType: "text", referencedTable: null, deleteAction: null }];
      if (query.includes("FROM pg_constraint fk")) return [{ tableName: "audit_logs", constraintName: "audit_logs_institutionId_fkey", deleteAction: "n", localColumn: "institutionId", referencedColumn: "id", targetTable: "institutions" }];
      if (query.includes('FROM public."audit_logs" child_row')) return [{ id, count: 2 }];
      if (query.includes('FROM public."institution_divisions"')) return [{ id, count: 1 }];
      return [];
    },
  } as unknown as RolePrismaClient;
  const plan = await previewApplicationOnlyInstitutionCleanup(fakeDatabase);
  assert.equal(plan.mode, "APPLICATION_ONLY_PREVIEW");
  assert.equal(plan.targetCount, 25);
  assert.equal(plan.provenance.freshness, "LIVE_READ_ONLY");
  assert.ok(Number.isFinite(Date.parse(plan.provenance.generatedAt)));
  assert.equal(plan.institutions[0].audit.count, 2);
  assert.equal(plan.institutions[0].audit.snapshotsWithIdentity, 2);
  assert.equal(plan.institutions[0].audit.disposition, "RETAIN");
  assert.equal(plan.institutions[0].users.total, 1);
  assert.equal(plan.institutions[0].users.preserveAll, true);
  assert.equal(plan.institutions[0].dependentRows.find(({ table }) => table === "public.audit_logs")?.onDelete, "SET NULL");
  assert.equal(plan.institutions[0].dependentRows.find(({ table }) => table === "public.institution_divisions")?.disposition, "BLOCKED");
  assert.equal(plan.institutions[0].dependentRows.find(({ table }) => table === "public.institution_divisions")?.count, 1);
  assert.equal(plan.institutions[1].dependentRows.some(({ table }) => table === "public.institution_divisions"), false, "unlinked tenant row is scoped only to its owning institution ID");
  assert.equal(plan.institutions[0].storage.status, "REVIEW_REQUIRED");
  assert.equal(plan.institutions[0].userLinkedRecords.status, "NOT_INVENTORIED");
  assert.equal(plan.institutions[0].authentication.status, "NOT_INVENTORIED");
  assert.equal(plan.institutions[0].storage.databaseObjectReferences, "UNVERIFIED");
  assert.equal(plan.institutions[0].unknownReferences[0].table, "public.institution_divisions");
  assert.ok(plan.institutions[0].blockers.some((message) => message.includes("External storage object ownership")));
  assert.ok(plan.foreignKeyGraph.every((edge) => ["DIRECT_COUNTED", "DOWNSTREAM_UNVERIFIED", "CROSS_REGISTRY_UNVERIFIED"].includes(edge.rowCountStatus)));
  assert.equal(plan.sequence[2].step, "Retain all public.audit_logs rows and existing JSON payloads");
  assert.match(plan.transactionStrategy, /roll back the entire batch/);
  const taintedPlan = Object.assign({}, plan, { connectionString: "postgresql://user:secret-password@db.example.com/postgres", accessToken: "private-token" }) as typeof plan;
  const exported = createSafeInstitutionCleanupExport(taintedPlan);
  const exportedJson = JSON.stringify(exported);
  assert.equal(exported.exactAllowlist.length, 25);
  assert.equal(exported.institutions.length, 25);
  assert.ok(exported.institutions[0].dependentRows.some(({ table }) => table === "public.institution_divisions"));
  assert.ok("audit" in exported.institutions[0] && "authentication" in exported.institutions[0] && "storage" in exported.institutions[0]);
  assert.equal("connectionString" in exported, false);
  assert.equal("accessToken" in exported, false);
  assert.doesNotMatch(exportedJson, /secret-password|private-token|postgresql:\/\//);
  assert.ok(statements.every((sql) => /^\s*SELECT\b/i.test(sql)));
  assert.ok(statements.every((sql) => !/FROM\s+public\."Institution"/i.test(sql)), "application-only plan never queries the platform Institution registry");
});

test("application-only preview blocks incomplete audit snapshots and propagates inventory failure", async () => {
  const id = INSTITUTION_CLEANUP_TARGET_IDS[0];
  const failingDatabase = {
    $queryRawUnsafe: async (query: string) => {
      if (query.includes("current_database()")) return [{ databaseName: "synthetic_test", schemaName: "public" }];
      if (query.includes("FROM public.institutions WHERE")) return [{ id, name: "Synthetic School" }];
      if (query.includes("information_schema.columns") && query.includes("snapshotType")) return [{ institutionIdNullable: true, snapshotType: "jsonb", snapshotNullable: true }];
      if (query.includes("FROM public.audit_logs WHERE")) return [{ id, count: 1, snapshotsWithIdentity: 0, snapshotsMissingIdentity: 1 }];
      if (query.includes("FROM public.users u")) return [{ id, total: 0, superAdmins: 0, platformAccountMatches: 0 }];
      if (query.includes("FROM pg_constraint fk")) return [];
      return [];
    },
  } as unknown as RolePrismaClient;
  const plan = await previewApplicationOnlyInstitutionCleanup(failingDatabase);
  assert.equal(plan.institutions[0].audit.disposition, "BLOCKED");
  assert.ok(plan.institutions[0].blockers.some((message) => message.includes("audit rows lack")));

  const failedInventoryDatabase = {
    $queryRawUnsafe: async () => { throw new Error("Synthetic catalog failure"); },
  } as unknown as RolePrismaClient;
  await assert.rejects(previewApplicationOnlyInstitutionCleanup(failedInventoryDatabase), /Synthetic catalog failure/);
});
