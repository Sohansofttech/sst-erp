import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55454;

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

test("AdmissionsPage renders division-specific application forms and preserves entered fields on division switch", () => {
  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app", "admin", "admissions", "page.tsx"),
    "utf8"
  );
  const cfgSrc = fs.readFileSync(
    path.join(REPO_ROOT, "lib", "admissions", "division-form-config.ts"),
    "utf8"
  );

  assert.match(pageSrc, /resolveAdmissionDivisionType/);
  assert.match(pageSrc, /getDivisionAdmissionFormLabels/);
  assert.match(pageSrc, /getDivisionDefaultDocumentNames/);
  assert.match(pageSrc, /formLabels\.showDegreeProgramField/);
  assert.match(pageSrc, /formLabels\.showDepartmentField/);
  assert.match(pageSrc, /formLabels\.showClassAppliedField/);
  assert.match(pageSrc, /formLabels\.showStreamField/);
  assert.match(pageSrc, /formLabels\.showMontessoriFields/);
  assert.match(pageSrc, /divisionSwitchNotice/);

  assert.match(cfgSrc, /Birth Certificate/);
  assert.match(cfgSrc, /Immunization \/ Health Record/);
  assert.match(cfgSrc, /10th Grade Marksheet/);
  assert.match(cfgSrc, /12th Grade Marksheet/);
});

