import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55495;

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

test("Courses CRUD, validation, duplicate rejection, tenant isolation, and Show All button UI", async () => {
  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app/admin/academics/courses/page.tsx"),
    "utf8"
  );
  assert.doesNotMatch(pageSrc, /DEFAULT_DEPARTMENTS|dept-cse/, "UI must not fall back to fake hardcoded department IDs");
  assert.match(pageSrc, /setDepartmentId\(course\.departmentId \|\| ""\)/, "Edit modal preserves unassigned General department state");
  assert.match(pageSrc, /departmentId: departmentId \|\| null/, "Submit explicitly sends null when department is cleared");
  assert.match(pageSrc, /setPageFeedback/, "UI shows inline success/error feedback instead of browser alert");
  assert.match(pageSrc, /cache:\s*"no-store"/, "UI disables caching when reloading courses");
  assert.match(pageSrc, /credentials:\s*"include"/, "UI includes credentials on course API requests");
  assert.match(
    pageSrc,
    /setCourseFilter\(\(prev\) => \(prev === "undergraduate" \? "all" : "undergraduate"\)\)/,
    "Undergraduate summary card toggles filter cleanly"
  );
  assert.match(
    pageSrc,
    /variant="outline"[\s\S]{0,400}>\s*Show all\s*<\/Button>/,
    "Show all uses styled Button component"
  );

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

  // Mirror exact live PostgreSQL column types on courses and subjects
  await pg.exec(`
    DROP TABLE IF EXISTS "subjects" CASCADE;
    DROP TABLE IF EXISTS "courses" CASCADE;

    CREATE TABLE "courses" (
      id text PRIMARY KEY,
      "institutionId" text NOT NULL REFERENCES "institutions"(id) ON DELETE CASCADE,
      code text NOT NULL,
      name text NOT NULL,
      department text DEFAULT 'General',
      "totalSemesters" integer NOT NULL DEFAULT 8,
      "createdAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "departmentId" uuid,
      "updatedAt" timestamp with time zone DEFAULT now(),
      "degreeType" text DEFAULT 'UNDERGRADUATE',
      "durationYears" integer DEFAULT 4,
      "totalCredits" integer DEFAULT 160,
      description text,
      status text DEFAULT 'ACTIVE',
      "divisionId" uuid,
      UNIQUE ("institutionId", code),
      UNIQUE (id, "institutionId")
    );

    CREATE TABLE "subjects" (
      id text PRIMARY KEY,
      "institutionId" text NOT NULL,
      "courseId" text REFERENCES "courses"(id) ON DELETE RESTRICT,
      code text NOT NULL,
      name text NOT NULL,
      semester integer NOT NULL,
      credits integer NOT NULL DEFAULT 3,
      "isElective" boolean NOT NULL DEFAULT false,
      syllabus text,
      "createdAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" timestamp with time zone DEFAULT now(),
      "departmentId" uuid,
      type text DEFAULT 'CORE_THEORY',
      "hoursPerWeek" integer DEFAULT 3,
      description text,
      status text DEFAULT 'ACTIVE'
    );
  `);

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "courses_regression_secret_at_least_32_characters_long_ok";

  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const route = await import("../app/api/admin/academics/courses/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const teacherAId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const divSciA = crypto.randomUUID();
  const divArtsA = crypto.randomUUID();
  const deptSciA = crypto.randomUUID();
  const deptDivArtsA = crypto.randomUUID();
  const deptArchivedA = crypto.randomUUID();
  const deptB = crypto.randomUUID();
  const pcmbCourseId = crypto.randomUUID();
  const fakeHash = "$2b$10$coursesRegressionHash12345678901234567890123456";

  try {
    await pg.query(
      `INSERT INTO "institutions" (id, name, slug, code, type, status, "isActive", "updatedAt")
       VALUES ($1::uuid, 'Courses Alpha', 'courses-alpha', 'CALPHA', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Courses Beta', 'courses-beta', 'CBETA', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" (id, name, code, slug, type, status, "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Courses Alpha', 'CALPHA', 'courses-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Courses Beta', 'CBETA', 'courses-beta', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "SubscriptionPlan" (id, code, name, "billingCycle", price, currency, "isActive", "updatedAt")
       VALUES ($1::uuid, 'CRS_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
      [planId]
    );
    await pg.query(
      `INSERT INTO "InstitutionSubscription" (id, "institutionId", "planId", status, "startsAt", "endsAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW()),
              ($4::uuid, $5::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW())`,
      [crypto.randomUUID(), instA, planId, crypto.randomUUID(), instB]
    );

    const seedAdmin = async (userId: string, instId: string, email: string) => {
      const roleId = crypto.randomUUID();
      const memId = crypto.randomUUID();
      await pg.query(
        `INSERT INTO "User" (id, name, email, status, "platformRole", "updatedAt") VALUES ($1::uuid, $2, $3, 'ACTIVE', 'NONE', NOW())`,
        [userId, email, email]
      );
      await pg.query(
        `INSERT INTO "users" (id, name, "fullName", email, "institutionId", role, "platformRole", status, "isActive", "passwordHash", "updatedAt")
         VALUES ($1::uuid, $2, $2, $3, $4::uuid, 'INSTITUTION_ADMIN', 'NONE', 'ACTIVE', true, $5, NOW())`,
        [userId, email, email, instId, fakeHash]
      );
      await pg.query(
        `INSERT INTO "Role" (id, "institutionId", name, code, "isSystem", "updatedAt")
         VALUES ($1::uuid, $2::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW())`,
        [roleId, instId]
      );
      await pg.query(
        `INSERT INTO "InstitutionMembership" (id, "userId", "institutionId", status, "joinedAt", "updatedAt")
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW(), NOW())`,
        [memId, userId, instId]
      );
      await pg.query(
        `INSERT INTO "MembershipRole" ("membershipId", "roleId", "institutionId")
         VALUES ($1::uuid, $2::uuid, $3::uuid)`,
        [memId, roleId, instId]
      );
    };

    await seedAdmin(adminAId, instA, "courses-admin-a@test.local");
    await seedAdmin(adminBId, instB, "courses-admin-b@test.local");

    await pg.query(
      `INSERT INTO "users" (id, name, "fullName", email, "institutionId", role, "platformRole", status, "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Teacher A', 'Teacher A', 'courses-teacher-a@test.local', $2::uuid, 'TEACHER', 'NONE', 'ACTIVE', true, $3, NOW())`,
      [teacherAId, instA, fakeHash]
    );

    await pg.query(
      `INSERT INTO "institution_divisions" (id, "institutionId", name, code, slug, type, status, "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Science', 'SCI', 'sci', 'SCHOOL', 'ACTIVE', NOW()),
              ($3::uuid, $2::uuid, 'Arts', 'ARTS', 'arts', 'COLLEGE', 'ACTIVE', NOW())`,
      [divSciA, instA, divArtsA]
    );

    await pg.query(
      `INSERT INTO "Department" (id, "institutionId", "divisionId", name, code, status, "updatedAt")
       VALUES ($1::uuid, $2::uuid, NULL, 'Science', 'SCI', 'ACTIVE', NOW()),
              ($3::uuid, $2::uuid, $4::uuid, 'Humanities', 'HUM', 'ACTIVE', NOW()),
              ($5::uuid, $2::uuid, NULL, 'Legacy Dept', 'OLD', 'ARCHIVED', NOW()),
              ($6::uuid, $7::uuid, NULL, 'Beta Dept', 'BETA', 'ACTIVE', NOW())`,
      [deptSciA, instA, deptDivArtsA, divArtsA, deptArchivedA, deptB, instB]
    );

    // Seed an existing division-scoped course without departmentId (mirrors PR101 PCMB1)
    await pg.query(
      `INSERT INTO "courses" (id, "institutionId", code, name, department, "departmentId", "divisionId", "degreeType", "durationYears", "totalSemesters", "totalCredits", status)
       VALUES ($1, $2, 'PCMB1', '1st PUC PCMB', 'General', NULL, $3::uuid, 'UNDERGRADUATE', 2, 4, 160, 'ACTIVE')`,
      [pcmbCourseId, instA, divSciA]
    );

    const tokenA = await signToken({
      userId: adminAId,
      email: "courses-admin-a@test.local",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Courses Alpha",
      fullName: "Admin A",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const tokenB = await signToken({
      userId: adminBId,
      email: "courses-admin-b@test.local",
      role: "INSTITUTION_ADMIN",
      institutionId: instB,
      institutionName: "Courses Beta",
      fullName: "Admin B",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const teacherTokenA = await signToken({
      userId: teacherAId,
      email: "courses-teacher-a@test.local",
      role: "TEACHER",
      institutionId: instA,
      institutionName: "Courses Alpha",
      fullName: "Teacher A",
      passwordSig: computePasswordSignature(fakeHash),
    });

    const mkReq = (method: string, url: string, token?: string, body?: unknown) =>
      new NextRequest(url, {
        method,
        headers: {
          ...(token ? { cookie: `sst_session=${token}` } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    // 1. Auth gates
    const unauthRes = await route.GET(mkReq("GET", "http://localhost/api/admin/academics/courses"));
    assert.equal(unauthRes.status, 401);

    const teacherRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", teacherTokenA, { name: "X", code: "X1" })
    );
    assert.equal(teacherRes.status, 403);

    // 2. Reject invalid inputs with HTTP 400 (never 500)
    const blankRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, { name: "   ", code: "   " })
    );
    assert.equal(blankRes.status, 400);

    const nanDurationRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "Bad Course",
        code: "BAD1",
        durationYears: "abc",
      })
    );
    assert.equal(nanDurationRes.status, 400);

    const badDivRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "Bad Div",
        code: "BDIV",
        divisionId: "not-a-uuid",
      })
    );
    assert.equal(badDivRes.status, 400);

    const archivedDeptRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "Archived Dept Course",
        code: "ARCH1",
        departmentId: deptArchivedA,
      })
    );
    assert.equal(archivedDeptRes.status, 409);

    const crossDeptRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "Cross Tenant Dept",
        code: "XDEPT",
        departmentId: deptB,
      })
    );
    assert.equal(crossDeptRes.status, 404);

    // 3. Create course with zero totalCredits (must preserve 0 rather than defaulting to 160) & General department
    const createZeroRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "  BCA  ",
        code: " bca-101 ",
        degreeType: "Undergraduate",
        departmentId: null,
        durationYears: 3,
        totalSemesters: 6,
        totalCredits: 0,
      })
    );
    assert.equal(createZeroRes.status, 200);
    const createZeroJson = await createZeroRes.json();
    assert.equal(createZeroJson.data.code, "BCA-101");
    assert.equal(createZeroJson.data.name, "BCA");
    assert.equal(createZeroJson.data.department, "General");
    assert.equal(createZeroJson.data.totalCredits, 0);

    // 4. Create course linked to division-scoped department & duplicate check
    const createDeptRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "Bachelor of Arts",
        code: "BA-HUM",
        degreeType: "Undergraduate",
        departmentId: deptDivArtsA,
        durationYears: 3,
        totalSemesters: 6,
        totalCredits: 120,
      })
    );
    assert.equal(createDeptRes.status, 200);
    const createDeptJson = await createDeptRes.json();
    assert.equal(createDeptJson.data.departmentId, deptDivArtsA);
    assert.equal(createDeptJson.data.divisionId, divArtsA);

    const dupCodeRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenA, {
        name: "Duplicate BCA",
        code: "bca-101",
      })
    );
    assert.equal(dupCodeRes.status, 409);

    // Same code allowed in instB (multi-tenant isolation)
    const createInstBRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/courses", tokenB, {
        name: "Beta BCA",
        code: "BCA-101",
      })
    );
    assert.equal(createInstBRes.status, 200);

    // 5. Update existing PCMB1 course cleanly (and guard NaN numeric inputs on PUT)
    const nanPutRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/courses", tokenA, {
        id: pcmbCourseId,
        durationYears: "",
      })
    );
    assert.equal(nanPutRes.status, 400);

    const updateAssignDeptRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/courses", tokenA, {
        id: pcmbCourseId,
        name: "1st PUC PCMB Revised",
        code: "PCMB1",
        degreeType: "Undergraduate",
        departmentId: deptSciA,
        departmentName: "Science (SCI)",
        durationYears: 2,
        totalSemesters: 4,
        totalCredits: 150,
        description: "Pre-University Science",
      })
    );
    assert.equal(updateAssignDeptRes.status, 200);
    const updateAssignJson = await updateAssignDeptRes.json();
    assert.equal(updateAssignJson.data.name, "1st PUC PCMB Revised");
    assert.equal(updateAssignJson.data.departmentId, deptSciA);
    assert.equal(updateAssignJson.data.totalCredits, 150);
    assert.equal(updateAssignJson.data.description, "Pre-University Science");

    // Clear department back to General and clear description to null
    const clearDeptRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/courses", tokenA, {
        id: pcmbCourseId,
        departmentId: null,
        departmentName: "General",
        description: null,
      })
    );
    assert.equal(clearDeptRes.status, 200);
    const clearDeptJson = await clearDeptRes.json();
    assert.equal(clearDeptJson.data.departmentId, null);
    assert.equal(clearDeptJson.data.department, "General");
    assert.equal(clearDeptJson.data.description, null);

    // Cross-tenant PUT blocked
    const crossPutRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/courses", tokenB, {
        id: pcmbCourseId,
        name: "Hijacked Course",
      })
    );
    assert.equal(crossPutRes.status, 404);

    // 6. Foreign key delete protection (409) vs clean delete (200)
    await pg.query(
      `INSERT INTO "subjects" (id, "institutionId", "courseId", code, name, semester)
       VALUES ($1, $2, $3, 'PHY1', 'Physics I', 1)`,
      [crypto.randomUUID(), instA, pcmbCourseId]
    );
    const fkDelRes = await route.DELETE(
      mkReq("DELETE", `http://localhost/api/admin/academics/courses?id=${pcmbCourseId}`, tokenA)
    );
    assert.equal(fkDelRes.status, 409);

    const crossDelRes = await route.DELETE(
      mkReq("DELETE", `http://localhost/api/admin/academics/courses?id=${createZeroJson.data.id}`, tokenB)
    );
    assert.equal(crossDelRes.status, 404);

    const okDelRes = await route.DELETE(
      mkReq("DELETE", `http://localhost/api/admin/academics/courses?id=${createZeroJson.data.id}`, tokenA)
    );
    assert.equal(okDelRes.status, 200);

    const listRes = await route.GET(mkReq("GET", "http://localhost/api/admin/academics/courses", tokenA));
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    const codes = listJson.data.map((c: any) => c.code);
    assert.deepEqual(codes.includes("BCA-101"), false);
    assert.deepEqual(codes.includes("PCMB1"), true);
    assert.deepEqual(codes.includes("BA-HUM"), true);
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
