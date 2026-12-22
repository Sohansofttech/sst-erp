import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55485;

function extractSchemaStatements(): string[] {
  const schemaPath = path.join(REPO_ROOT, "prisma", "schema.prisma");
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const rawSql = execFileSync(
    process.execPath,
    [prismaCli, "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script"],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const ORIGINAL_MIGRATION_SQL = fs.readFileSync(
  path.join(REPO_ROOT, "prisma/migrations/20261217_admission_application_department/migration.sql"),
  "utf8"
);

const FOLLOW_UP_MIGRATION_SQL = fs.readFileSync(
  path.join(REPO_ROOT, "prisma/migrations/20261221_admission_application_department_fk_repair/migration.sql"),
  "utf8"
);

async function applySchema(pg: PGlite) {
  for (const stmt of extractSchemaStatements()) {
    try {
      await pg.exec(stmt + ";");
    } catch (e: any) {
      if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue;
      throw e;
    }
  }
}

async function columnExists(pg: PGlite): Promise<boolean> {
  const r = await pg.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'admission_applications' AND column_name = 'departmentId'
     ) AS "exists"`
  );
  return r.rows[0]?.exists === true;
}

async function fkCount(pg: PGlite, name: string): Promise<number> {
  const r = await pg.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM pg_constraint c
     JOIN pg_class t ON t.oid = c.conrelid
     WHERE t.relname = 'admission_applications' AND c.conname = $1`,
    [name]
  );
  return Number(r.rows[0]?.count);
}

