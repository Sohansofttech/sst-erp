import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55492;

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

test("Academic Year creation, editing, validation, duplicate checks, tenant isolation, and preservation", async () => {
  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app/admin/academics/academic-years/page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /setPageFeedback/, "UI shows clear success/error feedback banners");
  assert.match(pageSrc, /refreshAcademicYears/, "UI refreshes shared InstitutionContext academic years");
  assert.match(pageSrc, /cache:\s*"no-store"/, "UI disables stale caching when reloading academic years");
  assert.match(pageSrc, /mustRequireTerms\s*=\s*!editingAY\s*\|\|\s*editingAY\.terms\.length\s*>\s*0/, "UI lets zero-term existing years save edits");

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

  // Replace academic_years and academic_terms with exact live PostgreSQL column types, indexes, and FKs
  // (text IDs on academic_years & text FK references on academic_terms with uuid primary key on academic_terms).
  await pg.exec(`
    DROP TABLE IF EXISTS "Examination" CASCADE;
    DROP TABLE IF EXISTS "academic_terms" CASCADE;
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
      CONSTRAINT "academic_years_id_institutionId_uq" UNIQUE (id, "institutionId")
    );
    CREATE UNIQUE INDEX academic_years_institution_id_name_lower_idx
      ON public.academic_years ("institutionId", lower(btrim(name)));

    CREATE TABLE "academic_terms" (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "institutionId" text NOT NULL,
      "academicYearId" text NOT NULL,
      name varchar NOT NULL,
      code varchar,
      "startDate" timestamp without time zone NOT NULL,
      "endDate" timestamp without time zone NOT NULL,
      "isCurrent" boolean NOT NULL DEFAULT false,
      status varchar NOT NULL DEFAULT 'ACTIVE',
      "createdAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT academic_terms_dates_check CHECK ("startDate" < "endDate"),
      CONSTRAINT academic_terms_academic_year_tenant_fkey
        FOREIGN KEY ("academicYearId", "institutionId") REFERENCES academic_years(id, "institutionId") ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX academic_terms_one_current_per_year_idx
      ON public.academic_terms ("academicYearId") WHERE ("isCurrent" = true);
    CREATE UNIQUE INDEX academic_terms_academic_year_name_lower_idx
      ON public.academic_terms ("academicYearId", lower(btrim(name)));

    CREATE TABLE "Examination" (
      id uuid PRIMARY KEY,
      "institutionId" text NOT NULL,
      "academicYearId" text NOT NULL REFERENCES "academic_years"(id) ON DELETE RESTRICT,
      "academicTermId" uuid NOT NULL REFERENCES "academic_terms"(id) ON DELETE RESTRICT,
      title text NOT NULL
    );
  `);

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "academic_year_regression_secret_at_least_32_characters_long";

  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const route = await import("../app/api/admin/academics/academic-years/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const teacherAId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const fakeHash = "$2b$10$academicYearsRegressionHash1234567890123456789012";

  try {
    await pg.query(
      `INSERT INTO "institutions" (id, name, slug, code, type, status, "isActive", "updatedAt")
       VALUES ($1::uuid, 'Alpha School', 'alpha-school', 'ALPHA', 'SCHOOL', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Beta College', 'beta-college', 'BETA', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" (id, name, code, slug, type, status, "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Alpha School', 'ALPHA', 'alpha-school', 'SCHOOL', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Beta College', 'BETA', 'beta-college', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "SubscriptionPlan" (id, code, name, "billingCycle", price, currency, "isActive", "updatedAt")
       VALUES ($1::uuid, 'AY_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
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
        `INSERT INTO "users" (id, name, "fullName", email, "institutionId", role, status, "isActive", "passwordHash", "updatedAt")
         VALUES ($1::uuid, $2, $2, $3, $4::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $5, NOW())`,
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

    await seedAdmin(adminAId, instA, "admin@alpha.test");
    await seedAdmin(adminBId, instB, "admin@beta.test");

    await pg.query(
      `INSERT INTO "users" (id, name, "fullName", email, "institutionId", role, status, "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Teacher Alpha', 'Teacher Alpha', 'teacher@alpha.test', $2::uuid, 'TEACHER', 'ACTIVE', true, $3, NOW())`,
      [teacherAId, instA, fakeHash]
    );

    const tokenA = await signToken({
      userId: adminAId,
      email: "admin@alpha.test",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Alpha School",
      fullName: "Alpha Admin",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const tokenB = await signToken({
      userId: adminBId,
      email: "admin@beta.test",
      role: "INSTITUTION_ADMIN",
      institutionId: instB,
      institutionName: "Beta College",
      fullName: "Beta Admin",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const teacherTokenA = await signToken({
      userId: teacherAId,
      email: "teacher@alpha.test",
      role: "TEACHER",
      institutionId: instA,
      institutionName: "Alpha School",
      fullName: "Teacher Alpha",
      passwordSig: computePasswordSignature(fakeHash),
    });

    const reqWith = (method: string, token: string, body?: any, query = "") =>
      new NextRequest(`http://localhost:3000/api/admin/academics/academic-years${query}`, {
        method,
        headers: {
          cookie: `sst_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    // Legacy existing academic year with zero terms (e.g. PR101 onboarding seed)
    const legacyAyId = "ay_alpha_2025";
    await pg.query(
      `INSERT INTO "academic_years" (id, "institutionId", name, "startDate", "endDate", "isCurrent", status)
       VALUES ($1, $2, '2025-26', '2025-06-01T00:00:00.000Z', '2026-05-31T00:00:00.000Z', true, 'ACTIVE')`,
      [legacyAyId, instA]
    );

    // 1. Authorization check: teacher cannot create academic years
    const unauthPost = await route.POST(
      reqWith("POST", teacherTokenA, {
        name: "2027-2028",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
      })
    );
    assert.equal(unauthPost.status, 403);

    // 2. Invalid date ranges & term validations return clear 400 (never 500)
    const badRange = await route.POST(
      reqWith("POST", tokenA, {
        name: "2027-2028",
        startDate: "2028-05-31",
        endDate: "2027-06-01",
      })
    );
    assert.equal(badRange.status, 400);
    assert.match((await badRange.json()).error, /start date must precede end date/i);

    const badLeapDate = await route.POST(
      reqWith("POST", tokenA, {
        name: "2027-2028",
        startDate: "2027-02-29",
        endDate: "2028-02-28",
      })
    );
    assert.equal(badLeapDate.status, 400);

    const outOfBoundsTerm = await route.POST(
      reqWith("POST", tokenA, {
        name: "2027-2028",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
        terms: [
          { name: "Term 1", startDate: "2027-05-01", endDate: "2027-10-31", isCurrent: true },
        ],
      })
    );
    assert.equal(outOfBoundsTerm.status, 400);
    assert.match((await outOfBoundsTerm.json()).error, /must fall within academic year boundary/i);

    const overlappingTerms = await route.POST(
      reqWith("POST", tokenA, {
        name: "2027-2028",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
        terms: [
          { name: "Term 1", startDate: "2027-06-01", endDate: "2027-11-15", isCurrent: true },
          { name: "Term 2", startDate: "2027-11-01", endDate: "2028-05-31", isCurrent: false },
        ],
      })
    );
    assert.equal(overlappingTerms.status, 400);
    assert.match((await overlappingTerms.json()).error, /Terms cannot overlap/i);

    const twoCurrentTerms = await route.POST(
      reqWith("POST", tokenA, {
        name: "2027-2028",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
        terms: [
          { name: "Term 1", startDate: "2027-06-01", endDate: "2027-10-31", isCurrent: true },
          { name: "Term 2", startDate: "2027-11-01", endDate: "2028-05-31", isCurrent: true },
        ],
      })
    );
    assert.equal(twoCurrentTerms.status, 400);
    assert.match((await twoCurrentTerms.json()).error, /Only one term can be marked as current/i);

    // 3. Create valid Academic Year with 2 terms -> succeeds and persists UUID academic_terms rows
    const createRes = await route.POST(
      reqWith("POST", tokenA, {
        name: "2027-2028",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
        isCurrent: true,
        terms: [
          { name: "Term 1", startDate: "2027-06-01", endDate: "2027-10-31", isCurrent: true },
          { name: "Term 2", startDate: "2027-11-01", endDate: "2028-05-31", isCurrent: false },
        ],
      })
    );
    assert.equal(createRes.status, 200);
    const createdJson = await createRes.json();
    assert.equal(createdJson.success, true);
    const createdAyId = createdJson.data.id;
    assert.equal(createdJson.data.terms.length, 2);
    const term1Id = createdJson.data.terms[0].id;
    const term2Id = createdJson.data.terms[1].id;
    assert.match(term1Id, /^[0-9a-f-]{36}$/i);

    // Verify legacy year 2025-26 was deactivated when new year was set active, and preserved intact
    const legacyRowAfterCreate = await pg.query<{ isCurrent: boolean; name: string }>(
      `SELECT name, "isCurrent" FROM academic_years WHERE id = $1`,
      [legacyAyId]
    );
    assert.equal(legacyRowAfterCreate.rows[0].name, "2025-26");
    assert.equal(legacyRowAfterCreate.rows[0].isCurrent, false);

    // 4. Duplicate Academic Year (case-insensitive + spaces) in same institution returns 409 Conflict
    const dupRes = await route.POST(
      reqWith("POST", tokenA, {
        name: "  2027-2028 ",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
      })
    );
    assert.equal(dupRes.status, 409);
    assert.match((await dupRes.json()).error, /already exists/i);

    // Same name in Institution B is allowed (tenant-isolated uniqueness)
    const crossTenantCreate = await route.POST(
      reqWith("POST", tokenB, {
        name: "2027-2028",
        startDate: "2027-06-01",
        endDate: "2028-05-31",
        isCurrent: true,
      })
    );
    assert.equal(crossTenantCreate.status, 200);

    // Attach an Examination row referencing Term 1 (ON DELETE RESTRICT)
    const examId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Examination" (id, "institutionId", "academicYearId", "academicTermId", title)
       VALUES ($1::uuid, $2, $3, $4::uuid, 'Midterm Exam')`,
      [examId, instA, createdAyId, term1Id]
    );

    // 5. Editing AY while keeping Term 1 (preserving its UUID) and swapping active term succeeds!
    const editRes = await route.PUT(
      reqWith("PUT", tokenA, {
        id: createdAyId,
        name: "2027-28 Revised",
        startDate: "2027-06-01",
        endDate: "2028-06-15",
        isCurrent: true,
        terms: [
          { id: term1Id, name: "Term 1 Updated", startDate: "2027-06-01", endDate: "2027-10-31", isCurrent: false },
          { id: term2Id, name: "Term 2 Updated", startDate: "2027-11-01", endDate: "2028-06-15", isCurrent: true },
        ],
      })
    );
    assert.equal(editRes.status, 200);
    const editedJson = await editRes.json();
    assert.equal(editedJson.data.name, "2027-28 Revised");
    assert.equal(editedJson.data.terms[0].id, term1Id, "Existing term UUID preserved for FK children");
    assert.equal(editedJson.data.terms[1].id, term2Id, "Existing term UUID preserved for active swap");
    assert.equal(editedJson.data.terms[1].isCurrent, true);

    // Exam row still references term1Id intact
    const examAfterEdit = await pg.query<{ academicTermId: string }>(
      `SELECT "academicTermId"::text FROM "Examination" WHERE id = $1::uuid`,
      [examId]
    );
    assert.equal(examAfterEdit.rows[0].academicTermId, term1Id);

    // Attempting to remove Term 1 while referenced by Examination fails cleanly with 409 (not 500)
    const removeReferencedTermRes = await route.PUT(
      reqWith("PUT", tokenA, {
        id: createdAyId,
        name: "2027-28 Revised",
        startDate: "2027-06-01",
        endDate: "2028-06-15",
        isCurrent: true,
        terms: [
          { id: term2Id, name: "Term 2 Only", startDate: "2027-11-01", endDate: "2028-06-15", isCurrent: true },
        ],
      })
    );
    assert.equal(removeReferencedTermRes.status, 409);
    assert.match((await removeReferencedTermRes.json()).error, /cannot be removed/i);

    // 6. Partial PUT (Set legacy 2025-26 active / edit without terms) preserves existing data & succeeds
    const editLegacyZeroTermRes = await route.PUT(
      reqWith("PUT", tokenA, {
        id: legacyAyId,
        name: "2025-26 Updated",
        startDate: "2025-06-01",
        endDate: "2026-05-31",
        isCurrent: true,
        terms: [],
      })
    );
    assert.equal(editLegacyZeroTermRes.status, 200);

    // Empty name on edit is rejected with 400 (not silently ignored)
    const blankNameEdit = await route.PUT(
      reqWith("PUT", tokenA, { id: legacyAyId, name: "   " })
    );
    assert.equal(blankNameEdit.status, 400);

    // Duplicate name on edit (trying to rename legacyAyId to "2027-28 revised") returns 409
    const dupEdit = await route.PUT(
      reqWith("PUT", tokenA, { id: legacyAyId, name: "2027-28 REVISED" })
    );
    assert.equal(dupEdit.status, 409);

    // Invalid date range on edit returns 400
    const badDateEdit = await route.PUT(
      reqWith("PUT", tokenA, { id: legacyAyId, startDate: "2026-06-01", endDate: "2025-06-01" })
    );
    assert.equal(badDateEdit.status, 400);

    // 7. Cross-institution PUT and DELETE are rejected with 404 and leave Institution A intact
    const crossEdit = await route.PUT(
      reqWith("PUT", tokenB, { id: createdAyId, name: "Hijacked Year" })
    );
    assert.equal(crossEdit.status, 404);

    const crossDelete = await route.DELETE(
      reqWith("DELETE", tokenB, undefined, `?id=${createdAyId}`)
    );
    assert.equal(crossDelete.status, 404);

    const getResA = await route.GET(reqWith("GET", tokenA));
    assert.equal(getResA.status, 200);
    const getJsonA = await getResA.json();
    const preserved = getJsonA.data.find((ay: any) => ay.id === createdAyId);
    assert.equal(preserved.name, "2027-28 Revised");
    assert.equal(preserved.terms.length, 2);
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
