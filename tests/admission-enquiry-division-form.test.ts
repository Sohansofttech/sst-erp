import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55452;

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

test("AdmissionEnquiriesPanel and AdmissionsPage scope enquiry form options by activeDivisionType and reset on division change", () => {
  const panelSrc = fs.readFileSync(
    path.join(REPO_ROOT, "components", "admin", "AdmissionEnquiriesPanel.tsx"),
    "utf8"
  );
  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app", "admin", "admissions", "page.tsx"),
    "utf8"
  );

  assert.match(pageSrc, /divisionScopedCourses/);
  assert.match(pageSrc, /divisionScopedClasses/);
  assert.match(pageSrc, /activeDivisionId=\{activeDivisionId\}/);
  assert.match(pageSrc, /activeDivisionType=\{activeDivision\?\.type \?\? null\}/);

  assert.match(panelSrc, /isHigherSecondaryDivision/);
  assert.match(panelSrc, /isMontessoriDivision/);
  assert.match(panelSrc, /isNonCollegeDivision/);
  assert.match(panelSrc, /Degree Program \/ Course/);
  assert.match(panelSrc, /School Curriculum \/ Track/);
  assert.match(panelSrc, /Academic Stream \/ Track/);
  assert.match(panelSrc, /Montessori Track \/ Group/);
  assert.match(panelSrc, /useEffect\(\(\)\s*=>\s*\{[\s\S]*?setSelectedClassId\(""\);[\s\S]*?\},\s*\[activeDivisionId,\s*effectiveDivisionType\]\)/);
});