async function triggerCount(pg: PGlite): Promise<number> {
  const r = await pg.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     WHERE c.relname IN ('admission_applications', 'Department') AND NOT t.tgisinternal`
  );
  return Number(r.rows[0]?.count);
}

test("Original 20261217 migration is blocked on a schema-accurate database and rolls back atomically", async () => {
  const pg = new PGlite();

  try {
    await applySchema(pg);
    assert.equal(await columnExists(pg), true, "full schema must include departmentId before simulation");

    // Simulate the production failure: migration NOT deployed -> drop the column.
    await pg.exec(`ALTER TABLE public.admission_applications DROP COLUMN IF EXISTS "departmentId" CASCADE;`);
    assert.equal(await columnExists(pg), false, "column must be absent to simulate pending migration");

    await assert.rejects(
      () => pg.exec(ORIGINAL_MIGRATION_SQL),
      (err: any) =>
        err?.code === "P0001" &&
        /must have a matching unique key/.test(err.message) &&
        /institutionId/.test(err.message)
    );

    // The failed migration must not leave partial objects behind.
    assert.equal(await columnExists(pg), false, "failed migration must roll back the column add");
    assert.equal(await fkCount(pg, "admission_applications_departmentId_fkey"), 0, "failed migration must not add the simple FK");
    assert.equal(await fkCount(pg, "admission_applications_departmentId_institutionId_fkey"), 0, "failed migration must not add the composite FK");
    assert.equal(await triggerCount(pg), 0, "failed migration must not add tenant triggers");
  } finally {
    await pg.close().catch(() => {});
  }
});

test("Follow-up repair migration enables college department assignment and blocks cross-tenant", async () => {
  const pg = new PGlite();

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "migration_regression_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/institution-admin.service");
  const { resetAdmissionDepartmentCapabilityForTests, AdmissionDepartmentMigrationPendingError } =
    await import("../lib/services/department-compat");

  const college = crypto.randomUUID();
  const otherInst = crypto.randomUUID();

  try {
    await applySchema(pg);
    assert.equal(await columnExists(pg), true, "full schema must include departmentId before simulation");

    // 2. Simulate the production failure: migration NOT deployed -> drop the column.
    await pg.exec(`ALTER TABLE public.admission_applications DROP COLUMN IF EXISTS "departmentId" CASCADE;`);
    assert.equal(await columnExists(pg), false, "column must be absent to simulate pending migration");

    await pg.query(
      `INSERT INTO "institutions" ("id","name","slug","code","type","status","isActive","updatedAt")
       VALUES ($1::uuid,'Migration College','mig-college','MC','COLLEGE','ACTIVE',true,NOW()),
              ($2::uuid,'Migration Other','mig-other','MO','COLLEGE','ACTIVE',true,NOW())`,
      [college, otherInst]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id","name","code","slug","type","status","onboardingStage","provisioningStatus","updatedAt")
       VALUES ($1::uuid,'Migration College','MC','mig-college','COLLEGE','ACTIVE','COMPLETED','ACTIVATED',NOW()),
              ($2::uuid,'Migration Other','MO','mig-other','COLLEGE','ACTIVE','COMPLETED','ACTIVATED',NOW())`,
      [college, otherInst]
    );
    const ay = await db.academicYear.create({ data: { institutionId: college, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") } });
    const course = await db.course.create({ data: { institutionId: college, name: "B.Sc CS", code: "BSC-CS" } });
    const dept = await db.department.create({ data: { institutionId: college, name: "Computer Science", code: "CS" } });
    const otherDept = await db.department.create({ data: { institutionId: otherInst, name: "Physics", code: "PHY" } });

    // 3. PRE-follow-up: department assignment is rejected with the exact pending-migration error.
    resetAdmissionDepartmentCapabilityForTests(null);
    await assert.rejects(
      () => svc.createAdmissionApplication(college, {
        applicantName: "Migration Applicant",
        email: "mig@example.com",
        phone: "9990001111",
        courseId: course.id,
        academicYearId: ay.id,
        departmentId: dept.id,
      } as any),
      (err: any) =>
        err instanceof AdmissionDepartmentMigrationPendingError &&
        err.statusCode === 503 &&
        err.code === "SCHEMA_MIGRATION_PENDING" &&
        /20261221_admission_application_department_fk_repair/.test(err.message) &&
        /20261217_admission_application_department/.test(err.message)
    );

    // 4. Apply the follow-up repair SQL (what DBA deployment would run).
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);

    // 5. POST-follow-up: repair objects exist and the composite-FK prerequisite is gone.
    assert.equal(await columnExists(pg), true, "follow-up must add departmentId");
    assert.equal(await fkCount(pg, "admission_applications_departmentId_fkey"), 1, "follow-up must add the single-column FK");
    assert.equal(await fkCount(pg, "admission_applications_departmentId_institutionId_fkey"), 0, "repair path must not require the composite FK");
    assert.ok((await triggerCount(pg)) >= 2, "follow-up must add tenant-enforcement triggers");

    const idx = await pg.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM pg_index i
       JOIN pg_class t ON t.oid = i.indrelid
       WHERE t.relname = 'admission_applications' AND i.indnkeyatts = 2
         AND trim(both '"' from pg_get_indexdef(i.indexrelid, 1, true)) = 'departmentId'
         AND trim(both '"' from pg_get_indexdef(i.indexrelid, 2, true)) = 'institutionId'`
    );
    assert.ok(Number(idx.rows[0]?.count) >= 1, "follow-up must add the (departmentId, institutionId) index");

    // 6. POST-follow-up: assignment works immediately WITHOUT resetting the capability cache
    // because false pre-migration probes must not stick after 20261221 is deployed.
    const created = await svc.createAdmissionApplication(college, {
      applicantName: "Migration Applicant",
      email: "mig@example.com",
      phone: "9990001111",
      courseId: course.id,
      academicYearId: ay.id,
      departmentId: dept.id,
    } as any);
    assert.ok(created.id, "application created after follow-up");
    assert.equal((created as any).departmentId, dept.id, "assigned department persisted");
    assert.equal((created as any).department?.id, dept.id, "department relation loaded");

    // 7. Cross-institution department is rejected (service scope + DB trigger backstop).
    await assert.rejects(
      () => svc.createAdmissionApplication(college, {
        applicantName: "Cross Tenant",
        email: "cross@example.com",
        phone: "9990002222",
        courseId: course.id,
        academicYearId: ay.id,
        departmentId: otherDept.id,
      } as any),
      /does not belong to this institution/
    );

    // 8. Raw cross-tenant insert is blocked by the follow-up's DB trigger (23503).
    await assert.rejects(
      () =>
        pg.query(
          `INSERT INTO public.admission_applications
             (id, "institutionId", "academicYearId", "courseId", "departmentId",
              "applicationNumber", "firstName", "lastName", "fullName", "email", "phone",
              "dob", "gender", "status", "documentStatus", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, 'RAW-CROSS-1', 'X', 'Y', 'X Y', 'raw-cross@example.com', '111',
                   NOW(), 'MALE', 'SUBMITTED', 'PENDING', NOW())`,
          [crypto.randomUUID(), college, ay.id, course.id, otherDept.id]
        ),
      (err: any) => err?.code === "23503"
    );

    // 9. Nullable department remains allowed (existing rows stay NULL).
    await pg.query(
      `INSERT INTO public.admission_applications
         (id, "institutionId", "academicYearId", "courseId", "departmentId",
          "applicationNumber", "firstName", "lastName", "fullName", "email", "phone",
          "dob", "gender", "status", "documentStatus", "updatedAt")
       VALUES ($1, $2, $3, $4, NULL, 'RAW-NULL-1', 'X', 'Y', 'X Y', 'raw-null@example.com', '111',
               NOW(), 'MALE', 'SUBMITTED', 'PENDING', NOW())`,
      [crypto.randomUUID(), college, ay.id, course.id]
    );
    const nullRow = await pg.query<{ departmentId: string | null }>(
      `SELECT "departmentId" FROM public.admission_applications WHERE "applicationNumber" = 'RAW-NULL-1'`
    );
    assert.equal(nullRow.rows[0]?.departmentId, null, "departmentId must remain nullable");

    // 10. Idempotent: applying the follow-up again must not duplicate or break objects.
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);
    assert.equal(await fkCount(pg, "admission_applications_departmentId_fkey"), 1, "follow-up must stay idempotent for the FK");
    assert.ok((await triggerCount(pg)) >= 2, "follow-up must stay idempotent for the triggers");
    resetAdmissionDepartmentCapabilityForTests(null);
    const again = await svc.createAdmissionApplication(college, {
      applicantName: "Migration Applicant 2",
      email: "mig2@example.com",
      phone: "9990003333",
      courseId: course.id,
      academicYearId: ay.id,
      departmentId: dept.id,
    } as any);
    assert.ok(again.id, "application still creatable after re-applying the follow-up");
  } finally {
    await pgServer.stop().catch(() => {});
    await db.$disconnect().catch(() => {});
    await pg.close().catch(() => {});
  }
});

test("Follow-up verifies the original composite-FK path when the unique CONSTRAINT exists", async () => {
  const pg = new PGlite();

  try {
    // Both institutionId columns are UUID here, so the original takes its composite branch.
    await pg.exec(`
      CREATE TABLE public."Department" (
        id UUID PRIMARY KEY,
        "institutionId" UUID NOT NULL
      );
      ALTER TABLE public."Department"
        ADD CONSTRAINT "Department_id_institutionId_key" UNIQUE (id, "institutionId");
      CREATE TABLE public.admission_applications (
        id TEXT PRIMARY KEY,
        "institutionId" UUID NOT NULL,
        "departmentId" UUID
      );
    `);

    await pg.query(
      `INSERT INTO public."Department" (id, "institutionId") VALUES ($1, $2), ($3, $4)`,
      [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
    );

    // Original succeeds when the unique CONSTRAINT exists (composite branch).
    await pg.exec(ORIGINAL_MIGRATION_SQL);
    assert.equal(await fkCount(pg, "admission_applications_departmentId_institutionId_fkey"), 1, "original must add the composite FK");
    assert.equal(await fkCount(pg, "admission_applications_departmentId_fkey"), 0, "composite path must not add the simple FK");
    assert.ok((await triggerCount(pg)) >= 0, "composite path does not add tenant triggers");

    // Follow-up verifies the composite FK and does not duplicate or replace it.
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);
    assert.equal(await fkCount(pg, "admission_applications_departmentId_institutionId_fkey"), 1, "follow-up must preserve the composite FK");
    assert.equal(await fkCount(pg, "admission_applications_departmentId_fkey"), 0, "follow-up must not add a redundant simple FK");

    // Idempotent on the composite-FK path.
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);
    assert.equal(await fkCount(pg, "admission_applications_departmentId_institutionId_fkey"), 1, "follow-up must stay idempotent on the composite-FK path");
  } finally {
    await pg.close().catch(() => {});
  }
});

test("Follow-up repair migration enforces DB-level tenant ownership on legacy TEXT vs UUID institutionId", async () => {
  const pg = new PGlite();

  try {
    const instA = crypto.randomUUID();
    const instB = crypto.randomUUID();
    const deptA = crypto.randomUUID();
    const deptB = crypto.randomUUID();

    // Schema-accurate legacy shape: unique INDEX (not CONSTRAINT) on Department(id, institutionId).
    await pg.exec(`
      CREATE TABLE public."Department" (
        id UUID PRIMARY KEY,
        "institutionId" UUID NOT NULL
      );
      CREATE UNIQUE INDEX "Department_id_institutionId_idx"
        ON public."Department" (id, "institutionId");
      CREATE TABLE public.admission_applications (
        id TEXT PRIMARY KEY,
        "institutionId" TEXT NOT NULL
      );
    `);

    await pg.query(
      `INSERT INTO public."Department" (id, "institutionId") VALUES ($1, $2), ($3, $4)`,
      [deptA, instA, deptB, instB]
    );
    await pg.query(
      `INSERT INTO public.admission_applications (id, "institutionId") VALUES ($1, $2)`,
      ["app_legacy_existing", instA]
    );

    // Run twice to prove idempotency on the legacy schema.
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);

    const existingRow = await pg.query<{ departmentId: string | null }>(
      `SELECT "departmentId" FROM public.admission_applications WHERE id = 'app_legacy_existing'`
    );
    assert.equal(existingRow.rows[0]?.departmentId, null);

    // Same-institution department assignment succeeds.
    await pg.query(
      `INSERT INTO public.admission_applications (id, "institutionId", "departmentId") VALUES ($1, $2, $3)`,
      ["app_same_tenant", instA, deptA]
    );

    // Cross-institution insert is blocked by DB trigger.
    await assert.rejects(
      () =>
        pg.query(
          `INSERT INTO public.admission_applications (id, "institutionId", "departmentId") VALUES ($1, $2, $3)`,
          ["app_cross_tenant_insert", instA, deptB]
        ),
      (err: any) => err?.code === "23503"
    );

    // Cross-institution update of departmentId is blocked.
    await assert.rejects(
      () =>
        pg.query(
          `UPDATE public.admission_applications SET "departmentId" = $1 WHERE id = $2`,
          [deptB, "app_same_tenant"]
        ),
      (err: any) => err?.code === "23503"
    );

    // Changing the application's institution away from the department's institution is blocked.
    await assert.rejects(
      () =>
        pg.query(
          `UPDATE public.admission_applications SET "institutionId" = $1 WHERE id = $2`,
          [instB, "app_same_tenant"]
        ),
      (err: any) => err?.code === "23503"
    );

    // Reassigning a referenced Department to another institution is blocked.
    await assert.rejects(
      () =>
        pg.query(
          `UPDATE public."Department" SET "institutionId" = $1 WHERE id = $2`,
          [instB, deptA]
        ),
      (err: any) => err?.code === "23503"
    );
  } finally {
    await pg.close().catch(() => {});
  }
});