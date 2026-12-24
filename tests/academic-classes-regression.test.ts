import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55497;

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

test("Classes CRUD, Save Class UI feedback, validation, duplicate rejection, and tenant isolation", async () => {
  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app/admin/academics/classes/page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /isSubmittingClass/, "UI tracks submission state on Save Class");
  assert.match(pageSrc, /disabled=\{isSubmittingClass\}/, "Save/Cancel buttons disable while submitting");
  assert.match(pageSrc, /Saving\.\.\./, "Save Class displays visible saving progress label");
  assert.match(pageSrc, /setPageFeedback/, "UI shows inline success/error feedback banners");
  assert.match(pageSrc, /ALL_DIVISIONS_ID/, "UI strips __ALL__ division sentinel before posting");
  assert.match(pageSrc, /if \(!targetAyId\)/, "UI validates academic year before submitting");
  assert.match(pageSrc, /cache:\s*"no-store"/, "UI disables fetch caching");
  assert.match(pageSrc, /credentials:\s*"include"/, "UI includes credentials on fetch");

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

  // Mirror exact live PostgreSQL column types on academic_years & courses alongside Class/Section
  await pg.exec(`
    DROP TABLE IF EXISTS "courses" CASCADE;
    DROP TABLE IF EXISTS "academic_years" CASCADE;

    CREATE TABLE "academic_years" (
      id text PRIMARY KEY,
      "institutionId" text NOT NULL,
      name text NOT NULL,
      code text,
      "startDate" timestamp without time zone NOT NULL,
      "endDate" timestamp without time zone NOT NULL,
      "isCurrent" boolean NOT NULL DEFAULT false,
      status text DEFAULT 'ACTIVE',
      "createdAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" timestamp with time zone DEFAULT now(),
      UNIQUE (id, "institutionId")
    );

    CREATE TABLE "courses" (
      id text PRIMARY KEY,
      "institutionId" text NOT NULL,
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
  `);

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "classes_regression_secret_at_least_32_characters_long_ok";

  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const route = await import("../app/api/admin/academics/classes/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const teacherAId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const divSciA = crypto.randomUUID();
  const divArtsA = crypto.randomUUID();
  const divArchivedA = crypto.randomUUID();
  const ayA1 = crypto.randomUUID();
  const ayA2 = crypto.randomUUID();
  const ayB = crypto.randomUUID();
  const courseSciA = crypto.randomUUID();
  const courseB = crypto.randomUUID();
  const fakeHash = "$2b$10$classesRegressionHash12345678901234567890123456";

  try {
    await pg.query(
      `INSERT INTO "institutions" (id, name, slug, code, type, status, "isActive", "updatedAt")
       VALUES ($1::uuid, 'Classes Alpha', 'classes-alpha', 'CLSALPHA', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Classes Beta', 'classes-beta', 'CLSBETA', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" (id, name, code, slug, type, status, "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Classes Alpha', 'CLSALPHA', 'classes-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Classes Beta', 'CLSBETA', 'classes-beta', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "SubscriptionPlan" (id, code, name, "billingCycle", price, currency, "isActive", "updatedAt")
       VALUES ($1::uuid, 'CLS_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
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

    await seedAdmin(adminAId, instA, "classes-admin-a@test.local");
    await seedAdmin(adminBId, instB, "classes-admin-b@test.local");

    await pg.query(
      `INSERT INTO "users" (id, name, "fullName", email, "institutionId", role, "platformRole", status, "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Teacher A', 'Teacher A', 'classes-teacher-a@test.local', $2::uuid, 'TEACHER', 'NONE', 'ACTIVE', true, $3, NOW())`,
      [teacherAId, instA, fakeHash]
    );

    await pg.query(
      `INSERT INTO "institution_divisions" (id, "institutionId", name, code, slug, type, status, "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Science', 'SCI', 'sci', 'COLLEGE', 'ACTIVE', NOW()),
              ($3::uuid, $2::uuid, 'Arts', 'ARTS', 'arts', 'SCHOOL', 'ACTIVE', NOW()),
              ($4::uuid, $2::uuid, 'Archived Div', 'ARCH', 'arch', 'COLLEGE', 'ARCHIVED', NOW())`,
      [divSciA, instA, divArtsA, divArchivedA]
    );

    await pg.query(
      `INSERT INTO "academic_years" (id, "institutionId", name, "startDate", "endDate", "isCurrent", status)
       VALUES ($1, $2, '2026-27', '2026-06-01', '2027-05-31', true, 'ACTIVE'),
              ($3, $2, '2027-28', '2027-06-01', '2028-05-31', false, 'ACTIVE'),
              ($4, $5, '2026-27', '2026-06-01', '2027-05-31', true, 'ACTIVE')`,
      [ayA1, instA, ayA2, ayB, instB]
    );

    await pg.query(
      `INSERT INTO "courses" (id, "institutionId", code, name, "divisionId")
       VALUES ($1, $2, 'PCMB1', '1st PUC PCMB', $3::uuid),
              ($4, $5, 'PCMB1', 'Beta PCMB', NULL)`,
      [courseSciA, instA, divSciA, courseB, instB]
    );

    const tokenA = await signToken({
      userId: adminAId,
      email: "classes-admin-a@test.local",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Classes Alpha",
      fullName: "Admin A",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const tokenB = await signToken({
      userId: adminBId,
      email: "classes-admin-b@test.local",
      role: "INSTITUTION_ADMIN",
      institutionId: instB,
      institutionName: "Classes Beta",
      fullName: "Admin B",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const teacherTokenA = await signToken({
      userId: teacherAId,
      email: "classes-teacher-a@test.local",
      role: "TEACHER",
      institutionId: instA,
      institutionName: "Classes Alpha",
      fullName: "Teacher A",
      passwordSig: computePasswordSignature(fakeHash),
    });

    const mkReq = (method: string, url: string, token?: string, body?: unknown, headers?: Record<string, string>) =>
      new NextRequest(url, {
        method,
        headers: {
          ...(token ? { cookie: `sst_session=${token}` } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(headers ?? {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    // 1. Auth gates
    assert.equal((await route.GET(mkReq("GET", "http://localhost/api/admin/academics/classes"))).status, 401);
    assert.equal(
      (await route.POST(mkReq("POST", "http://localhost/api/admin/academics/classes", teacherTokenA, { name: "X" }))).status,
      403
    );

    // 2. Reject invalid inputs cleanly (400, never 500)
    const blankNameRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "   ",
        code: "PUC-3",
        courseId: courseSciA,
        academicYearId: ayA1,
      })
    );
    assert.equal(blankNameRes.status, 400);

    const legacyNonUuidAyRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC",
        code: "PUC-3",
        courseId: courseSciA,
        academicYearId: "ay_demo_legacy",
        semester: 3,
      })
    );
    assert.equal(legacyNonUuidAyRes.status, 400);

    const badSemesterRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC",
        code: "PUC-3",
        courseId: courseSciA,
        academicYearId: ayA1,
        semester: "abc",
      })
    );
    assert.equal(badSemesterRes.status, 400);

    const crossAyRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC",
        code: "PUC-3",
        courseId: courseSciA,
        academicYearId: ayB,
        semester: 3,
      })
    );
    assert.equal(crossAyRes.status, 403);

    const crossCourseRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC",
        code: "PUC-3",
        courseId: courseB,
        academicYearId: ayA1,
        semester: 3,
      })
    );
    assert.equal(crossCourseRes.status, 403);

    const divMismatchRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC",
        code: "PUC-3",
        courseId: courseSciA,
        academicYearId: ayA1,
        semester: 3,
        divisionId: divArtsA,
      })
    );
    assert.equal(divMismatchRes.status, 409);

    // 3. Create College class with "__ALL__" division sentinel in payload -> resolves cleanly from course division & creates Section A
    const createOkRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC",
        code: "puc - 3",
        courseId: courseSciA,
        academicYearId: ayA1,
        semester: 3,
        stream: "Core Engineering",
        divisionType: "COLLEGE",
        divisionId: "__ALL__",
      })
    );
    assert.equal(createOkRes.status, 201);
    const createOkJson = await createOkRes.json();
    assert.equal(createOkJson.data.name, "III PUC");
    assert.equal(createOkJson.data.code, "PUC - 3");
    assert.equal(createOkJson.data.divisionId, divSciA);
    assert.equal(createOkJson.data.sections.length, 1);
    const createdClassId = createOkJson.data.id;

    // 4. Duplicate code in same course + academic year rejected with 409
    const dupClassRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "Duplicate III PUC",
        code: "PUC - 3",
        courseId: courseSciA,
        academicYearId: ayA1,
        semester: 3,
      })
    );
    assert.equal(dupClassRes.status, 409);

    // Same code allowed in different academic year & different institution
    const diffAyRes = await route.POST(
      mkReq("POST", "http://localhost/api/admin/academics/classes", tokenA, {
        name: "III PUC Next Year",
        code: "PUC - 3",
        courseId: courseSciA,
        academicYearId: ayA2,
        semester: 3,
      })
    );
    assert.equal(diffAyRes.status, 201);

    // School division class creation without courseId
    const schoolClassRes = await route.POST(
      mkReq(
        "POST",
        "http://localhost/api/admin/academics/classes",
        tokenA,
        {
          name: "Grade 10-A",
          code: "G10-A",
          academicYearId: ayA1,
          gradeLevel: "Grade 10",
          divisionType: "SCHOOL",
        },
        { "x-division-id": divArtsA }
      )
    );
    assert.equal(schoolClassRes.status, 201);
    const schoolClassJson = await schoolClassRes.json();
    assert.equal(schoolClassJson.data.divisionId, divArtsA);
    assert.equal(schoolClassJson.data.courseId, null);

    // 5. Update class (PUT) with tenant isolation + NaN protection
    const badPutSemRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/classes", tokenA, {
        id: createdClassId,
        semester: "invalid",
      })
    );
    assert.equal(badPutSemRes.status, 400);

    const crossPutRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/classes", tokenB, {
        id: createdClassId,
        name: "Hijacked",
      })
    );
    assert.equal(crossPutRes.status, 404);

    const okPutRes = await route.PUT(
      mkReq("PUT", "http://localhost/api/admin/academics/classes", tokenA, {
        id: createdClassId,
        name: "III PUC Honours",
        semester: 4,
      })
    );
    assert.equal(okPutRes.status, 200);
    const okPutJson = await okPutRes.json();
    assert.equal(okPutJson.data.name, "III PUC Honours");
    assert.equal(okPutJson.data.semester, 4);

    // 6. Delete isolation (404) & own delete (200)
    const crossDelRes = await route.DELETE(
      mkReq("DELETE", `http://localhost/api/admin/academics/classes?id=${createdClassId}`, tokenB)
    );
    assert.equal(crossDelRes.status, 404);

    const okDelRes = await route.DELETE(
      mkReq("DELETE", `http://localhost/api/admin/academics/classes?id=${createdClassId}`, tokenA)
    );
    assert.equal(okDelRes.status, 200);

    const listRes = await route.GET(mkReq("GET", "http://localhost/api/admin/academics/classes", tokenA));
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.data.some((c: any) => c.id === createdClassId), false);
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
