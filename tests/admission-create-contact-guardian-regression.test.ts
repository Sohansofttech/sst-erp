import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55491;

function extractSqlStatements(): string[] {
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
        DIRECT_MIGRATION_URL:
          process.env.DIRECT_MIGRATION_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test("createAdmissionApplication persists guardian/contact/address fields", async () => {
  const pg = new PGlite();
  const stmts = extractSqlStatements();
  for (const stmt of stmts) {
    try {
      await pg.exec(stmt + ";");
    } catch (e: any) {
      if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue;
      throw e;
    }
  }

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "admission_create_regression_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/institution-admin.service");

  const institutionId = crypto.randomUUID();
  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Regression College', 'regression-college', 'RC', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [institutionId]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Regression College', 'RC', 'regression-college', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [institutionId]
    );

    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'ADMISSION_CREATE_REG', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
      [planId]
    );
    await pg.query(
      `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW())`,
      [crypto.randomUUID(), institutionId, planId]
    );

    const ay = await db.academicYear.create({
      data: { institutionId, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") },
    });
    const dept = await db.department.create({
      data: { institutionId, name: "Computer Science", code: "CS", status: "ACTIVE" },
    });
    const course = await db.course.create({
      data: { institutionId, name: "B.Sc CS", code: "BSC-CS", departmentId: dept.id, department: dept.name },
    });

    const created = await svc.createAdmissionApplication(institutionId, {
      applicantName: "Regression Applicant",
      email: "regression@example.com",
      phone: "+919876543210",
      courseId: course.id,
      academicYearId: ay.id,
      departmentId: dept.id,
      gender: "MALE",
      dob: new Date("2006-05-10"),
      addressLine: "42 Campus Road",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560001",
      guardianName: "Rao Senior",
      guardianRelationship: "Father",
      guardianPhone: "+919876543211",
      guardianEmail: "rao.sr@example.com",
      guardianOccupation: "Engineer",
    } as any);

    assert.ok(created.id, "create should return an id");

    const stored = await db.admissionApplication.findUnique({
      where: { id: created.id },
    });
    assert.ok(stored, "created application should be readable back");

    assert.equal(stored.addressLine, "42 Campus Road");
    assert.equal(stored.city, "Bengaluru");
    assert.equal(stored.state, "Karnataka");
    assert.equal(stored.postalCode, "560001");
    assert.equal(stored.guardianName, "Rao Senior");
    assert.equal(stored.guardianRelationship, "Father");
    assert.equal(stored.guardianPhone, "+919876543211");
    assert.equal(stored.guardianEmail, "rao.sr@example.com");
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