test("Admission Enquiries API supports all four divisions, isolates options, and rejects cross-division or cross-tenant references", async () => {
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

  const pgServer = new PGLiteSocketServer({
    db: pg,
    host: "127.0.0.1",
    port: PG_PORT,
    idleTimeout: 0,
    maxConnections: 10,
  });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "regression_jwt_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const { getAdmissionMeta, createCourse, createClass } = await import(
    "../lib/services/institution-admin.service"
  );
  const { GET: getEnquiries, POST: postEnquiry } = await import(
    "../app/api/admin/admissions/enquiries/route"
  );

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const ayA = crypto.randomUUID();

  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'MultiDiv Alpha', 'multidiv-alpha', 'MDA', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Other Inst Beta', 'other-beta', 'ODB', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'MultiDiv Alpha', 'MDA', 'multidiv-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Other Inst Beta', 'ODB', 'other-beta', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );

    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'ENQ_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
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
       VALUES ($1::uuid, 'Alpha Admin', 'admin@multidiv-alpha.test', 'ACTIVE', 'NONE', NOW())`,
      [adminAId]
    );
    await pg.query(
      `INSERT INTO "users" ("id", "name", "fullName", "email", "institutionId", "role", "status", "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Alpha Admin', 'Alpha Admin', 'admin@multidiv-alpha.test', $2::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $3, NOW())`,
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

    const divCollege = crypto.randomUUID();
    const divSchool = crypto.randomUUID();
    const divHsec = crypto.randomUUID();
    const divMonte = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "institution_divisions" ("id", "institutionId", "code", "name", "slug", "type", "status", "isDefault", "updatedAt")
       VALUES ($1::uuid, $5::uuid, 'COL', 'College Division', 'col', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, $5::uuid, 'SCH', 'School Division', 'sch', 'SCHOOL', 'ACTIVE', false, NOW()),
              ($3::uuid, $5::uuid, 'HSEC', 'Higher Secondary Division', 'hsec', 'HIGHER_SECONDARY', 'ACTIVE', false, NOW()),
              ($4::uuid, $5::uuid, 'MON', 'Montessori Division', 'mon', 'MONTESSORI', 'ACTIVE', false, NOW())`,
      [divCollege, divSchool, divHsec, divMonte, instA]
    );

    const collegeCourse = await createCourse(instA, {
      code: "BTECH-CS",
      name: "Bachelor of Technology in Computer Science",
      durationYears: 4,
      totalSemesters: 8,
      divisionId: divCollege,
    });
    const schoolCourse = await createCourse(instA, {
      code: "K10-GEN",
      name: "K-10 General Curriculum",
      durationYears: 10,
      totalSemesters: 10,
      divisionId: divSchool,
    });
    const hsecCourse = await createCourse(instA, {
      code: "HSEC-SCI",
      name: "Higher Secondary Science (+1/+2)",
      durationYears: 2,
      totalSemesters: 2,
      divisionId: divHsec,
    });
    const monteCourse = await createCourse(instA, {
      code: "MONTE-EY",
      name: "Montessori Early Years",
      durationYears: 3,
      totalSemesters: 3,
      divisionId: divMonte,
    });

    const collegeClass = await createClass(instA, {
      name: "B.Tech Year 1",
      code: "BT-Y1",
      courseId: collegeCourse.id,
      academicYearId: ayA,
      semester: 1,
      divisionId: divCollege,
    });
    const schoolClass = await createClass(instA, {
      name: "Grade 8",
      code: "G8",
      courseId: schoolCourse.id,
      academicYearId: ayA,
      gradeLevel: "Grade 8",
      divisionId: divSchool,
    });
    const hsecClass = await createClass(instA, {
      name: "Class 11 Science",
      code: "C11-SCI",
      courseId: hsecCourse.id,
      academicYearId: ayA,
      gradeLevel: "Grade 11",
      stream: "Science",
      divisionId: divHsec,
    });
    const monteClass = await createClass(instA, {
      name: "Montessori Casa 1",
      code: "MC-1",
      courseId: monteCourse.id,
      academicYearId: ayA,
      gradeLevel: "Primary (3-6 yrs)",
      divisionId: divMonte,
    });

    const betaCourse = await createCourse(instB, {
      code: "BETA-BA",
      name: "Beta Bachelor of Arts",
      durationYears: 3,
      totalSemesters: 6,
    });

    const meta = await getAdmissionMeta(instA);
    assert.equal(meta.courses.filter((c: any) => c.divisionId === divCollege).length, 1);
    assert.equal(meta.courses.filter((c: any) => c.divisionId === divSchool).length, 1);
    assert.equal(meta.classes.find((cl: any) => cl.id === schoolClass.id)?.gradeLevel, "Grade 8");
    assert.equal(meta.classes.find((cl: any) => cl.id === hsecClass.id)?.stream, "Science");
    assert.equal(meta.classes.find((cl: any) => cl.id === monteClass.id)?.divisionId, divMonte);

    const token = await signToken({
      userId: adminAId,
      email: "admin@multidiv-alpha.test",
      institutionId: instA,
      institutionName: "MultiDiv Alpha",
      role: "INSTITUTION_ADMIN",
      fullName: "Alpha Admin",
      passwordSig: computePasswordSignature(fakeHash),
    });

    function makeReq(url: string, method: "GET" | "POST", body?: unknown, divisionId?: string) {
      const headers: Record<string, string> = {
        cookie: divisionId
          ? `erp_session=${token}; sst_active_division=${divisionId}`
          : `erp_session=${token}`,
      };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (divisionId) headers["x-division-id"] = divisionId;
      return new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    }

    // 1. Unscoped COLLEGE institution call (no divisionId) preserves strict School gate (403)
    const unscopedRes = await getEnquiries(makeReq("http://localhost:3000/api/admin/admissions/enquiries", "GET"));
    assert.equal(unscopedRes.status, 403);

    // 2. College division preserves degree program enquiry
    const colPost = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Rohan College",
          parentName: "Mahesh",
          phone: "9998887771",
          classAppliedFor: collegeClass.name,
          courseId: collegeCourse.id,
          academicYearId: ayA,
          divisionId: divCollege,
          source: "WEBSITE",
        },
        divCollege
      )
    );
    const colJson = await colPost.json();
    assert.equal(colPost.status, 200, JSON.stringify(colJson));
    assert.equal(colJson.data.courseId, collegeCourse.id);
    assert.equal(colJson.data.divisionId, divCollege);

    // 3. School division captures school grade class without college degree program
    const schPost = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Ananya School",
          parentName: "Suresh",
          phone: "9998887772",
          classId: schoolClass.id,
          classAppliedFor: schoolClass.name,
          academicYearId: ayA,
          divisionId: divSchool,
          source: "WALK_IN",
        },
        divSchool
      )
    );
    const schJson = await schPost.json();
    assert.equal(schPost.status, 200, JSON.stringify(schJson));
    assert.equal(schJson.data.classAppliedFor, "Grade 8");
    assert.equal(schJson.data.divisionId, divSchool);

    // 4. Higher Secondary division captures Class 11 Science
    const hsecPost = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Kiran PlusTwo",
          parentName: "Ramesh",
          phone: "9998887773",
          classId: hsecClass.id,
          classAppliedFor: hsecClass.name,
          courseId: hsecCourse.id,
          academicYearId: ayA,
          divisionId: divHsec,
        },
        divHsec
      )
    );
    assert.equal(hsecPost.status, 200);

    // 5. Montessori division captures Montessori Casa 1
    const monPost = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Diya Montessori",
          parentName: "Kavitha",
          phone: "9998887774",
          classId: monteClass.id,
          classAppliedFor: monteClass.name,
          courseId: monteCourse.id,
          academicYearId: ayA,
          divisionId: divMonte,
        },
        divMonte
      )
    );
    assert.equal(monPost.status, 200);

    // 6. GET scopes enquiries strictly by divisionId
    const schListRes = await getEnquiries(
      makeReq(`http://localhost:3000/api/admin/admissions/enquiries?divisionId=${divSchool}`, "GET", undefined, divSchool)
    );
    const schList = await schListRes.json();
    assert.equal(schListRes.status, 200);
    assert.equal(schList.data.length, 1);
    assert.equal(schList.data[0].studentName, "Ananya School");

    // 7. Reject cross-division College course on School enquiry (400)
    const crossCourseRes = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Invalid Cross Course",
          parentName: "Parent",
          phone: "9998887775",
          classId: schoolClass.id,
          classAppliedFor: schoolClass.name,
          courseId: collegeCourse.id,
          divisionId: divSchool,
        },
        divSchool
      )
    );
    assert.equal(crossCourseRes.status, 400);

    // 8. Reject cross-division School class on Higher Secondary enquiry (400)
    const crossClassRes = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Invalid Cross Class",
          parentName: "Parent",
          phone: "9998887776",
          classId: schoolClass.id,
          classAppliedFor: schoolClass.name,
          divisionId: divHsec,
        },
        divHsec
      )
    );
    assert.equal(crossClassRes.status, 400);

    // 9. Reject cross-tenant courseId (404)
    const crossTenantRes = await postEnquiry(
      makeReq(
        "http://localhost:3000/api/admin/admissions/enquiries",
        "POST",
        {
          studentName: "Invalid Tenant",
          parentName: "Parent",
          phone: "9998887777",
          classAppliedFor: "Year 1",
          courseId: betaCourse.id,
          divisionId: divCollege,
        },
        divCollege
      )
    );
    assert.equal(crossTenantRes.status, 404);
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
