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
  assert.match(pageSrc, /setSelectedDeptId\(app\.departmentId\)/, "editing restores the saved department selection");
  assert.match(pageSrc, /departmentId:\s*showDepartmentField\s*\?\s*selectedDepartmentId\s*:\s*undefined/, "School submissions omit departmentId");
  assert.match(pageSrc, /json\.meta\.assignableDepartments/, "the form loads only explicitly assignable departments");
  assert.match(pageSrc, /inactive; current assignment/, "editing preserves and displays an inactive saved assignment");
  assert.match(pageSrc, /departmentId:\s*item\.department\?\.id/, "application mapping prefers the independently saved department");
  assert.doesNotMatch(pageSrc.match(/departmentId:\s*item\.department\?\.id[^\n]*/)?.[0] || "", /course\?\./, "course department is not used as an application assignment fallback");
  assert.match(pageSrc, /departmentName:\s*item\.department\?\.name/, "lists and details use the saved department name");
  const courseSelect = pageSrc.match(/value=\{selectedCourseId\}([\s\S]*?)<\/select>/)?.[1] || "";
  assert.doesNotMatch(courseSelect, /setSelectedDeptId/, "changing course does not overwrite the selected department");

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

    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'ADMISSION_TYPE_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
      [planId]
    );
    await pg.query(
      `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW())`,
      [crypto.randomUUID(), college, planId]
    );

    const ayCollege = await db.academicYear.create({
      data: { institutionId: college, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") },
    });
    const aySchool = await db.academicYear.create({
      data: { institutionId: school, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") },
    });

    const courseDepartment = await db.department.create({
      data: { institutionId: college, name: "Computer Science", code: "CS" },
    });
    const collegeDept = await db.department.create({
      data: { institutionId: college, name: "Physics", code: "PHY" },
    });
    const collegeCourse = await db.course.create({
      data: {
        institutionId: college,
        name: "B.Sc CS",
        code: "BSC-CS",
        departmentId: courseDepartment.id,
        department: courseDepartment.name,
      },
    });
    const schoolCourse = await db.course.create({ data: { institutionId: school, name: "Grade 10", code: "G10" } });

    // College: the applicant's selected department is independent of the course's department.
    const collegeApp = await svc.createAdmissionApplication(college, {
      applicantName: "College Applicant",
      email: "college@example.com",
      phone: "9990001111",
      courseId: collegeCourse.id,
      academicYearId: ayCollege.id,
      departmentId: collegeDept.id,
    } as any);
    assert.ok(collegeApp.id);
    assert.equal((collegeApp as any).departmentId, collegeDept.id);
    assert.equal((collegeApp as any).department.id, collegeDept.id);
    assert.notEqual((collegeApp as any).department.id, collegeCourse.departmentId);

    const editedDepartment = await db.department.create({
      data: { institutionId: college, name: "Humanities", code: "HUM" },
    });
    const editedApplication = await svc.updateAdmissionApplication(college, collegeApp.id, {
      departmentId: editedDepartment.id,
    } as any);
    assert.equal((editedApplication as any).departmentId, editedDepartment.id);
    assert.equal((editedApplication as any).department.name, editedDepartment.name);
    const collegeList = await svc.getAdmissions(college);
    const listedCollegeApp = collegeList.find((application: any) => application.id === collegeApp.id) as any;
    assert.equal(listedCollegeApp.departmentId, editedDepartment.id);
    assert.equal(listedCollegeApp.department.name, editedDepartment.name);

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

    await assert.rejects(
      () => svc.createAdmissionApplication(college, {
        applicantName: "Invalid Department",
        email: "invalid-dept@example.com",
        phone: "9990006666",
        courseId: collegeCourse.id,
        academicYearId: ayCollege.id,
        departmentId: crypto.randomUUID(),
      } as any),
      /does not belong to this institution/
    );

    const inactiveDept = await db.department.create({
      data: { institutionId: college, name: "Inactive", code: "INACT", status: "INACTIVE" },
    });
    await assert.rejects(
      () => svc.createAdmissionApplication(college, {
        applicantName: "Inactive Department",
        email: "inactive-dept@example.com",
        phone: "9990007777",
        courseId: collegeCourse.id,
        academicYearId: ayCollege.id,
        departmentId: inactiveDept.id,
      } as any),
      /department is inactive/i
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

    // Converting the edited college application preserves the selected independent department on the student record.
    const converted = await svc.convertAdmissionApplicationToStudent(college, collegeApp.id);
    assert.equal(converted.success, true);
    const enrolledStudent = await db.student.findUnique({
      where: { id: converted.studentId },
      select: { currentDepartmentId: true, currentCourseId: true },
    });
    assert.equal(enrolledStudent?.currentDepartmentId, editedDepartment.id);
    assert.equal(enrolledStudent?.currentCourseId, collegeCourse.id);

    // Existing workflow: meta + list still work for both institution types.
    const collegeMeta = await svc.getAdmissionMeta(college);
    const schoolMeta = await svc.getAdmissionMeta(school);
    assert.ok(collegeMeta.courses.length >= 1);
    assert.ok(schoolMeta.courses.length >= 1);
    assert.ok(collegeMeta.assignableDepartments.some((department: any) => department.id === editedDepartment.id));
    assert.ok(!collegeMeta.assignableDepartments.some((department: any) => department.id === inactiveDept.id));
    assert.deepEqual(schoolMeta.assignableDepartments, []);
    const schoolList = await svc.getAdmissions(school);
    assert.equal(schoolList.length, 1);

    // Pre-migration compatibility: when admission_applications.departmentId does not exist yet on live DB,
    // getAdmissions omits departmentId/department and explicit department writes return 503 SCHEMA_MIGRATION_PENDING.
    const {
      resetAdmissionDepartmentCapabilityForTests,
      AdmissionDepartmentMigrationPendingError,
    } = await import("../lib/services/department-compat");
    const migSql = fs.readFileSync(
      path.join(REPO_ROOT, "prisma/migrations/20261217_admission_application_department/migration.sql"),
      "utf8"
    );
    assert.ok(migSql.includes("admission_applications_departmentId_fkey"), "migration handles legacy TEXT institutionId safely");
    assert.doesNotMatch(pageSrc, /editingApp\?\.departmentId === selectedDeptId && !selectedDepartmentIsAssignable/, "unassigned empty selection should not render a disabled option");

    try {
      resetAdmissionDepartmentCapabilityForTests(false);
      const legacyList = await svc.getAdmissions(school);
      assert.equal(legacyList.length, 1);
      await assert.rejects(
        () =>
          svc.createAdmissionApplication(college, {
            applicantName: "Pending Mig Applicant",
            email: "pending-mig@example.com",
            phone: "9990008888",
            courseId: collegeCourse.id,
            academicYearId: ayCollege.id,
            departmentId: editedDepartment.id,
          } as any),
        (err: any) =>
          err instanceof AdmissionDepartmentMigrationPendingError &&
          err.statusCode === 503 &&
          err.code === "SCHEMA_MIGRATION_PENDING"
      );
    } finally {
      resetAdmissionDepartmentCapabilityForTests(null);
    }
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});

test("admission_applications department migration enforces DB-level tenant ownership across legacy TEXT vs UUID institutionId", async () => {
  const migrationSql = fs.readFileSync(
    path.join(REPO_ROOT, "prisma/migrations/20261217_admission_application_department/migration.sql"),
    "utf8"
  );
  const pg = new PGlite();

  try {
    const instA = crypto.randomUUID();
    const instB = crypto.randomUUID();
    const deptA = crypto.randomUUID();
    const deptB = crypto.randomUUID();

    await pg.exec(`
      CREATE TABLE public."Department" (
        id UUID PRIMARY KEY,
        "institutionId" UUID NOT NULL,
        CONSTRAINT "Department_id_institutionId_key" UNIQUE (id, "institutionId")
      );
      CREATE TABLE public.admission_applications (
        id TEXT PRIMARY KEY,
        "institutionId" TEXT NOT NULL
      );
    `);

    await pg.query(
      `INSERT INTO public."Department" (id, "institutionId") VALUES ($1, $2), ($3, $4)`,
      [deptA, instA, deptB, instB]
    );
    await pg.query(
      `INSERT INTO public.admission_applications (id, "institutionId") VALUES ($1, $2)`,
      ["app_legacy_existing", instA]
    );

    // Run migration twice to prove idempotency on legacy TEXT vs UUID institutionId schema.
    await pg.exec(migrationSql);
    await pg.exec(migrationSql);

    const existingRow = await pg.query<{ departmentId: string | null }>(
      `SELECT "departmentId" FROM public.admission_applications WHERE id = 'app_legacy_existing'`
    );
    assert.equal(existingRow.rows[0]?.departmentId, null);

    // Same-institution department assignment succeeds.
    await pg.query(
      `INSERT INTO public.admission_applications (id, "institutionId", "departmentId") VALUES ($1, $2, $3)`,
      ["app_same_tenant", instA, deptA]
    );

    // Cross-institution insert must be rejected by DB trigger.
    await assert.rejects(
      () =>
        pg.query(
          `INSERT INTO public.admission_applications (id, "institutionId", "departmentId") VALUES ($1, $2, $3)`,
          ["app_cross_tenant_insert", instA, deptB]
        ),
      (err: any) => err?.code === "23503"
    );

    // Cross-institution update of departmentId must be rejected by DB trigger.
    await assert.rejects(
      () =>
        pg.query(
          `UPDATE public.admission_applications SET "departmentId" = $1 WHERE id = $2`,
          [deptB, "app_same_tenant"]
        ),
      (err: any) => err?.code === "23503"
    );

    // Changing admission application's institutionId away from department's institution must be rejected.
    await assert.rejects(
      () =>
        pg.query(
          `UPDATE public.admission_applications SET "institutionId" = $1 WHERE id = $2`,
          [instB, "app_same_tenant"]
        ),
      (err: any) => err?.code === "23503"
    );

    // Reassigning a referenced Department to another institution must be rejected.
    await assert.rejects(
      () =>
        pg.query(
          `UPDATE public."Department" SET "institutionId" = $1 WHERE id = $2`,
          [instB, deptA]
        ),
      (err: any) => err?.code === "23503"
    );

    // Deleting a referenced Department respects ON DELETE RESTRICT.
    await assert.rejects(
      () => pg.query(`DELETE FROM public."Department" WHERE id = $1`, [deptA]),
      (err: any) => err?.code === "23503"
    );
  } finally {
    await pg.close().catch(() => {});
  }
});
