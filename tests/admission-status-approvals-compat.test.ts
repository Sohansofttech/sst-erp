import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Module from "node:module";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

// Stub server-only so server modules import under node:test.
const origLoad = (Module as any)._load;
(Module as any)._load = function (request: string, parent: any, isMain: boolean) {
  if (request === "server-only") return {};
  return origLoad.call(this, request, parent, isMain);
};

const REPO_ROOT = process.cwd();
const PG_PORT = 55495;
const TEST_JWT_SECRET = "admission_compat_test_secret_at_least_32_chars";

const FOLLOW_UP_MIGRATION_SQL = fs.readFileSync(
  path.join(REPO_ROOT, "prisma/migrations/20261221_admission_application_department_fk_repair/migration.sql"),
  "utf8"
);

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
        DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function seedTenantFixture(
  pg: PGlite,
  instId: string,
  slug: string,
  code: string,
  type: "COLLEGE" | "SCHOOL" = "COLLEGE"
) {
  await pg.query(
    `INSERT INTO "institutions" ("id","name","slug","code","type","status","isActive","updatedAt")
     VALUES ($1::uuid, $2, $3, $4, $5::"InstitutionType", 'ACTIVE'::"InstitutionStatus", true, NOW())`,
    [instId, `${code} Name`, slug, code, type]
  );
  await pg.query(
    `INSERT INTO "Institution" ("id","name","code","slug","type","status","onboardingStage","provisioningStatus","updatedAt")
     VALUES ($1::uuid, $2, $3, $4, $5::"InstitutionType", 'ACTIVE'::"InstitutionStatus", 'COMPLETED', 'ACTIVATED', NOW())`,
    [instId, `${code} Name`, code, slug, type]
  );
  const planId = crypto.randomUUID();
  await pg.query(
    `INSERT INTO "SubscriptionPlan" ("id","code","name","price","studentLimit","maxUsers","updatedAt")
     VALUES ($1::uuid, $2, $3, 0, 1000, 100, NOW())`,
    [planId, `PLAN-${code}`, `${code} Plan`]
  );
  await pg.query(
    `INSERT INTO "InstitutionSubscription" ("id","institutionId","planId","status","startsAt","endsAt","updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE'::"SubscriptionStatus", NOW(), NOW() + interval '30 days', NOW())`,
    [crypto.randomUUID(), instId, planId]
  );
}

