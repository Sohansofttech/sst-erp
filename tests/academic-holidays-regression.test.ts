import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55494;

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

test("Academic Holidays CRUD, validation, duplicate rejection, tenant isolation, and Show All button UI", async () => {
  const panelSrc = fs.readFileSync(
    path.join(REPO_ROOT, "components/admin/AcademicHolidaysPanel.tsx"),
    "utf8"
  );
  assert.match(panelSrc, /setSuccessMessage/, "Holiday panel renders success feedback after add/delete");
  assert.match(panelSrc, /endDate\s*&&\s*endDate\s*<\s*date/, "Holiday panel validates endDate >= date client-side");
  assert.match(panelSrc, /className="h-10 w-full rounded-\[6px\]"/, "Add Holiday button aligns cleanly with form inputs");

  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app/admin/academics/academic-years/page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /setShowActiveYearOnly\(\(prev\)\s*=>\s*!prev\)/, "Active year summary card toggles filter");
  assert.match(pageSrc, /variant="outline"[\s\S]{0,400}>\s*Show all\s*<\/Button>/, "Show all uses styled Button component");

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

  // Mirror exact live PostgreSQL types on academic_years & academic_holidays (text academicYearId + uuid id)
  await pg.exec(`
    DROP TABLE IF EXISTS "academic_holidays" CASCADE;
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

    CREATE TABLE "academic_holidays" (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "institutionId" text NOT NULL,
      "academicYearId" text NOT NULL,
      "divisionId" uuid,
      title text NOT NULL,
      date date NOT NULL,
      "endDate" date,
      "holidayType" text NOT NULL DEFAULT 'PUBLIC_HOLIDAY',
      description text,
      "isRecurringAnnual" boolean NOT NULL DEFAULT false,
      "createdAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "academic_holidays_id_institutionId_key" UNIQUE (id, "institutionId")
    );
  `);

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "holiday_regression_secret_at_least_32_characters_long_ok";

  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const route = await import("../app/api/admin/academics/holidays/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const teacherAId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const ayAId = crypto.randomUUID();
  const ayBId = crypto.randomUUID();
  const fakeHash = "$2b$10$holidayRegressionHash12345678901234567890123456";

  try {
    await pg.query(
      `INSERT INTO "institutions" (id, name, slug, code, type, status, "isActive", "updatedAt")
       VALUES ($1::uuid, 'Holiday Alpha', 'holiday-alpha', 'HALPHA', 'SCHOOL', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Holiday Beta', 'holiday-beta', 'HBETA', 'SCHOOL', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" (id, name, code, slug, type, status, "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Holiday Alpha', 'HALPHA', 'holiday-alpha', 'SCHOOL', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Holiday Beta', 'HBETA', 'holiday-beta', 'SCHOOL', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "SubscriptionPlan" (id, code, name, "billingCycle", price, currency, "isActive", "updatedAt")
       VALUES ($1::uuid, 'HOL_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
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

    await seedAdmin(adminAId, instA, "holiday-admin-a@test.local");
    await seedAdmin(adminBId, instB, "holiday-admin-b@test.local");

    await pg.query(
      `INSERT INTO "users" (id, name, "fullName", email, "institutionId", role, "platformRole", status, "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Teacher A', 'Teacher A', 'teacher-a@test.local', $2::uuid, 'TEACHER', 'NONE', 'ACTIVE', true, $3, NOW())`,
      [teacherAId, instA, fakeHash]
    );

    await pg.query(
      `INSERT INTO "academic_years" (id, "institutionId", name, "startDate", "endDate", "isCurrent", status)
       VALUES ($1, $2, '2026-27', '2026-06-01', '2027-05-31', true, 'ACTIVE'),
              ($3, $4, '2026-27', '2026-06-01', '2027-05-31', true, 'ACTIVE')`,
      [ayAId, instA, ayBId, instB]
    );

    const tokenA = await signToken({
      userId: adminAId,
      email: "holiday-admin-a@test.local",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Holiday Alpha",
      fullName: "Admin A",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const tokenB = await signToken({
      userId: adminBId,
      email: "holiday-admin-b@test.local",
      role: "INSTITUTION_ADMIN",
      institutionId: instB,
      institutionName: "Holiday Beta",
      fullName: "Admin B",
      passwordSig: computePasswordSignature(fakeHash),
    });
    const teacherTokenA = await signToken({
      userId: teacherAId,
      email: "teacher-a@test.local",
      role: "TEACHER",
      institutionId: instA,
      institutionName: "Holiday Alpha",
      fullName: "Teacher A",
      passwordSig: computePasswordSignature(fakeHash),
    });

    const reqWith = (method: string, token: string, body?: any, query = "") =>
      new NextRequest(`http://localhost:3000/api/admin/academics/holidays${query}`, {
        method,
        headers: {
          cookie: `sst_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    // 1. Role authorization check
    const unauthPost = await route.POST(
      reqWith("POST", teacherTokenA, {
        academicYearId: ayAId,
        title: "REPUBLIC DAY",
        date: "2027-01-26",
      })
    );
    assert.equal(unauthPost.status, 403);

    // 2. Invalid calendar date & invalid endDate range return 400
    const badLeap = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayAId,
        title: "Invalid Leap",
        date: "2027-02-29",
      })
    );
    assert.equal(badLeap.status, 400);

    const badEndDate = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayAId,
        title: "Winter Break",
        date: "2026-12-28",
        endDate: "2026-12-20",
      })
    );
    assert.equal(badEndDate.status, 400);
    assert.match((await badEndDate.json()).error, /on or after start date/i);

    const badDivUuid = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayAId,
        title: "Event",
        date: "2026-08-15",
        divisionId: "not-a-uuid",
      })
    );
    assert.equal(badDivUuid.status, 400);

    // 3. Cross-institution academicYearId returns 404
    const crossYearPost = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayBId,
        title: "REPUBLIC DAY",
        date: "2027-01-26",
      })
    );
    assert.equal(crossYearPost.status, 404);

    // 4. Add single-day holiday (matches PDF Page 4: REPUBLIC DAY, 2027-01-26, PUBLIC_HOLIDAY)
    const addRes = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayAId,
        title: "REPUBLIC DAY",
        date: "2027-01-26",
        holidayType: "PUBLIC_HOLIDAY",
      })
    );
    assert.equal(addRes.status, 200);
    const addJson = await addRes.json();
    assert.equal(addJson.success, true);
    const holidayId = addJson.data.id;

    // 5. Duplicate holiday check returns 409 Conflict
    const dupRes = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayAId,
        title: "republic day",
        date: "2027-01-26",
        holidayType: "PUBLIC_HOLIDAY",
      })
    );
    assert.equal(dupRes.status, 409);

    // 6. Multi-day vacation succeeds & GET lists both sorted by date
    const vacationRes = await route.POST(
      reqWith("POST", tokenA, {
        academicYearId: ayAId,
        title: "Winter Break",
        date: "2026-12-20",
        endDate: "2026-12-31",
        holidayType: "VACATION",
      })
    );
    assert.equal(vacationRes.status, 200);

    const listRes = await route.GET(reqWith("GET", tokenA, undefined, `?academicYearId=${ayAId}`));
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.data.length, 2);
    assert.equal(listJson.data[0].title, "Winter Break");
    assert.equal(listJson.data[1].title, "REPUBLIC DAY");

    // 7. Cross-institution DELETE is rejected (404) & holiday remains intact
    const crossDelete = await route.DELETE(reqWith("DELETE", tokenB, undefined, `?id=${holidayId}`));
    assert.equal(crossDelete.status, 404);

    // Bad DELETE id format returns 400
    const badDelete = await route.DELETE(reqWith("DELETE", tokenA, undefined, `?id=invalid`));
    assert.equal(badDelete.status, 400);

    // Valid DELETE removes holiday
    const delRes = await route.DELETE(reqWith("DELETE", tokenA, undefined, `?id=${holidayId}`));
    assert.equal(delRes.status, 200);

    const afterList = await route.GET(reqWith("GET", tokenA, undefined, `?academicYearId=${ayAId}`));
    assert.equal((await afterList.json()).data.length, 1);
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
