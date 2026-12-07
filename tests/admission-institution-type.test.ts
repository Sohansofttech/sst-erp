import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55481;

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
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test("School vs College admission academic scope (form + API)", async () => {
  // Source-level guard: the admission form gates the Department field on the
  // institution's departments feature (disabled for SCHOOL).
  const pageSrc = fs.readFileSync(path.join(REPO_ROOT, "app/admin/admissions/page.tsx"), "utf8");
  assert.ok(pageSrc.includes('isFeatureEnabled(institutionKind, "departments")'), "form derives department visibility from institution type");
  assert.ok(/showDepartmentField\s*&&\s*\(/.test(pageSrc), "department field is conditionally rendered");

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
  process.env.JWT_SECRET = "admission_type_test_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/institution-admin.service");

  const college = crypto.randomUUID();
  const school = crypto.randomUUID();

  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Type College', 'type-college', 'TC', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Type School', 'type-school', 'TS', 'SCHOOL', 'ACTIVE', true, NOW())`,
      [college, school]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Type College', 'TC', 'type-college', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Type School', 'TS', 'type-school', 'SCHOOL', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [college, school]
    );

    const ayCollege = await db.academicYear.create({
      data: { institutionId: college, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") },
    });
    const aySchool = await db.academicYear.create({
      data: { institutionId: school, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") },
    });

    const collegeCourse = await db.course.create({ data: { institutionId: college, name: "B.Sc CS", code: "BSC-CS" } });
    const schoolCourse = await db.course.create({ data: { institutionId: school, name: "Grade 10", code: "G10" } });
    const collegeDept = await db.department.create({ data: { institutionId: college, name: "Science", code: "SCI" } });

    // College: valid department + course accepted.
    const collegeApp = await svc.createAdmissionApplication(college, {
      applicantName: "College Applicant",
      email: "college@example.com",
      phone: "9990001111",
      courseId: collegeCourse.id,
      academicYearId: ayCollege.id,
      departmentId: collegeDept.id,
    } as any);
    assert.ok(collegeApp.id);

    // School: no department reference is allowed (departments feature disabled).
    const schoolApp = await svc.createAdmissionApplication(school, {
      applicantName: "School Applicant",
      email: "school@example.com",
      phone: "9990002222",
      courseId: schoolCourse.id,
      academicYearId: aySchool.id,
    } as any);
    assert.ok(schoolApp.id);

    // School: supplying a departmentId is rejected.
    await assert.rejects(
      () => svc.createAdmissionApplication(school, {
        applicantName: "Bad School",
        email: "bad@example.com",
        phone: "9990003333",
        courseId: schoolCourse.id,
        academicYearId: aySchool.id,
        departmentId: collegeDept.id,
      } as any),
      /schools do not use departments/
    );

    // Cross-institution course reference is rejected for the college.
    await assert.rejects(
      () => svc.createAdmissionApplication(college, {
        applicantName: "Cross",
        email: "cross@example.com",
        phone: "9990004444",
        courseId: schoolCourse.id,
        academicYearId: ayCollege.id,
      } as any),
      /does not belong to this institution/
    );

    // Cross-institution department reference is rejected for the college.
    const otherDept = await db.department.create({ data: { institutionId: school, name: "Other", code: "OTH" } });
    await assert.rejects(
      () => svc.createAdmissionApplication(college, {
        applicantName: "Cross Dept",
        email: "crossdept@example.com",
        phone: "9990005555",
        courseId: collegeCourse.id,
        academicYearId: ayCollege.id,
        departmentId: otherDept.id,
      } as any),
      /does not belong to this institution/
    );

    // Update path also enforces scope.
    await assert.rejects(
      () => svc.updateAdmissionApplication(school, schoolApp.id, { departmentId: collegeDept.id } as any),
      /schools do not use departments/
    );

    // Existing workflow: meta + list still work for both institution types.
    const collegeMeta = await svc.getAdmissionMeta(college);
    const schoolMeta = await svc.getAdmissionMeta(school);
    assert.ok(collegeMeta.courses.length >= 1);
    assert.ok(schoolMeta.courses.length >= 1);
    const schoolList = await svc.getAdmissions(school);
    assert.equal(schoolList.length, 1);
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});