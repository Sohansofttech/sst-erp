import "./helpers/server-only-shim";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const repo = process.cwd();
const port = 55493;
const protectedIds = [
  "9b16966d-b271-4578-a26b-ecd6a1be51b9",
  "afd8a38e-2aae-416d-986c-b15105179f4b",
  "0772a46b-05dd-4ee7-beaa-f39e423bbf23",
];

function schemaStatements() {
  const sql = execFileSync(process.execPath, [path.join(repo, "node_modules", "prisma", "build", "index.js"), "migrate", "diff", "--from-empty", "--to-schema", path.join(repo, "prisma", "schema.prisma"), "--script"], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres` },
  });
  return sql.replace(/^\uFEFF/, "").split(/;\r?\n/).map((statement) => statement.trim()).filter(Boolean);
}

async function createIsolatedDb() {
  const pg = new PGlite();
  for (const statement of schemaStatements()) {
    try {
      await pg.exec(`${statement};`);
    } catch (error) {
      const e = error as { code?: string; message?: string };
      if (e.code === "42804" || e.message?.includes("cannot be implemented")) continue;
      throw error;
    }
  }
  const auditActorTypes = await pg.query<{ column_name: string; data_type: string; is_nullable: string }>(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name IN ('userId','actorUserId') ORDER BY column_name`);
  assert.deepEqual(auditActorTypes.rows, [
    { column_name: "actorUserId", data_type: "text", is_nullable: "YES" },
    { column_name: "userId", data_type: "text", is_nullable: "YES" },
  ], "Prisma AuditLog user references match the live PostgreSQL text columns");
  // These tables exist only in archived migration drafts, not in the active
  // application registry used by the deletion page.
  await pg.exec(`DROP TABLE "StudentGuardian"; DROP TABLE "Guardian"; DROP TABLE "FacultySubjectAssignment";`);
  // Recreate the inspected live nullability and FK behavior before running the
  // reviewed draft, then exercise the resulting schema through Prisma.
  await pg.exec(`ALTER TABLE public.users ALTER COLUMN "institutionId" SET NOT NULL; ALTER TABLE public.users DROP CONSTRAINT IF EXISTS "users_institutionId_fkey"; ALTER TABLE public.users ADD CONSTRAINT "users_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES public.institutions(id) ON DELETE CASCADE ON UPDATE CASCADE; ALTER TABLE public.audit_logs DROP COLUMN IF EXISTS "institutionSnapshot"; ALTER TABLE public.audit_logs ALTER COLUMN "institutionId" SET NOT NULL; ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS "audit_logs_institutionId_fkey"; ALTER TABLE public.audit_logs ADD CONSTRAINT "audit_logs_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES public.institutions(id) ON DELETE CASCADE ON UPDATE CASCADE;`);
  await pg.exec(`ALTER TABLE public."InstitutionSubscription" DROP CONSTRAINT IF EXISTS "InstitutionSubscription_institutionId_fkey"; ALTER TABLE public."InstitutionSubscription" DROP COLUMN IF EXISTS "institutionSnapshot"; ALTER TABLE public."InstitutionSubscription" ALTER COLUMN "institutionId" SET NOT NULL; ALTER TABLE public."InstitutionSubscription" ADD CONSTRAINT "InstitutionSubscription_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES public."Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE public."Invoice" DROP CONSTRAINT IF EXISTS "Invoice_institutionId_fkey"; ALTER TABLE public."Invoice" DROP COLUMN IF EXISTS "institutionSnapshot"; ALTER TABLE public."Invoice" ALTER COLUMN "institutionId" SET NOT NULL; ALTER TABLE public."Invoice" ADD CONSTRAINT "Invoice_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES public."Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;`);
  const liveSchemaSafety = await pg.query<{ table_name: string; is_nullable: string; data_type: string }>(`SELECT table_name, is_nullable, data_type FROM information_schema.columns WHERE table_schema='public' AND ((table_name='users' AND column_name='institutionId') OR (table_name='audit_logs' AND column_name='institutionId')) ORDER BY table_name`);
  const liveFkActions = await pg.query<{ relation: string; delete_action: string }>(`SELECT conrelid::regclass::text AS relation, confdeltype::text AS delete_action FROM pg_constraint WHERE contype='f' AND conrelid IN ('public.users'::regclass, 'public.audit_logs'::regclass) AND confrelid='public.institutions'::regclass ORDER BY relation`);
  if (liveSchemaSafety.rows.length !== 2 || liveSchemaSafety.rows.some(({ is_nullable }) => is_nullable !== "NO") || liveFkActions.rows.length !== 2 || liveFkActions.rows.some(({ delete_action }) => delete_action !== "c")) throw new Error("PGlite live-shape fixture no longer matches the inspected NOT NULL/CASCADE schema.");
  const migrationFixtureInstitutionId = "d1000000-0000-4000-8000-000000000001";
  const migrationFixtureAuditId = "d2000000-0000-4000-8000-000000000001";
  await pg.query(`INSERT INTO public.institutions ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt") VALUES ($1, 'Migration Backfill Fixture', 'migration-backfill-fixture', 'MBF1', 'COLLEGE', 'ACTIVE', true, NOW())`, [migrationFixtureInstitutionId]);
  await pg.query(`INSERT INTO public."Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt") VALUES ($1, 'Migration Backfill Fixture', 'MBF1', 'migration-backfill-fixture', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`, [migrationFixtureInstitutionId]);
  await pg.query(`INSERT INTO public.audit_logs ("id", "institutionId", "action", "entityType", "entityId", "oldValuesJson", "newValuesJson") VALUES ($1, $2, 'MIGRATION_BACKFILL_FIXTURE', 'Institution', $2, '{"old":"preserve"}', '{"new":"preserve"}')`, [migrationFixtureAuditId, migrationFixtureInstitutionId]);
  const retentionMigration = readFileSync(path.join(repo, "prisma", "migration-drafts", "20261216_institution_audit_retention", "migration.sql"), "utf8");
  await pg.exec(retentionMigration);
  const schemaSafety = await pg.query<{ table_name: string; column_name: string; is_nullable: string }>(`SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND ((table_name='users' AND column_name='institutionId') OR (table_name='audit_logs' AND column_name='institutionId')) ORDER BY table_name`);
  if (schemaSafety.rows.length !== 2 || schemaSafety.rows.some(({ is_nullable }) => is_nullable !== "YES")) throw new Error("Retention migration did not make user and audit institution links nullable.");
  const auditSnapshotColumn = await pg.query(`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='institutionSnapshot'`);
  if (auditSnapshotColumn.rows.length !== 1) throw new Error("Retention migration did not add the audit institution snapshot column.");
  const retainedFkActions = await pg.query<{ delete_action: string }>(`SELECT confdeltype::text AS delete_action FROM pg_constraint WHERE contype='f' AND conrelid IN ('public.users'::regclass, 'public.audit_logs'::regclass) AND confrelid='public.institutions'::regclass`);
  if (retainedFkActions.rows.length !== 2 || retainedFkActions.rows.some(({ delete_action }) => delete_action !== "n")) throw new Error("Retention migration did not replace both cascading institution FKs with SET NULL.");
  const backfilledAudit = await pg.query<{ institutionSnapshot: unknown; oldValuesJson: string; newValuesJson: string }>(`SELECT "institutionSnapshot", "oldValuesJson", "newValuesJson" FROM public.audit_logs WHERE "id"=$1`, [migrationFixtureAuditId]);
  assert.deepEqual(backfilledAudit.rows[0], {
    institutionSnapshot: { id: migrationFixtureInstitutionId, name: "Migration Backfill Fixture", code: "MBF1", status: "ACTIVE" },
    oldValuesJson: '{"old":"preserve"}',
    newValuesJson: '{"new":"preserve"}',
  }, "migration backfills institution identity while preserving old/new audit values");
  await pg.query(`INSERT INTO public."SubscriptionPlan" ("id", "code", "name", "price", "updatedAt") VALUES ('d3000000-0000-4000-8000-000000000001', 'MIGRATION_RETENTION_PLAN', 'Migration retention plan', 0, NOW())`);
  await pg.query(`INSERT INTO public."InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "createdAt", "updatedAt") VALUES ('d4000000-0000-4000-8000-000000000001', $1, 'd3000000-0000-4000-8000-000000000001', 'EXPIRED', NOW(), NOW(), NOW())`, [migrationFixtureInstitutionId]);
  await pg.query(`INSERT INTO public."SubscriptionEvent" ("id", "subscriptionId", "action", "details") VALUES ('d5000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000001', 'TEST', '{"preserve":true}'::jsonb)`);
  await pg.query(`INSERT INTO public."Invoice" ("id", "invoiceNumber", "institutionId", "subscriptionId", "subtotal", "tax", "total", "status", "createdAt", "updatedAt") VALUES ('d6000000-0000-4000-8000-000000000001', 'MIGRATION-RETENTION-INV', $1, 'd4000000-0000-4000-8000-000000000001', 100, 0, 100, 'PAID', NOW(), NOW())`, [migrationFixtureInstitutionId]);
  await pg.query(`INSERT INTO public."Payment" ("id", "invoiceId", "amount", "status", "createdAt", "updatedAt") VALUES ('d7000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 100, 'SUCCEEDED', NOW(), NOW())`);
  const billingRetentionMigration = readFileSync(path.join(repo, "prisma", "migration-drafts", "20261216_billing_institution_retention", "migration.sql"), "utf8");
  await pg.exec(billingRetentionMigration);
  const subscriptionBackfill = await pg.query<{ institutionSnapshot: unknown }>(`SELECT "institutionSnapshot" FROM public."InstitutionSubscription" WHERE "id"='d4000000-0000-4000-8000-000000000001'`);
  assert.deepEqual(subscriptionBackfill.rows[0]?.institutionSnapshot, { id: migrationFixtureInstitutionId, name: "Migration Backfill Fixture", code: "MBF1", status: "ACTIVE" });
  const invoiceBackfill = await pg.query<{ institutionSnapshot: unknown }>(`SELECT "institutionSnapshot" FROM public."Invoice" WHERE "id"='d6000000-0000-4000-8000-000000000001'`);
  assert.deepEqual(invoiceBackfill.rows[0]?.institutionSnapshot, { id: migrationFixtureInstitutionId, name: "Migration Backfill Fixture", code: "MBF1", status: "ACTIVE" });
  const billingRetentionShape = await pg.query<{ table_name: string; not_null: boolean; data_type: string; delete_action: string }>(`SELECT c.conrelid::regclass::text AS table_name, a.attnotnull AS not_null, pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type, c.confdeltype::text AS delete_action FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'institutionId' WHERE c.contype = 'f' AND c.conname IN ('InstitutionSubscription_institutionId_fkey', 'Invoice_institutionId_fkey') ORDER BY table_name`);
  assert.deepEqual(billingRetentionShape.rows, [
    { table_name: '"InstitutionSubscription"', not_null: false, data_type: "uuid", delete_action: "n" },
    { table_name: '"Invoice"', not_null: false, data_type: "uuid", delete_action: "n" },
  ], "billing institution references remain UUID nullable columns with ON DELETE SET NULL");
  // Exercise the proposed production contract: nullable references with the
  // existing RESTRICT FKs still require explicit snapshot-before-detach logic.
  await pg.exec(`ALTER TABLE public."InstitutionSubscription" DROP CONSTRAINT "InstitutionSubscription_institutionId_fkey"; ALTER TABLE public."InstitutionSubscription" ADD CONSTRAINT "InstitutionSubscription_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES public."Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE public."Invoice" DROP CONSTRAINT "Invoice_institutionId_fkey"; ALTER TABLE public."Invoice" ADD CONSTRAINT "Invoice_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES public."Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;`);
  const proposedRetentionShape = await pg.query<{ table_name: string; not_null: boolean; delete_action: string }>(`SELECT c.conrelid::regclass::text AS table_name, a.attnotnull AS not_null, c.confdeltype::text AS delete_action FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'institutionId' WHERE c.contype = 'f' AND c.conname IN ('InstitutionSubscription_institutionId_fkey', 'Invoice_institutionId_fkey') ORDER BY table_name`);
  assert.deepEqual(proposedRetentionShape.rows, [
    { table_name: '"InstitutionSubscription"', not_null: false, delete_action: "r" },
    { table_name: '"Invoice"', not_null: false, delete_action: "r" },
  ], "the deletion path is verified with nullable institution IDs and retained RESTRICT foreign keys");
  const retainedBilling = await pg.query<{ subscriptions: number; events: number; invoices: number; payments: number }>(`SELECT (SELECT count(*)::int FROM public."InstitutionSubscription" WHERE "id"='d4000000-0000-4000-8000-000000000001') AS subscriptions, (SELECT count(*)::int FROM public."SubscriptionEvent" WHERE "id"='d5000000-0000-4000-8000-000000000001') AS events, (SELECT count(*)::int FROM public."Invoice" WHERE "id"='d6000000-0000-4000-8000-000000000001') AS invoices, (SELECT count(*)::int FROM public."Payment" WHERE "id"='d7000000-0000-4000-8000-000000000001') AS payments`);
  assert.deepEqual(retainedBilling.rows[0], { subscriptions: 1, events: 1, invoices: 1, payments: 1 }, "billing retention migration preserves all fixture records");
  await pg.exec(`DELETE FROM public."Payment" WHERE "id"='d7000000-0000-4000-8000-000000000001'; DELETE FROM public."Invoice" WHERE "id"='d6000000-0000-4000-8000-000000000001'; DELETE FROM public."SubscriptionEvent" WHERE "id"='d5000000-0000-4000-8000-000000000001'; DELETE FROM public."InstitutionSubscription" WHERE "id"='d4000000-0000-4000-8000-000000000001'; DELETE FROM public."SubscriptionPlan" WHERE "id"='d3000000-0000-4000-8000-000000000001'; DELETE FROM public."Institution" WHERE "id"='d1000000-0000-4000-8000-000000000001'; DELETE FROM public.institutions WHERE "id"='d1000000-0000-4000-8000-000000000001'`);
  await pg.exec(`CREATE TABLE public."SafeDeletionUnmodelledDependency" ("id" uuid PRIMARY KEY, "institution_id" uuid NOT NULL REFERENCES public."Institution"("id") ON DELETE CASCADE); CREATE TABLE public."SafeDeletionMembershipRoleChild" ("id" uuid PRIMARY KEY, "membershipId" uuid NOT NULL, "roleId" uuid NOT NULL, FOREIGN KEY ("membershipId", "roleId") REFERENCES public."MembershipRole"("membershipId", "roleId") ON DELETE CASCADE); CREATE TABLE public."SafeDeletionRolePermissionChild" ("id" uuid PRIMARY KEY, "roleId" uuid NOT NULL, "permissionId" uuid NOT NULL, FOREIGN KEY ("roleId", "permissionId") REFERENCES public."RolePermission"("roleId", "permissionId") ON DELETE CASCADE)`);
  await pg.exec(`CREATE ROLE erp_super_admin; CREATE ROLE safe_deletion_test_login LOGIN PASSWORD 'isolated-test-password'; GRANT erp_super_admin TO safe_deletion_test_login; GRANT USAGE ON SCHEMA public TO erp_super_admin; GRANT SELECT ON ALL TABLES IN SCHEMA public TO erp_super_admin; GRANT INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO erp_super_admin; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_super_admin;`);
  const server = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port, idleTimeout: 0, maxConnections: 10 });
  await server.start();
  process.env.DATABASE_URL = `postgresql://safe_deletion_test_login:isolated-test-password@127.0.0.1:${port}/postgres?sslmode=disable`;
  process.env.SUPER_ADMIN_DATABASE_URL = process.env.DATABASE_URL;
  return { pg, server };
}