test("Admissions API validates, persists, isolates, and reloads applications across all four division types", async () => {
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
  const { createClass, createCourse } = await import(
    "../lib/services/institution-admin.service"
  );
  const {
    GET: getAdmissionsRoute,
    POST: postAdmissionsRoute,
    PUT: putAdmissionsRoute,
  } = await import("../app/api/admin/admissions/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const ayA = crypto.randomUUID();

  try {
    const fakeHashA = "$2b$10$regressiontestfakehashvalue1234567890123456789012A";
    const fakeHashB = "$2b$10$regressiontestfakehashvalue1234567890123456789012B";

    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'MultiDiv A', 'multidiv-a-4', 'MDA4', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Other Inst B', 'other-b-4', 'ODB4', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'MultiDiv A', 'MDA4', 'multidiv-a-4', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Other Inst B', 'ODB4', 'other-b-4', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );

    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'BUG4_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
      [planId]
    );
    await pg.query(
      `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW()),
              ($4::uuid, $5::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW())`,
      [crypto.randomUUID(), instA, planId, crypto.randomUUID(), instB]
    );

    await pg.query(
      `INSERT INTO "User" ("id", "name", "email", "status", "platformRole", "updatedAt")
       VALUES ($1::uuid, 'Alpha Admin', 'bug4a@test.local', 'ACTIVE', 'NONE', NOW()),
              ($2::uuid, 'Beta Admin', 'bug4b@test.local', 'ACTIVE', 'NONE', NOW())`,
      [adminAId, adminBId]
    );
    await pg.query(
      `INSERT INTO "users" ("id", "name", "fullName", "email", "institutionId", "role", "status", "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Alpha Admin', 'Alpha Admin', 'bug4a@test.local', $2::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $3, NOW()),
              ($4::uuid, 'Beta Admin', 'Beta Admin', 'bug4b@test.local', $5::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $6, NOW())`,
      [adminAId, instA, fakeHashA, adminBId, instB, fakeHashB]
    );

    const roleA = crypto.randomUUID();
    const roleB = crypto.randomUUID();
    const memA = crypto.randomUUID();
    const memB = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Role" ("id", "institutionId", "name", "code", "isSystem", "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW()),
              ($3::uuid, $4::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW())`,
      [roleA, instA, roleB, instB]
    );
    await pg.query(
      `INSERT INTO "InstitutionMembership" ("id", "userId", "institutionId", "status", "joinedAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW(), NOW()),
              ($4::uuid, $5::uuid, $6::uuid, 'ACTIVE', NOW(), NOW())`,
      [memA, adminAId, instA, memB, adminBId, instB]
    );
    await pg.query(
      `INSERT INTO "MembershipRole" ("membershipId", "roleId", "institutionId")
       VALUES ($1::uuid, $2::uuid, $3::uuid), ($4::uuid, $5::uuid, $6::uuid)`,
      [memA, roleA, instA, memB, roleB, instB]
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

    const deptCSId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Department" ("id", "institutionId", "code", "name", "status", "divisionId", "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'CSE', 'Computer Science & Engg', 'ACTIVE', $3::uuid, NOW())`,
      [deptCSId, instA, divCollege]
    );

    const collegeCourse = await createCourse(instA, {
      code: "BE-CSE",
      name: "B.E. Computer Science",
      durationYears: 4,
      totalSemesters: 8,
      divisionId: divCollege,
    });
    const schoolCourse = await createCourse(instA, {
      code: "K10-GEN",
      name: "School General Curriculum",
      durationYears: 10,
      totalSemesters: 10,
      divisionId: divSchool,
    });
    const hsecCourse = await createCourse(instA, {
      code: "HSEC-GEN",
      name: "Higher Secondary Track",
      durationYears: 2,
      totalSemesters: 2,
      divisionId: divHsec,
    });
    const monteCourse = await createCourse(instA, {
      code: "MON-EY",
      name: "Montessori Early Years",
      durationYears: 3,
      totalSemesters: 3,
      divisionId: divMonte,
    });

    const schoolClass = await createClass(instA, {
      name: "Grade 8",
      code: "G8",
      courseId: schoolCourse.id,
      academicYearId: ayA,
      gradeLevel: "Grade 8",
      divisionId: divSchool,
    });
    const schoolClass9 = await createClass(instA, {
      name: "Grade 9",
      code: "G9",
      courseId: schoolCourse.id,
      academicYearId: ayA,
      gradeLevel: "Grade 9",
      divisionId: divSchool,
    });
    const hsecClassNoStream = await createClass(instA, {
      name: "Class 11",
      code: "C11",
      courseId: hsecCourse.id,
      academicYearId: ayA,
      gradeLevel: "Grade 11",
      divisionId: divHsec,
    });
    const monteClass = await createClass(instA, {
      name: "Montessori Casa 1",
      code: "MC1",
      courseId: monteCourse.id,
      academicYearId: ayA,
      gradeLevel: "Primary (3-6 yrs)",
      divisionId: divMonte,
    });

    const tokenA = await signToken({
      userId: adminAId,
      email: "bug4a@test.local",
      institutionId: instA,
      institutionName: "MultiDiv A",
      role: "INSTITUTION_ADMIN",
      fullName: "Alpha Admin",
      passwordSig: computePasswordSignature(fakeHashA),
    });
    const tokenB = await signToken({
      userId: adminBId,
      email: "bug4b@test.local",
      institutionId: instB,
      institutionName: "Other Inst B",
      role: "INSTITUTION_ADMIN",
      fullName: "Beta Admin",
      passwordSig: computePasswordSignature(fakeHashB),
    });

    const makeReq = (
      method: "GET" | "POST" | "PUT",
      body?: unknown,
      divisionId?: string,
      token = tokenA
    ) => {
      const headers: Record<string, string> = {
        cookie: divisionId ? `erp_session=${token}; sst_active_division=${divisionId}` : `erp_session=${token}`,
      };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (divisionId) headers["x-division-id"] = divisionId;
      return new NextRequest("http://localhost:3000/api/admin/admissions", {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    };

    // 1. College application succeeds with department & degree program
    const colPost = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Aarav College",
          email: "aarav.col@test.local",
          phone: "+91 9000000001",
          courseId: collegeCourse.id,
          departmentId: deptCSId,
          academicYearId: ayA,
          divisionId: divCollege,
          divisionType: "COLLEGE",
          previousSchoolOrCollege: "National PU College",
          previousBoardOrUniversity: "Karnataka PU",
          previousScorePercentage: 94.5,
          passingYear: 2026,
          qualificationDetails: "KCET Rank 1240",
          documents: [{ documentName: "12th Grade Marksheet", isSubmitted: true }],
        },
        divCollege
      )
    );
    assert.equal(colPost.status, 200);
    const colJson = await colPost.json();
    assert.equal(colJson.data.divisionType, "COLLEGE");
    assert.equal(colJson.data.departmentId, deptCSId);
    assert.equal(colJson.data.qualificationDetails, "KCET Rank 1240");

    // College rejects Montessori level & School course
    const colMonteReject = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Invalid College",
          email: "bad.col@test.local",
          phone: "+91 9000000009",
          courseId: collegeCourse.id,
          academicYearId: ayA,
          divisionId: divCollege,
          montessoriLevel: "Casa 1",
        },
        divCollege
      )
    );
    assert.equal(colMonteReject.status, 400);

    const colWrongCourse = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Cross Div Course",
          email: "bad2.col@test.local",
          phone: "+91 9000000010",
          courseId: schoolCourse.id,
          academicYearId: ayA,
          divisionId: divCollege,
        },
        divCollege
      )
    );
    assert.equal(colWrongCourse.status, 400);

    // 2. School application succeeds WITHOUT passing courseId or departmentId, resolving course via appliedClassId
    const schPost = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Diya School",
          email: "diya.sch@test.local",
          phone: "+91 9000000002",
          appliedClassId: schoolClass.id,
          academicYearId: ayA,
          divisionId: divSchool,
          divisionType: "SCHOOL",
          previousSchoolOrCollege: "Green Valley School",
          previousClassCompleted: "Grade 7",
          previousBoardOrUniversity: "CBSE",
          previousScorePercentage: 91,
          passingYear: 2026,
          guardianName: "Suresh Parent",
          guardianRelationship: "Father",
          guardianPhone: "+91 9000000092",
          documents: [{ documentName: "Birth Certificate", isSubmitted: true }],
        },
        divSchool
      )
    );
    assert.equal(schPost.status, 200);
    const schJson = await schPost.json();
    assert.equal(schJson.data.divisionType, "SCHOOL");
    assert.equal(schJson.data.classAppliedFor, "Grade 8");
    assert.equal(schJson.data.appliedClassId, schoolClass.id);
    assert.equal(schJson.data.courseId, schoolCourse.id);
    assert.equal(schJson.data.previousClassCompleted, "Grade 7");

    // School rejects College departmentId & cross-division class
    const schDeptReject = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "School With Dept",
          email: "bad.sch@test.local",
          phone: "+91 9000000011",
          appliedClassId: schoolClass.id,
          departmentId: deptCSId,
          academicYearId: ayA,
          divisionId: divSchool,
        },
        divSchool
      )
    );
    assert.equal(schDeptReject.status, 400);

    // 3. Higher Secondary application requires stream & persists stream cleanly
    const hsecMissingStream = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "No Stream HSec",
          email: "nostream.hsec@test.local",
          phone: "+91 9000000012",
          appliedClassId: hsecClassNoStream.id,
          academicYearId: ayA,
          divisionId: divHsec,
          divisionType: "HIGHER_SECONDARY",
        },
        divHsec
      )
    );
    assert.equal(hsecMissingStream.status, 400);

    const hsecPost = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Kabir HSec",
          email: "kabir.hsec@test.local",
          phone: "+91 9000000003",
          appliedClassId: hsecClassNoStream.id,
          stream: "Commerce",
          academicYearId: ayA,
          divisionId: divHsec,
          divisionType: "HIGHER_SECONDARY",
          previousSchoolOrCollege: "City High School",
          previousBoardOrUniversity: "ICSE Class 10",
          previousScorePercentage: 88.2,
          passingYear: 2026,
          documents: [{ documentName: "10th Grade Marksheet", isSubmitted: true }],
        },
        divHsec
      )
    );
    assert.equal(hsecPost.status, 200);
    const hsecJson = await hsecPost.json();
    assert.equal(hsecJson.data.divisionType, "HIGHER_SECONDARY");
    assert.equal(hsecJson.data.stream, "Commerce");
    assert.equal(hsecJson.data.classAppliedFor, "Class 11");

    // 4. Montessori application persists level, ageGroup, care notes cleanly
    const monPost = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Ira Montessori",
          email: "ira.mon@test.local",
          phone: "+91 9000000004",
          dob: "2022-07-01",
          appliedClassId: monteClass.id,
          montessoriLevel: "Primary (3-6 yrs)",
          ageGroup: "Primary / Casa (3 - 6 yrs)",
          academicYearId: ayA,
          divisionId: divMonte,
          divisionType: "MONTESSORI",
          previousSchoolOrCollege: "Home",
          previousBoardOrUniversity: "English / Kannada",
          qualificationDetails: "No allergies, enjoys blocks",
          documents: [{ documentName: "Immunization / Health Record", isSubmitted: true }],
        },
        divMonte
      )
    );
    assert.equal(monPost.status, 200);
    const monJson = await monPost.json();
    assert.equal(monJson.data.divisionType, "MONTESSORI");
    assert.equal(monJson.data.montessoriLevel, "Primary (3-6 yrs)");
    assert.equal(monJson.data.ageGroup, "Primary / Casa (3 - 6 yrs)");
    assert.equal(monJson.data.qualificationDetails, "No allergies, enjoys blocks");
    assert.equal(monJson.data.previousScorePercentage, null);

    // 5. Edit School app (Grade 8 -> Grade 9) while keeping Bug 3 doc data & verify GET reload
    const schEdit = await putAdmissionsRoute(
      makeReq(
        "PUT",
        {
          id: schJson.data.id,
          appliedClassId: schoolClass9.id,
          previousSchoolOrCollege: "Updated Valley Academy",
          previousClassCompleted: "Grade 8",
        },
        divSchool
      )
    );
    assert.equal(schEdit.status, 200);

    const listRes = await getAdmissionsRoute(makeReq("GET", undefined, divSchool));
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.data.length, 4);

    const loadedSchool = listJson.data.find((a: any) => a.id === schJson.data.id);
    assert.equal(loadedSchool.divisionType, "SCHOOL");
    assert.equal(loadedSchool.classAppliedFor, "Grade 9");
    assert.equal(loadedSchool.previousSchoolOrCollege, "Updated Valley Academy");
    assert.equal(loadedSchool.previousClassCompleted, "Grade 8");
    assert.equal(loadedSchool.documents.find((d: any) => d.documentName === "Birth Certificate")?.isSubmitted, true);

    const loadedCollege = listJson.data.find((a: any) => a.id === colJson.data.id);
    assert.equal(loadedCollege.divisionType, "COLLEGE");
    assert.equal(loadedCollege.qualificationDetails, "KCET Rank 1240");

    const loadedHsec = listJson.data.find((a: any) => a.id === hsecJson.data.id);
    assert.equal(loadedHsec.stream, "Commerce");

    const loadedMonte = listJson.data.find((a: any) => a.id === monJson.data.id);
    assert.equal(loadedMonte.ageGroup, "Primary / Casa (3 - 6 yrs)");

    // 6. Division context mismatch & Cross-tenant isolation
    const mismatchRes = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Mismatch",
          email: "mismatch@test.local",
          phone: "+91 9000000099",
          appliedClassId: schoolClass.id,
          academicYearId: ayA,
          divisionId: divCollege,
        },
        divSchool
      )
    );
    assert.equal(mismatchRes.status, 403);

    const tenantBAttempt = await postAdmissionsRoute(
      makeReq(
        "POST",
        {
          applicantName: "Cross Tenant",
          email: "cross@test.local",
          phone: "+91 9000000088",
          appliedClassId: schoolClass.id,
          academicYearId: ayA,
        },
        undefined,
        tokenB
      )
    );
    assert.equal(tenantBAttempt.status, 400);
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
