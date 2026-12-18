import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55447;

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

test("Admissions Dashboard queries, AuditLogs UNION, and Educational Division lifecycle & downstream integrity", async () => {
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
  process.env.JWT_SECRET = "regression_jwt_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const {
    getAdmissions,
    getAdmissionMeta,
    getDepartments,
    createDepartment,
    createCourse,
    updateCourse,
    createClass,
    getAuditLogs,
    createAuditLog,
  } = await import("../lib/services/institution-admin.service");
  const { resolveDivisionContext } = await import("../lib/security/division-context");
  const { listDivisions, createDivision, updateDivision, deleteDivision } = await import("../lib/services/division.service");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const ayA = crypto.randomUUID();

  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Regression Alpha', 'reg-alpha', 'REG-A', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Regression Beta', 'reg-beta', 'REG-B', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Regression Alpha', 'REG-A', 'reg-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Regression Beta', 'REG-B', 'reg-beta', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );

    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'REG_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
      [planId]
    );
    await pg.query(
      `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW())`,
      [crypto.randomUUID(), instA, planId]
    );

    const fakeHash = "$2b$10$regressiontestfakehashvalue1234567890123456789012";
    await pg.query(
      `INSERT INTO "User" ("id", "name", "email", "status", "platformRole", "updatedAt")
       VALUES ($1::uuid, 'Reg Admin A', 'admin@reg-alpha.test', 'ACTIVE', 'NONE', NOW())`,
      [adminAId]
    );
    await pg.query(
      `INSERT INTO "users" ("id", "name", "fullName", "email", "institutionId", "role", "status", "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Reg Admin A', 'Reg Admin A', 'admin@reg-alpha.test', $2::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $3, NOW())`,
      [adminAId, instA, fakeHash]
    );
    const roleId = crypto.randomUUID();
    const memId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Role" ("id", "institutionId", "name", "code", "isSystem", "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW())`,
      [roleId, instA]
    );
    await pg.query(
      `INSERT INTO "InstitutionMembership" ("id", "userId", "institutionId", "status", "joinedAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW(), NOW())`,
      [memId, adminAId, instA]
    );
    await pg.query(
      `INSERT INTO "MembershipRole" ("membershipId", "roleId", "institutionId") VALUES ($1::uuid, $2::uuid, $3::uuid)`,
      [memId, roleId, instA]
    );
    await pg.query(
      `INSERT INTO "academic_years" ("id", "institutionId", "name", "startDate", "endDate", "isCurrent", "updatedAt")
       VALUES ($1::uuid, $2::uuid, '2026-27', '2026-06-01', '2027-05-31', true, NOW())`,
      [ayA, instA]
    );

    // 1. Test Divisions CRUD, default selection, archival, and stale cookie vs explicit request guard
    const div1 = await createDivision(instA, {
      name: "Engineering College Wing",
      code: "COL-ENG",
      type: "COLLEGE",
      isDefault: true,
      bypassSubscriptionCheck: true,
    });
    const div2 = await createDivision(instA, {
      name: "School Wing",
      code: "SCH-WIN",
      type: "SCHOOL",
      isDefault: false,
      bypassSubscriptionCheck: true,
    });
    const divBeta = await createDivision(instB, {
      name: "Beta Wing",
      code: "BETA-DIV",
      type: "COLLEGE",
      isDefault: true,
      bypassSubscriptionCheck: true,
    });

    assert.equal(div1.isDefault, true);
    const updatedDiv2 = await updateDivision(instA, div2.id, { isDefault: true, bypassSubscriptionCheck: true });
    assert.equal(updatedDiv2.isDefault, true);
    const listedAfterDefault = await listDivisions(instA, { includeCounts: true });
    assert.equal(listedAfterDefault.find((d) => d.id === div1.id)?.isDefault, false);
    assert.equal(listedAfterDefault.find((d) => d.id === div2.id)?.isDefault, true);

    // Link downstream Department -> Course -> Class under div1
    const dept = await createDepartment(instA, { name: "Computer Science", code: "CSE", divisionId: div1.id });
    assert.equal(dept.divisionId, div1.id);
    const course = await createCourse(instA, {
      name: "B.Tech CSE",
      code: "BTCSE",
      departmentId: dept.id,
      durationYears: 4,
      totalSemesters: 8,
    });
    assert.equal(course.divisionId, div1.id);
    await assert.rejects(
      () => createCourse(instA, {
        name: "Mismatched Course",
        code: "MISMATCH",
        departmentId: dept.id,
        divisionId: div2.id,
        durationYears: 4,
        totalSemesters: 8,
      }),
      /different educational division/
    );
    await assert.rejects(
      () => updateCourse(instA, course.id, { divisionId: div2.id }),
      /different educational division/
    );
    const dept2 = await createDepartment(instA, { name: "School Studies", code: "SCH", divisionId: div2.id });
    await assert.rejects(
      () => updateCourse(instA, course.id, { departmentId: dept2.id }),
      /different educational division/
    );
    const cls = await createClass(instA, {
      name: "CSE First Year",
      courseId: course.id,
      academicYearId: ayA,
      semester: 1,
    });
    assert.equal(cls.divisionId, div1.id);

    // Downstream rejects archived/foreign divisionId
    await assert.rejects(
      () => createDepartment(instA, { name: "Bad Dept", code: "BAD", divisionId: divBeta.id }),
      /does not exist or has been archived/
    );

    // Archival of div1 preserves linked records (does not hard delete) and does not break listing
    const archiveRes = await deleteDivision(instA, div1.id, { forceArchive: true });
    assert.equal(archiveRes.action, "ARCHIVED");

    // Token for Admin A to test resolveDivisionContext
    const jwt = await signToken({
      userId: adminAId,
      email: "admin@reg-alpha.test",
      fullName: "Reg Admin A",
      name: "Reg Admin A",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Regression Alpha",
      institutionCode: "REG-A",
      institutionSlug: "reg-alpha",
      permissions: ["ADMIN_ALL"],
      assignedRoles: ["INSTITUTION_ADMIN"],
      passwordSig: computePasswordSignature(fakeHash),
    });

    // Explicit header pointing to archived div1 -> 403 ForbiddenError
    const explicitArchivedReq = new NextRequest("http://localhost:3001/api/admin/academics/classes", {
      headers: { "x-division-id": div1.id, cookie: `erp_session=${jwt}` },
    });
    await assert.rejects(
      () => resolveDivisionContext(explicitArchivedReq),
      /Requested educational division does not exist or has been archived/
    );

    // Explicit header pointing to foreign Beta division -> 403 Security Violation
    const explicitForeignReq = new NextRequest("http://localhost:3001/api/admin/academics/classes", {
      headers: { "x-division-id": divBeta.id, cookie: `erp_session=${jwt}` },
    });
    await assert.rejects(
      () => resolveDivisionContext(explicitForeignReq),
      /does not belong to the verified institution/
    );

    // Stale/archived cookie on allowUnscoped management endpoint (/api/admin/divisions) recovers cleanly
    const staleCookieManagementReq = new NextRequest("http://localhost:3001/api/admin/divisions", {
      headers: { cookie: `erp_session=${jwt}; sst_active_division=${div1.id}` },
    });
    const mgmtCtx = await resolveDivisionContext(staleCookieManagementReq, undefined, { allowUnscoped: true });
    assert.equal(mgmtCtx.institutionId, instA);
    assert.equal(mgmtCtx.activeDivisionId, undefined);

    // 2. Test Admissions + AuditLog UNION ALL + AdmissionMeta + Departments
    await createAuditLog({
      institutionId: instA,
      userId: adminAId,
      action: "ADMISSION_CREATED",
      tableName: "AdmissionApplication",
      recordId: crypto.randomUUID(),
    });
    await db.auditLog.create({
      data: {
        institutionId: instA,
        userId: adminAId,
        action: "STUDENT_IMPORT_REVIEWED",
        entityType: "StudentImportRecord",
        entityId: crypto.randomUUID(),
      },
    });
    await pg.query(
      `INSERT INTO "AuditLog" ("id", "institutionId", "userId", "action", "entity", "entityId", "createdAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'PLATFORM_AUDIT_TEST', 'InstitutionDivision', $4, NOW())`,
      [crypto.randomUUID(), instA, adminAId, div1.id]
    );
    const logs = await getAuditLogs(instA, 20);
    assert.equal(logs.length, 3, "Expected both audit_logs and AuditLog rows via UNION ALL");

    const depts = await getDepartments(instA);
    assert.ok(depts.some((d: any) => d.id === dept.id && d.divisionId === div1.id));

    const meta = await getAdmissionMeta(instA);
    assert.ok(meta.courses.some((c: any) => c.id === course.id && c.departmentId === dept.id));
    assert.ok(meta.departments.some((d: any) => d.id === dept.id));
    assert.ok(meta.academicYears.some((a: any) => a.id === ayA));

    // Seed an ENROLLED admission application linked to a converted student to exercise getAdmissions
    const convStudentId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "students" ("id", "institutionId", "rollNumber", "admissionNumber", "firstName", "lastName", "fullName", "currentAcademicYearId", "currentCourseId", "status", "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'REG-01', 'ADM-REG-01', 'Asha', 'Rao', 'Asha Rao', $3::uuid, $4::uuid, 'ACTIVE', NOW())`,
      [convStudentId, instA, ayA, course.id]
    );
    await db.enrollment.create({
      data: {
        institutionId: instA,
        studentId: convStudentId,
        academicYearId: ayA,
        courseId: course.id,
        status: "ACTIVE",
      },
    });
    await db.admissionApplication.create({
      data: {
        institutionId: instA,
        applicationNumber: "APP-REG-01",
        firstName: "Asha",
        lastName: "Rao",
        fullName: "Asha Rao",
        dob: new Date("2006-05-10"),
        gender: "FEMALE",
        email: "asha.rao@reg-alpha.test",
        phone: "+919876543210",
        guardianName: "Rao Senior",
        guardianPhone: "+919876543211",
        guardianEmail: "rao.sr@reg-alpha.test",
        courseId: course.id,
        academicYearId: ayA,
        status: "ENROLLED",
        convertedStudentId: convStudentId,
      },
    });

    const admissionsList = await getAdmissions(instA);
    assert.equal(admissionsList.length, 1);
    assert.equal((admissionsList[0] as any).convertedStudent?.rollNumber, "REG-01");
    assert.equal((admissionsList[0] as any).convertedStudent?.hasActiveEnrollment, true);
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