test("Admissions status, bulk-approve, approvals queue, and route handlers work cleanly before & after departmentId migration", async () => {
  const pg = new PGlite();
  for (const stmt of extractSchemaStatements()) {
    try {
      await pg.exec(stmt + ";");
    } catch (e: any) {
      if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue;
      throw e;
    }
  }
  // Drop departmentId to reproduce exact pre-migration production state
  await pg.exec(`ALTER TABLE public.admission_applications DROP COLUMN IF EXISTS "departmentId" CASCADE;`);

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = TEST_JWT_SECRET;

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/institution-admin.service");
  const compat = await import("../lib/services/department-compat");
  const { computePasswordSignature, signToken } = await import("../lib/auth/jwt");
  const admissionsRoute = await import("../app/api/admin/admissions/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();

  try {
    compat.resetAdmissionDepartmentCapabilityForTests(null);
    await seedTenantFixture(pg, instA, "compat-a", "CMPA", "COLLEGE");
    await seedTenantFixture(pg, instB, "compat-b", "CMPB", "COLLEGE");

    const passwordHash = "$2b$10$compat_test_password_hash_value";
    await pg.query(
      `INSERT INTO "users" ("id","institutionId","email","fullName","role","status","isActive","passwordHash","updatedAt")
       VALUES ($1::uuid, $2::uuid, 'admin.a@compat.test', 'Admin A', 'INSTITUTION_ADMIN', 'ACTIVE', true, $3, NOW())`,
      [adminAId, instA, passwordHash]
    );
    await pg.query(
      `INSERT INTO "User" ("id","name","email","status","createdAt","updatedAt")
       VALUES ($1::uuid, $2, $3, 'ACTIVE'::"UserStatus", NOW(), NOW())`,
      [adminAId, 'Admin A', 'admin.a@compat.test']
    );
    const membershipId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "InstitutionMembership" ("id","institutionId","userId","status","updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW())`,
      [membershipId, instA, adminAId]
    );
    // Ensure subscription is already started so access checks pass
    await pg.query(
      `UPDATE "InstitutionSubscription" SET "startsAt" = NOW() - interval '1 day' WHERE "institutionId" = $1::uuid`,
      [instA]
    );
    const roleId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Role" ("id","institutionId","name","code","isSystem","createdAt","updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW(), NOW())`,
      [roleId, instA]
    );
    await pg.query(
      `INSERT INTO "MembershipRole" ("membershipId","roleId","institutionId","assignedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, NOW())`,
      [membershipId, roleId, instA]
    );
    const adminTokenA = await signToken({
      userId: adminAId,
      institutionId: instA,
      institutionName: "CMPA Name",
      email: "admin.a@compat.test",
      fullName: "Admin A",
      role: "INSTITUTION_ADMIN",
      passwordSig: computePasswordSignature(passwordHash),
    });

    const ay = await db.academicYear.create({
      data: { institutionId: instA, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") },
    });
    const course = await db.course.create({ data: { institutionId: instA, name: "B.Tech CSE", code: "BTCSE" } });
    const deptA = await db.department.create({ data: { institutionId: instA, name: "Computer Science", code: "CSE" } });

    const app1 = await svc.createAdmissionApplication(instA, {
      applicantName: "App One",
      email: "app1@compat.test",
      phone: "9800000001",
      courseId: course.id,
      academicYearId: ay.id,
    });
    const app2 = await svc.createAdmissionApplication(instA, {
      applicantName: "App Two",
      email: "app2@compat.test",
      phone: "9800000002",
      courseId: course.id,
      academicYearId: ay.id,
    });
    const app3 = await svc.createAdmissionApplication(instA, {
      applicantName: "App Three",
      email: "app3@compat.test",
      phone: "9800000003",
      courseId: course.id,
      academicYearId: ay.id,
    });

    // DEFECT-APP-01: updateAdmissionStatus & bulkApproveAdmissions work without departmentId (no P2022)
    const statusRes = await svc.updateAdmissionStatus(instA, app1.id, "UNDER_REVIEW", "Docs verified", adminAId);
    assert.equal(statusRes?.status, "UNDER_REVIEW");

    const bulkRes = await svc.bulkApproveAdmissions(instA, adminAId, [app1.id]);
    assert.equal(bulkRes.approved, 1);

    // DEFECT-APP-02 (pre-migration): Approvals queue read, reject, cross-tenant block, and approve succeed without P2022
    const approvalsBefore = await svc.getApprovalRequests(instA, "PENDING");
    assert.ok(approvalsBefore.some((r: any) => r.id === app2.id), "approvals queue must list pending admission");

    await assert.rejects(
      () => svc.processApprovalRequest(instB, app2.id, "REJECTED", "Cross tenant", adminAId),
      /not found|does not belong|changed/i
    );

    const rejected = await svc.processApprovalRequest(instA, app2.id, "REJECTED", "Incomplete marks", adminAId);
    assert.equal(rejected.status, "REJECTED");

    // DEFECT-APP-03: PUT /api/admin/admissions { id, status, remarks } hits updateAdmissionStatus + audit log
    const putReq = new NextRequest("http://localhost/api/admin/admissions", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: `erp_session=${adminTokenA}`,
      },
      body: JSON.stringify({ id: app3.id, status: "APPROVED", remarks: "Merit cleared via UI" }),
    });
    const putRes = await admissionsRoute.PUT(putReq);
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.equal(putJson.success, true);
    assert.equal(putJson.data?.status, "APPROVED");
    assert.match(putJson.message, /updated to APPROVED/i);

    const statusAudit = await db.auditLog.findFirst({
      where: { institutionId: instA, entityId: app3.id, action: "ADMISSION_STATUS_UPDATED" },
    });
    assert.ok(statusAudit, "status-only PUT /api/admin/admissions must record ADMISSION_STATUS_UPDATED audit log");

    // PATCH without auth returns clean JSON 401 via handleAdminApiError (never unhandled 500)
    const patchUnauthRes = await admissionsRoute.PATCH(
      new NextRequest("http://localhost/api/admin/admissions", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: app3.id, status: "REJECTED" }),
      })
    );
    assert.equal(patchUnauthRes.status, 401);

    // Apply 20261221 repair migration dynamically -> verify post-migration approval department propagation + converted guard
    await pg.exec(FOLLOW_UP_MIGRATION_SQL);

    const app4 = await svc.createAdmissionApplication(instA, {
      applicantName: "App Four Dept",
      email: "app4@compat.test",
      phone: "9800000004",
      courseId: course.id,
      academicYearId: ay.id,
      departmentId: deptA.id,
    });

    const approvalsAfter = await svc.getApprovalRequests(instA, "PENDING");
    const app4Approval = approvalsAfter.find((r: any) => r.id === app4.id) as any;
    assert.equal(app4Approval?.details?.departmentId, deptA.id, "approvals queue exposes departmentId after migration");
    assert.equal(app4Approval?.details?.departmentName, "Computer Science");

    const approvedWithStudent = await svc.processApprovalRequest(instA, app4.id, "APPROVED", "Welcome", adminAId);
    assert.equal((approvedWithStudent as any).student?.currentDepartmentId, deptA.id, "approval propagates departmentId to Student");

    // Guard against status regression after student conversion
    await assert.rejects(
      () => svc.updateAdmissionApplication(instA, app4.id, { status: "REJECTED" }),
      (err: any) => err?.statusCode === 409 && /already converted to a student/i.test(err?.message || "")
    );
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});

test("Admissions page surfaces status update and delete errors instead of swallowing them", () => {
  const uiSrc = fs.readFileSync(path.join(REPO_ROOT, "app/admin/admissions/page.tsx"), "utf8");
  assert.ok(uiSrc.includes("const [statusError, setStatusError] = useState(\"\")"));
  assert.ok(uiSrc.includes("if (!res.ok || !json?.success)"));
  assert.ok(uiSrc.includes("setStatusError(json?.error || \"Failed to update application status.\")"));
  assert.ok(uiSrc.includes("setAdmissionsError(json?.error || \"Failed to delete admission application.\")"));
});