test("Safe Deletion retains Chaituuu history, rolls back blockers and directly deletes one eligible institution", async () => {
  const { pg, server } = await createIsolatedDb();
  try {
    const appIds = [...protectedIds, "e813e4e4-cdd4-4c8f-8f6e-7a5f86db16ad", "a7ca3a1a-f15e-4f1f-a8f1-acff85dd9b89", "a7ca3a1a-f15e-4f1f-a8f1-acff85dd9b88"];
    const labels = ["Protected One", "Protected Two", "Protected Three", "Populated Test Academy", "Chaituuu", "Disposable Test Academy"];
    const codes = ["SAFE0", "SAFE1", "SAFE2", "SAFE3", "CH108", "DISP1"];
    for (let i = 0; i < appIds.length; i++) {
      const id = appIds[i];
      const status = i === 4 ? "SUSPENDED" : "ACTIVE";
      await pg.query(`INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt") VALUES ($1, $2, $3, $4, 'COLLEGE', $5, true, NOW())`, [id, labels[i], `safe-${i}`, codes[i], status]);
      await pg.query(`INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt") VALUES ($1, $2, $3, $4, 'COLLEGE', $5, 'COMPLETED', 'ACTIVATED', NOW())`, [id, labels[i], codes[i], `safe-${i}`, status]);
    }
    const requesterId = "e0111e11-1111-4111-8111-111111111111";
    const approverId = "e0222e22-2222-4222-8222-222222222222";
    const guardianUserId = "e0555e55-5555-4555-8555-555555555555";
    await pg.query(`INSERT INTO "User" ("id", "name", "email", "platformRole", "updatedAt") VALUES ($1, 'Requester', 'requester@integration.test', 'SUPER_ADMIN', NOW()), ($2, 'Approver', 'approver@integration.test', 'SUPER_ADMIN', NOW()), ($3, 'Guardian', 'guardian@integration.test', 'NONE', NOW())`, [requesterId, approverId, guardianUserId]);
    const disposableInstitutionId = appIds[5];
    const chaituuuAppUserId = "a1000000-0000-4000-8000-000000000001";
    await pg.query(`INSERT INTO "users" ("id", "email", "platformRole", "institutionId", "role", "updatedAt") VALUES ($1, 'disposable-admin@integration.test', 'NONE', $2, 'ADMIN', NOW()), ($3, 'guardian@integration.test', 'NONE', $4, 'PARENT', NOW())`, [chaituuuAppUserId, disposableInstitutionId, guardianUserId, appIds[3]]);
    const { getSession } = await import("../lib/auth/session");
    const { hasSuperAdminRole } = await import("../lib/super-admin/authorization");
    assert.equal(await getSession(), null, "an unauthenticated request has no session");
    assert.equal(await hasSuperAdminRole(guardianUserId), false, "a database user without a Super Admin role is not authorized");
    const actionSource = readFileSync(path.join(repo, "app", "super-admin", "(protected)", "[section]", "actions.ts"), "utf8");
    const deletionActionSource = actionSource.slice(actionSource.indexOf("export async function deleteInstitution"), actionSource.indexOf("export async function recoverInstitutionArchive"));
    assert.ok(deletionActionSource.indexOf("await requireSuperAdmin()") >= 0 && deletionActionSource.indexOf("await requireSuperAdmin()") < deletionActionSource.indexOf("permanentlyDeleteInstitution("), "the direct server action authenticates and verifies its Super Admin actor before deletion");
    assert.equal(deletionActionSource.includes("institutionDeletionRequest.create"), false, "direct deletion does not create approval queue records");
    const deletionPanelSource = readFileSync(path.join(repo, "components", "super-admin", "safe-deletion-panel.tsx"), "utf8");
    assert.doesNotMatch(deletionPanelSource, /Pending independent approvals|Requester cannot approve|Approve and delete/);
    assert.match(deletionPanelSource, /Institution deleted successfully\./, "the client uses the requested concise success message");
    assert.match(deletionPanelSource, /role="dialog" aria-modal="true"/, "deletion requires an accessible final confirmation dialog");
    assert.match(deletionPanelSource, /Type <strong>\{selected\.name\}<\/strong> exactly to confirm/, "confirmation displays the exact canonical institution name");
    assert.match(deletionPanelSource, /setShowConfirmation\(true\)/, "the initial delete action opens the confirmation dialog before submitting");
    assert.doesNotMatch(deletionPanelSource, /public\.SubscriptionEvent|Deletion is blocked when retained records/, "routine UI feedback does not expose dependency table details");
    await pg.query(`INSERT INTO "students" ("id", "institutionId", "rollNumber", "admissionNumber", "firstName", "lastName", "updatedAt") VALUES ('student-safe-1', $1, 'R-1', 'A-1', 'Historical', 'Student', NOW())`, [appIds[3]]);
    const guardianAccountId = "e0666e66-6666-4666-8666-666666666666";
    await pg.query(`INSERT INTO "guardian_accounts" ("id", "institutionId", "userId", "fullName", "phone", "relationship") VALUES ($1, $2, $3, 'Linked Guardian', '9000000000', 'PARENT')`, [guardianAccountId, appIds[3], guardianUserId]);
    await pg.query(`INSERT INTO "guardian_links" ("id", "institutionId", "guardianAccountId", "studentId", "relationship") VALUES ('e0777e77-7777-4777-8777-777777777777', $1, $2, 'student-safe-1', 'PARENT')`, [appIds[3], guardianAccountId]);
    await pg.query(`INSERT INTO "fee_invoices" ("id", "institutionId", "studentId", "invoiceNumber", "title", "totalAmount", "outstandingAmount", "dueDate", "updatedAt") VALUES ('e0333e33-3333-4333-8333-333333333333', $1, 'student-safe-1', 'INV-1', 'Retained invoice', 100, 100, NOW(), NOW())`, [appIds[3]]);

    const targetMembershipId = "a2000000-0000-4000-8000-000000000001";
    const targetRoleId = "a3000000-0000-4000-8000-000000000001";
    const permissionId = "a4000000-0000-4000-8000-000000000001";
    const targetSubscriptionId = "a5000000-0000-4000-8000-000000000001";
    const planId = "a6000000-0000-4000-8000-000000000001";
    const targetInvitationId = "a7000000-0000-4000-8000-000000000001";
    await pg.query(`INSERT INTO "InstitutionAdminInvitation" ("id", "institutionId", "platformUserId", "email", "tokenHash", "expiresAt", "updatedAt") VALUES ($1, $2, $3, 'disposable-admin@integration.test', 'target-invite-hash', NOW() + INTERVAL '1 day', NOW())`, [targetInvitationId, disposableInstitutionId, requesterId]);
    await pg.query(`INSERT INTO "InstitutionMembership" ("id", "userId", "institutionId", "status", "updatedAt") VALUES ($1, $2, $3, 'ACTIVE', NOW())`, [targetMembershipId, requesterId, disposableInstitutionId]);
    await pg.query(`INSERT INTO "Role" ("id", "institutionId", "name", "code", "updatedAt") VALUES ($1, $2, 'Disposable Academy Admin', 'DISPOSABLE_ADMIN', NOW())`, [targetRoleId, disposableInstitutionId]);
    await pg.query(`INSERT INTO "MembershipRole" ("membershipId", "roleId", "institutionId") VALUES ($1, $2, $3)`, [targetMembershipId, targetRoleId, disposableInstitutionId]);
    await pg.query(`INSERT INTO "Permission" ("id", "name", "code") VALUES ($1, 'Manage test institution', 'SAFE_DELETE_TEST_MANAGE')`, [permissionId]);
    await pg.query(`INSERT INTO "RolePermission" ("roleId", "permissionId") VALUES ($1, $2)`, [targetRoleId, permissionId]);
    await pg.query(`INSERT INTO "user_role_assignments" ("id", "userId", "roleId", "institutionId") VALUES ('a8000000-0000-4000-8000-000000000001', $1, $2, $3)`, [chaituuuAppUserId, targetRoleId, disposableInstitutionId]);
    for (const sessionId of ["a9000000-0000-4000-8000-000000000001", "a9000000-0000-4000-8000-000000000002", "a9000000-0000-4000-8000-000000000003"]) {
      await pg.query(`INSERT INTO "SupportAccessSession" ("id", "institutionId", "requestedById", "reason", "allowedActions", "expiresAt") VALUES ($1, $2, $3, 'Disposable test support access', '[]'::jsonb, NOW() + INTERVAL '1 hour')`, [sessionId, disposableInstitutionId, requesterId]);
    }
    await pg.query(`INSERT INTO "SubscriptionPlan" ("id", "code", "name", "price", "updatedAt") VALUES ($1, 'SAFE_DELETE_PLAN', 'Safe deletion fixture', 0, NOW())`, [planId]);
    await pg.query(`INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, 'ACTIVE', NOW(), NOW(), NOW())`, [targetSubscriptionId, disposableInstitutionId, planId]);
    const chaituuuSubscriptionId = "a5100000-0000-4000-8000-000000000001";
    await pg.query(`INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, 'EXPIRED', NOW(), NOW(), NOW())`, [chaituuuSubscriptionId, appIds[4], planId]);
    for (const [index, action] of ["TRIAL_ASSIGNED", "TRIAL_EXPIRED", "TRIAL_EXPIRED"].entries()) {
      await pg.query(`INSERT INTO "SubscriptionEvent" ("id", "subscriptionId", "action", "details") VALUES ($1, $2, $3, '{"retained":true}'::jsonb)`, [`a5200000-0000-4000-8000-00000000000${index + 1}`, chaituuuSubscriptionId, action]);
    }
    const chaituuuInvoiceId = "a5300000-0000-4000-8000-000000000001";
    await pg.query(`INSERT INTO "Invoice" ("id", "invoiceNumber", "institutionId", "subscriptionId", "description", "subtotal", "tax", "total", "status", "createdAt", "updatedAt") VALUES ($1, 'CHAI-INV-1', $2, $3, 'Retained Chaituuu invoice', 250, 0, 250, 'PAID', NOW(), NOW())`, [chaituuuInvoiceId, appIds[4], chaituuuSubscriptionId]);
    await pg.query(`INSERT INTO "Payment" ("id", "invoiceId", "amount", "status", "paidAt", "createdAt", "updatedAt") VALUES ('a5400000-0000-4000-8000-000000000001', $1, 250, 'SUCCEEDED', NOW(), NOW(), NOW())`, [chaituuuInvoiceId]);
    const retainedSubscriptionId = "ab000000-0000-4000-8000-000000000001";
    const retainedInvoiceId = "ab100000-0000-4000-8000-000000000001";
    await pg.query(`INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, 'ACTIVE', NOW(), NOW(), NOW())`, [retainedSubscriptionId, appIds[3], planId]);
    await pg.query(`INSERT INTO "Invoice" ("id", "invoiceNumber", "institutionId", "subscriptionId", "description", "subtotal", "tax", "total", "status", "createdAt", "updatedAt") VALUES ($1, 'SAFE-INV-1', $2, $3, 'Retained test invoice', 150, 0, 150, 'PAID', NOW(), NOW())`, [retainedInvoiceId, appIds[3], retainedSubscriptionId]);
    await pg.query(`INSERT INTO "Payment" ("id", "invoiceId", "amount", "status", "paidAt", "createdAt", "updatedAt") VALUES ('ab200000-0000-4000-8000-000000000001', $1, 150, 'SUCCEEDED', NOW(), NOW(), NOW())`, [retainedInvoiceId]);
    await pg.query(`INSERT INTO "SubscriptionEvent" ("id", "subscriptionId", "action", "details") VALUES ('ab300000-0000-4000-8000-000000000001', $1, 'PAYMENT_RECORDED', '{"fixture":true}'::jsonb)`, [retainedSubscriptionId]);
    await pg.query(`INSERT INTO "audit_logs" ("id", "institutionId", "action", "entityType", "entityId", "oldValuesJson", "newValuesJson", "institutionSnapshot") VALUES ('ac000000-0000-4000-8000-000000000001', $1, 'TEST_RECORD', 'Institution', $2, '{"before":"keep"}', '{"after":"keep"}', '{"legacy":"keep","name":"Historical Name"}'::jsonb)`, [disposableInstitutionId, disposableInstitutionId]);
    await pg.query(`INSERT INTO "AuditLog" ("id", "institutionId", "userId", "action", "entity", "entityId", "metadata") VALUES ('ac100000-0000-4000-8000-000000000001', $1, $2, 'TEST_RECORD', 'Institution', $3::text, '{"kept":true,"institutionSnapshot":{"legacy":"keep","name":"Historical Name"}}'::jsonb)`, [disposableInstitutionId, requesterId, disposableInstitutionId]);

    const { getSuperAdminDb } = await import("../lib/super-admin/prisma");
    const db = getSuperAdminDb();
    const { loadDeletionInstitutions } = await import("../lib/super-admin/deletion-institutions");
    const records = await loadDeletionInstitutions("safe-deletion-integration", db);
    assert.equal(records.length, 6, "platform institution list returns database records");
    assert.ok(records.every((record) => record.mappingStatus === "MATCHED" && record.dependencyError === null), "both registry identities match without querying optional dependency tables");
    for (const protectedId of protectedIds) assert.ok(records.some((record) => record.id === protectedId));
    const target = records.find((record) => record.id === appIds[5]);
    assert.ok(target);
    assert.equal(target.mappingStatus, "MATCHED");
    assert.equal(target.dependencyError, null);

    const permissionFailingDb = new Proxy(db, {
      get(targetDb, property, receiver) {
        if (property === "institution") {
          const delegate = Reflect.get(targetDb, property, receiver);
          return new Proxy(delegate, { get(targetDelegate, method, delegateReceiver) {
            if (method === "findMany") return () => Promise.reject(Object.assign(new Error("permission denied for table institutions"), { code: "42501" }));
            return Reflect.get(targetDelegate, method, delegateReceiver);
          } });
        }
        return Reflect.get(targetDb, property, receiver);
      },
    });
    const capturedRegistryErrors: unknown[][] = [];
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => { capturedRegistryErrors.push(args); };
    let unmappedRecords: Awaited<ReturnType<typeof loadDeletionInstitutions>>;
    try {
      unmappedRecords = await loadDeletionInstitutions("safe-deletion-registry-permission-check", permissionFailingDb);
    } finally {
      console.error = originalConsoleError;
    }
    assert.equal(unmappedRecords.length, 6, "registry mapping failure does not blank the institution list");
    assert.ok(unmappedRecords.every((record) => record.mappingStatus === "CHECK_FAILED" && record.dependencyError?.includes("denied access")), "mapping failures remain visible and prevent deletion");
    assert.equal(capturedRegistryErrors.length, 1, "the permission error comes from the deliberate isolated failure proxy");
    assert.match(String(capturedRegistryErrors[0][1]), /safe-deletion-registry-permission-check/);

    const { permanentlyDeleteInstitution } = await import("../lib/super-admin/deletion-workflow");
    for (const institutionId of protectedIds) {
      await assert.rejects(() => permanentlyDeleteInstitution(db, { institutionId, reason: "Protected institutions must never be deleted.", actingSuperAdminId: requesterId, confirmedInstitutionName: labels[protectedIds.indexOf(institutionId)] }), /protected/);
    }
    const chaituuuDeletionInput = { institutionId: appIds[4], reason: "Remove Chaituuu while preserving its subscription history.", actingSuperAdminId: requesterId, confirmedInstitutionName: labels[4] };
    const chaituuuDeletion = await permanentlyDeleteInstitution(db, chaituuuDeletionInput);
    assert.equal(chaituuuDeletion.institutionId, appIds[4]);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "SubscriptionEvent" WHERE "subscriptionId"::text = $1::text`, chaituuuSubscriptionId))[0].n, 3, "all three Chaituuu subscription events survive institution deletion");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "InstitutionSubscription" WHERE "id"::text = $1::text AND "institutionId" IS NULL AND "institutionSnapshot"->>'id' = $2`, chaituuuSubscriptionId, appIds[4]))[0].n, 1, "Chaituuu subscription retains its identity snapshot after detachment");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Invoice" WHERE "id"::text = $1::text AND "institutionId" IS NULL AND "institutionSnapshot"->>'id' = $2`, chaituuuInvoiceId, appIds[4]))[0].n, 1, "Chaituuu invoice retains its identity snapshot after detachment");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Payment" WHERE "invoiceId"::text = $1::text`, chaituuuInvoiceId))[0].n, 1, "Chaituuu payment remains linked to its retained invoice");
    const { getHistoricalInstitutionName } = await import("../lib/billing/institution-snapshot");
    assert.equal(getHistoricalInstitutionName(null, { id: appIds[4], name: labels[4] }), "Chaituuu", "billing history displays its institution snapshot after detachment");
    const chaituuuCompletion = await db.platformAuditLog.findFirst({ where: { action: "INSTITUTION_PERMANENTLY_DELETED", entityId: appIds[4] }, select: { institutionId: true, userId: true, metadata: true } });
    assert.equal(chaituuuCompletion?.institutionId, null);
    assert.equal(chaituuuCompletion?.userId, requesterId, "deletion audit keeps the acting Super Admin");
    assert.equal((chaituuuCompletion?.metadata as { reason?: string } | null)?.reason, chaituuuDeletionInput.reason, "deletion reason remains in the platform audit log");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Institution" WHERE "id"::text = $1::text`, appIds[4]))[0].n, 0, "Chaituuu is removed from the platform registry");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "institutions" WHERE "id"::text = $1::text`, appIds[4]))[0].n, 0, "Chaituuu is removed from the application registry");
    const populated = appIds[3];
    await assert.rejects(() => permanentlyDeleteInstitution(db, { institutionId: populated, reason: "This has retained academic and financial records.", actingSuperAdminId: requesterId, confirmedInstitutionName: labels[3] }), /public\.fee_invoices.*public\.students.*No records were deleted/);
    const rollbackId = appIds[5];
    const deletionInput = { institutionId: rollbackId, reason: "This disposable fixture is reviewed for permanent removal.", actingSuperAdminId: requesterId, confirmedInstitutionName: labels[5] };
    await assert.rejects(() => permanentlyDeleteInstitution(db, { ...deletionInput, reason: "Too short" }), /between 20 and 2000 characters/);
    await assert.rejects(() => permanentlyDeleteInstitution(db, { ...deletionInput, confirmedInstitutionName: "Wrong name" }), /does not exactly match/);
    await db.institution.update({ where: { id: rollbackId }, data: { name: "Mismatched Registry Fixture" } });
    await assert.rejects(() => permanentlyDeleteInstitution(db, deletionInput), /registries do not match/);
    await db.institution.update({ where: { id: rollbackId }, data: { name: labels[5] } });
    await pg.query(`INSERT INTO public."SafeDeletionMembershipRoleChild" ("id", "membershipId", "roleId") VALUES ('a5700000-0000-4000-8000-000000000001', $1, $2)`, [targetMembershipId, targetRoleId]);
    await assert.rejects(() => permanentlyDeleteInstitution(db, deletionInput), /downstream references remain.*SafeDeletionMembershipRoleChild/);
    assert.equal(await db.institutionAdminInvitation.count({ where: { institutionId: rollbackId } }), 1, "a downstream membership-role reference rolls back earlier invitation cleanup");
    assert.equal((await db.institutionMembership.findUnique({ where: { id: targetMembershipId }, select: { institutionId: true } }))?.institutionId, rollbackId, "membership survives a blocked downstream deletion");
    await pg.query(`DELETE FROM public."SafeDeletionMembershipRoleChild" WHERE "id"='a5700000-0000-4000-8000-000000000001'`);

    await pg.query(`INSERT INTO public."SafeDeletionRolePermissionChild" ("id", "roleId", "permissionId") VALUES ('a5800000-0000-4000-8000-000000000001', $1, $2)`, [targetRoleId, permissionId]);
    await assert.rejects(() => permanentlyDeleteInstitution(db, deletionInput), /downstream references remain.*SafeDeletionRolePermissionChild/);
    assert.equal(await db.institutionAdminInvitation.count({ where: { institutionId: rollbackId } }), 1, "a downstream role-permission reference rolls back all prior cleanup");
    assert.equal((await db.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: targetRoleId, permissionId } }, select: { roleId: true } }))?.roleId, targetRoleId, "role-permission link survives a blocked downstream deletion");
    await pg.query(`DELETE FROM public."SafeDeletionRolePermissionChild" WHERE "id"='a5800000-0000-4000-8000-000000000001'`);

    const checkoutInvoiceId = "a5500000-0000-4000-8000-000000000001";
    await pg.query(`INSERT INTO public."Invoice" ("id", "invoiceNumber", "institutionId", "description", "subtotal", "tax", "total", "status", "createdAt", "updatedAt") VALUES ($1, 'CHECKOUT-BLOCK-1', $2, 'Checkout blocker fixture', 0, 0, 0, 'DRAFT', NOW(), NOW())`, [checkoutInvoiceId, rollbackId]);
    await pg.query(`INSERT INTO public."SubscriptionCheckoutRequest" ("id", "institutionId", "requestedByUserId", "idempotencyKeyHash", "requestHash", "intentHash", "invoiceId", "updatedAt") VALUES ('a5600000-0000-4000-8000-000000000001', $1, $2, repeat('a', 64), repeat('b', 64), repeat('c', 64), $3, NOW())`, [rollbackId, chaituuuAppUserId, checkoutInvoiceId]);
    await assert.rejects(() => permanentlyDeleteInstitution(db, deletionInput), /checkout requests.*No records were changed/);
    assert.equal(await db.institutionAdminInvitation.count({ where: { institutionId: rollbackId } }), 1, "checkout blocker rolls back earlier disposable cleanup");
    assert.equal((await db.invoice.findUnique({ where: { id: checkoutInvoiceId }, select: { institutionId: true } }))?.institutionId, rollbackId, "checkout invoice and its institution relation remain intact");
    await pg.query(`DELETE FROM public."SubscriptionCheckoutRequest" WHERE "invoiceId" = $1`, [checkoutInvoiceId]);
    await pg.query(`DELETE FROM public."Invoice" WHERE "id" = $1`, [checkoutInvoiceId]);
    await db.$executeRawUnsafe(`INSERT INTO public."SafeDeletionUnmodelledDependency" ("id", "institution_id") VALUES ('e0999e99-9999-4999-8999-999999999999', $1::uuid)`, rollbackId);
    await assert.rejects(() => permanentlyDeleteInstitution(db, deletionInput), /public\.SafeDeletionUnmodelledDependency.*row\(s\) reference the selected institution; ON DELETE CASCADE is not permitted by the reviewed cleanup policy/);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Institution" WHERE "id"::text = $1::text`, rollbackId))[0].n, 1);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "institutions" WHERE "id"::text = $1::text`, rollbackId))[0].n, 1);
    await db.$executeRawUnsafe(`DELETE FROM public."SafeDeletionUnmodelledDependency" WHERE "institution_id"::text = $1::text`, rollbackId);
    const duplicateSubmissions = await Promise.allSettled([
      permanentlyDeleteInstitution(db, deletionInput),
      permanentlyDeleteInstitution(db, deletionInput),
    ]);
    const successfulDeletions = duplicateSubmissions.filter((result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof permanentlyDeleteInstitution>>> => result.status === "fulfilled");
    assert.equal(successfulDeletions.length, 1, "concurrent duplicate submissions can delete the selected institution only once");
    assert.equal(duplicateSubmissions.filter((result) => result.status === "rejected").length, 1);
    const deleted = successfulDeletions[0].value;
    assert.equal(deleted.institutionId, rollbackId);
    const cleanedCounts = Object.fromEntries(deleted.cleanedRecords.map(({ table, ids }) => [table, ids.length]));
    assert.equal(cleanedCounts["public.InstitutionAdminInvitation"], 1);
    assert.equal(cleanedCounts['public."MembershipRole" (institution membership-role links)'], 1);
    assert.equal(cleanedCounts["public.InstitutionMembership"], 1);
    assert.equal(cleanedCounts["public.SupportAccessSession"], 3);
    assert.equal(cleanedCounts["public.InstitutionSubscription"], undefined, "subscription history is retained rather than deleted");
    assert.equal(cleanedCounts["public.Role"], 1);
    assert.equal(cleanedCounts["public.RolePermission (role-to-shared-permission links)"], 1);
    assert.equal(cleanedCounts["public.user_role_assignments"], 1);
    assert.ok(deleted.preservedRecords.some(({ table }) => table.includes("InstitutionSubscription")), "eligible deletion snapshots and retains its subscription");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "InstitutionSubscription" WHERE "id"::text = $1::text AND "institutionId" IS NULL AND "institutionSnapshot"->>'id' = $2`, targetSubscriptionId, rollbackId))[0].n, 1);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Institution" WHERE "id"::text = $1::text`, rollbackId))[0].n, 0);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "institutions" WHERE "id"::text = $1::text`, rollbackId))[0].n, 0);
    assert.equal(await db.institutionDeletionRequest.count({ where: { institutionId: rollbackId } }), 0, "direct deletion does not create an approval request");
    const completionAudit = await db.$queryRawUnsafe<Array<{ institutionId: string | null; userId: string; action: string; createdAt: Date; metadata: { institutionName: string; institutionSnapshot: { id: string; name: string; code: string; status: string }; reason: string; actingSuperAdminId: string; completedAt: string; outcome: string; safelyCleanedRecords: Array<{ table: string; ids: string[] }>; retainedApplicationAuditIds: string[] } }>>(`SELECT "institutionId", "userId", "action", "createdAt", "metadata" FROM "AuditLog" WHERE "action" = 'INSTITUTION_PERMANENTLY_DELETED' AND "entityId" = $1`, rollbackId);
    assert.equal(completionAudit.length, 1);
    assert.equal(completionAudit[0].institutionId, null);
    assert.equal(completionAudit[0].metadata.institutionName, labels[5]);
    assert.equal(completionAudit[0].metadata.reason, deletionInput.reason);
    assert.equal(completionAudit[0].metadata.actingSuperAdminId, requesterId);
    assert.deepEqual(completionAudit[0].metadata.institutionSnapshot, { id: rollbackId, name: labels[5], code: codes[5], status: "ACTIVE" });
    assert.equal(completionAudit[0].metadata.outcome, "SUCCESS");
    assert.ok(completionAudit[0].createdAt instanceof Date);
    assert.equal(completionAudit[0].userId, requesterId);
    assert.equal(completionAudit[0].metadata.safelyCleanedRecords.find(({ table }) => table === "public.SupportAccessSession")?.ids.length, 3);
    assert.equal(completionAudit[0].metadata.retainedApplicationAuditIds[0], "ac000000-0000-4000-8000-000000000001");
    const detachedTargetUser = await db.user.findUnique({ where: { id: chaituuuAppUserId }, select: { institutionId: true, platformRole: true } });
    assert.deepEqual(detachedTargetUser, { institutionId: null, platformRole: "NONE" }, "institution-bound app account is retained and detached, never deleted");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "RolePermission" WHERE "roleId"::text = $1::text`, "a3000000-0000-4000-8000-000000000001"))[0].n, 0);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Permission" WHERE "id"::text = $1::text`, "a4000000-0000-4000-8000-000000000001"))[0].n, 1, "shared Permission record is preserved");
    const applicationAudit = await db.auditLog.findUnique({ where: { id: "ac000000-0000-4000-8000-000000000001" }, select: { institutionId: true, institutionSnapshot: true, action: true, oldValuesJson: true, newValuesJson: true } });
    assert.deepEqual(applicationAudit, { institutionId: null, institutionSnapshot: { legacy: "keep", name: "Historical Name", id: rollbackId, code: codes[5], status: "ACTIVE" }, action: "TEST_RECORD", oldValuesJson: '{"before":"keep"}', newValuesJson: '{"after":"keep"}' });
    const retainedPlatformAudit = await db.platformAuditLog.findUnique({ where: { id: "ac100000-0000-4000-8000-000000000001" }, select: { institutionId: true, metadata: true } });
    assert.equal(retainedPlatformAudit?.institutionId, null);
    assert.deepEqual((retainedPlatformAudit?.metadata as { kept: boolean; institutionSnapshot: { id: string; name: string; code: string; status: string; legacy: string } }), {
      kept: true,
      institutionSnapshot: { legacy: "keep", name: "Historical Name", id: rollbackId, code: codes[5], status: "ACTIVE" },
    });
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "User" WHERE "id"::text = $1::text`, guardianUserId))[0].n, 1, "shared guardian user remains");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Institution" WHERE "id"::text = $1::text`, protectedIds[0]))[0].n, 1, "other institution remains unchanged");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "institutions" WHERE "id"::text = $1::text`, protectedIds[0]))[0].n, 1, "other application registry record remains unchanged");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "students" WHERE "institutionId"::text = $1::text`, populated))[0].n, 1);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "fee_invoices" WHERE "institutionId"::text = $1::text`, populated))[0].n, 1);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "guardian_accounts" WHERE "institutionId"::text = $1::text`, populated))[0].n, 1);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "guardian_links" WHERE "institutionId"::text = $1::text`, populated))[0].n, 1);
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "InstitutionSubscription" WHERE "id"::text = $1::text`, retainedSubscriptionId))[0].n, 1, "subscription with billing and event history remains");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Invoice" WHERE "id"::text = $1::text`, retainedInvoiceId))[0].n, 1, "invoice remains");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "Payment" WHERE "invoiceId"::text = $1::text`, retainedInvoiceId))[0].n, 1, "payment remains");
    assert.equal((await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "SubscriptionEvent" WHERE "subscriptionId"::text = $1::text`, retainedSubscriptionId))[0].n, 1, "subscription event remains");
    await db.$disconnect();
  } finally {
    await server.stop();
    await pg.close();
  }
});
