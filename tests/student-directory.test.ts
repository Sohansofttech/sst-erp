import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55451;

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

test("Student Directory: mappings, filters, search, sort, pagination, archive/restore, isolation", async () => {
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
  const { resolveAdminContext } = await import("../lib/security/admin-auth");
  const {
    getStudents,
    listStudentsDirectory,
    countStudents,
    archiveOrDeleteStudent,
    restoreStudent,
    createDepartment,
    createCourse,
    createClass,
  } = await import("../lib/services/institution-admin.service");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const ayA = crypto.randomUUID();

  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Dir Alpha', 'dir-alpha', 'DIR-A', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Dir Beta', 'dir-beta', 'DIR-B', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Dir Alpha', 'DIR-A', 'dir-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Dir Beta', 'DIR-B', 'dir-beta', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );

    const fakeHash = "$2b$10$regressiontestfakehashvalue1234567890123456789012";
    await pg.query(
      `INSERT INTO "User" ("id", "name", "email", "status", "platformRole", "updatedAt")
       VALUES ($1::uuid, 'Dir Admin A', 'diradmin@dir-alpha.test', 'ACTIVE', 'NONE', NOW())`,
      [adminAId]
    );
    await pg.query(
      `INSERT INTO "users" ("id", "name", "fullName", "email", "institutionId", "role", "status", "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Dir Admin A', 'Dir Admin A', 'diradmin@dir-alpha.test', $2::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $3, NOW())`,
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

    const dept = await createDepartment(instA, { name: "Computer Science", code: "CSE" });
    const course = await createCourse(instA, {
      name: "B.Tech CSE",
      code: "BTCSE",
      departmentId: dept.id,
      durationYears: 4,
      totalSemesters: 8,
    });
    const cls = await createClass(instA, {
      name: "CSE First Year",
      courseId: course.id,
      academicYearId: ayA,
      semester: 1,
    });
    const existingSecs = await db.section.findMany({ where: { classId: cls.id } });
    const secA = existingSecs[0];
    const secEmpty = await db.section.create({
      data: { institutionId: instA, classId: cls.id, name: "Section B (empty)" },
    });

    // Seed 205 students in institution A (>200 to exercise pagination beyond the old cap).
    const rows: any[] = [];
    for (let i = 0; i < 205; i++) {
      const inSection = i < 200; // 200 assigned to secA, 5 unassigned
      rows.push({
        institutionId: instA,
        rollNumber: `ROLL-${String(i).padStart(4, "0")}`,
        admissionNumber: `ADM-${String(i).padStart(4, "0")}`,
        studentUniqueId: `UID-${String(i).padStart(4, "0")}`,
        firstName: `First${i}`,
        lastName: `Last${i}`,
        fullName: `Student ${i} Alpha`,
        email: `student${i}@dir-alpha.test`,
        phone: i === 7 ? "+919876543210" : null,
        status: i === 204 ? "INACTIVE" : "ACTIVE",
        currentAcademicYearId: ayA,
        currentDepartmentId: dept.id,
        currentCourseId: course.id,
        currentClassId: cls.id,
        currentSectionId: inSection ? secA.id : null,
      });
    }
    await db.student.createMany({ data: rows });

    // Institution B student (tenant isolation).
    const bStudent = await db.student.create({
      data: {
        institutionId: instB,
        rollNumber: "ROLL-B-0001",
        admissionNumber: "ADM-B-0001",
        studentUniqueId: "UID-B-0001",
        firstName: "Beta",
        lastName: "Student",
        fullName: "Beta Student",
        email: "beta@dir-beta.test",
        status: "ACTIVE",
      },
    });

    // 1. Department & section mapping surface the correct FK values.
    const firstPage = await getStudents(instA, { page: 1, pageSize: 5, sort: "roll", order: "asc" });
    assert.equal(firstPage[0].currentDepartmentId, dept.id, "department FK mapped");
    assert.equal(firstPage[0].currentSectionId, secA.id, "section FK mapped (assigned)");
    const unassigned = await getStudents(instA, { sectionId: secA.id, page: 1, pageSize: 500 });
    assert.ok(unassigned.every((s: any) => s.currentSectionId === secA.id), "section filter works");
    const noSection = (await getStudents(instA, { page: 1, pageSize: 500 })).filter(
      (s: any) => !s.currentSectionId
    );
    assert.equal(noSection.length, 5, "5 unassigned students present");

    // 2. Every filter.
    assert.equal(await countStudents(instA, { academicYearId: ayA }), 205, "academicYear filter");
    assert.equal(await countStudents(instA, { departmentId: dept.id }), 205, "department filter");
    assert.equal(await countStudents(instA, { courseId: course.id }), 205, "course filter");
    assert.equal(await countStudents(instA, { classId: cls.id }), 205, "class filter");
    assert.equal(await countStudents(instA, { sectionId: secA.id }), 200, "section filter count");
    assert.equal(await countStudents(instA, { status: "INACTIVE" }), 1, "status filter");

    // 3. Search by all five identifiers.
    assert.equal(await countStudents(instA, { search: "Student 42 Alpha" }), 1, "search name");
    assert.equal(await countStudents(instA, { search: "UID-0042" }), 1, "search studentUniqueId");
    assert.equal(await countStudents(instA, { search: "ADM-0042" }), 1, "search admissionNumber");
    assert.equal(await countStudents(instA, { search: "ROLL-0042" }), 1, "search rollNumber");
    assert.equal(await countStudents(instA, { search: "student42@dir-alpha.test" }), 1, "search email");

    // 4. Sorting.
    const asc = await getStudents(instA, { sort: "roll", order: "asc", page: 1, pageSize: 3 });
    assert.ok(asc[0].rollNumber <= asc[1].rollNumber && asc[1].rollNumber <= asc[2].rollNumber, "sort roll asc");

    // 5. Pagination beyond 200.
    const total = await countStudents(instA);
    assert.equal(total, 205, "total 205");
    const p1 = await listStudentsDirectory(instA, { page: 1, pageSize: 100 });
    const p3 = await listStudentsDirectory(instA, { page: 3, pageSize: 100 });
    assert.equal(p1.items.length, 100, "page1 size");
    assert.equal(p1.total, 205, "page1 total");
    assert.equal(p3.items.length, 5, "page3 remainder (beyond 200)");

    // 6. Empty configured section has no students but exists.
    assert.equal(await countStudents(instA, { sectionId: secEmpty.id }), 0, "empty section 0 students");
    const secExists = await db.section.findUnique({ where: { id: secEmpty.id } });
    assert.ok(secExists, "empty section is configured");

    // 7. Archive then restore.
    const target = await db.student.findFirst({ where: { institutionId: instA, rollNumber: "ROLL-0010" } });
    await archiveOrDeleteStudent(instA, target.id, "ARCHIVE");
    const afterArchive = await db.student.findUnique({ where: { id: target.id } });
    assert.equal(afterArchive.status, "INACTIVE", "archived -> INACTIVE");
    await restoreStudent(instA, target.id, adminAId);
    const afterRestore = await db.student.findUnique({ where: { id: target.id } });
    assert.equal(afterRestore.status, "ACTIVE", "restored -> ACTIVE");

    // 8. Tenant isolation: B student never appears for A.
    assert.equal(await countStudents(instA, { search: "ROLL-B-0001" }), 0, "no cross-tenant search hit");
    assert.equal(await countStudents(instB, { search: "ROLL-B-0001" }), 1, "B sees own student");

    // 9. Unauthorized: a STUDENT token is rejected by admin context.
    const studentToken = await signToken({
      userId: crypto.randomUUID(),
      email: "stud@dir-alpha.test",
      fullName: "Plain Student",
      name: "Plain Student",
      role: "STUDENT",
      institutionId: instA,
      institutionName: "Dir Alpha",
      institutionCode: "DIR-A",
      institutionSlug: "dir-alpha",
      permissions: [],
      assignedRoles: ["STUDENT"],
      passwordSig: computePasswordSignature(fakeHash),
    });
    const unauthorizedReq = new NextRequest("http://localhost:3001/api/admin/students", {
      headers: { cookie: `erp_session=${studentToken}` },
    });
    await assert.rejects(() => resolveAdminContext(unauthorizedReq), /Forbidden|permission|admin/i);

    // 10. Phone search (server-side).
    assert.equal(await countStudents(instA, { search: "+919876543210" }), 1, "search phone");
    assert.equal(await countStudents(instA, { search: "9876543210" }), 1, "search phone partial");

    // 11. Deterministic pagination: no duplicate/skip across pages, stable order.
    const seen = new Set<string>();
    let duplicates = 0;
    let traversal = 0;
    for (let p = 1; p <= 3; p++) {
      const pageRes = await listStudentsDirectory(instA, { page: p, pageSize: 100, sort: "createdAt", order: "desc" });
      for (const s of pageRes.items as any[]) {
        traversal += 1;
        if (seen.has(s.id)) duplicates += 1;
        seen.add(s.id);
      }
    }
    assert.equal(traversal, 205, "traversal covers all 205");
    assert.equal(duplicates, 0, "no duplicate rows across pages");
    assert.equal(seen.size, 205, "205 unique ids (no skips)");
    // Re-fetch page 1 and confirm identical ordering (deterministic tiebreak).
    const p1again = await listStudentsDirectory(instA, { page: 1, pageSize: 100, sort: "createdAt", order: "desc" });
    const firstPass = await listStudentsDirectory(instA, { page: 1, pageSize: 100, sort: "createdAt", order: "desc" });
    assert.deepEqual(
      p1again.items.map((s: any) => s.id),
      firstPass.items.map((s: any) => s.id),
      "page 1 ordering is stable across calls"
    );

    // 12. Department-to-course reset guard exists in the page source.
    const pageSrc = fs.readFileSync(path.join(REPO_ROOT, "app", "admin", "students", "page.tsx"), "utf8");
    assert.match(
      pageSrc,
      /availableCourses\.some\(\(c\) => c\.id === courseFilter\)/,
      "courseFilter resets when invalid for the selected department"
    );

    // 13. Directory API default status is ACTIVE (backward compatible).
    const { GET: directoryGet } = await import("../app/api/admin/students/directory/route");
    const adminToken = await signToken({
      userId: adminAId,
      email: "diradmin@dir-alpha.test",
      fullName: "Dir Admin A",
      name: "Dir Admin A",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Dir Alpha",
      institutionCode: "DIR-A",
      institutionSlug: "dir-alpha",
      permissions: ["ADMIN_ALL"],
      assignedRoles: ["INSTITUTION_ADMIN"],
      passwordSig: computePasswordSignature(fakeHash),
    });
    const dirReq = new NextRequest("http://localhost:3001/api/admin/students/directory", {
      headers: { cookie: `erp_session=${adminToken}` },
    });
    const dirRes = await directoryGet(dirReq);
    const dirJson = await dirRes.json();
    assert.equal(dirJson.success, true, "directory GET success");
    assert.equal(dirJson.total, 204, "directory defaults to ACTIVE only (excludes 1 INACTIVE)");
    assert.ok(
      dirJson.data.every((d: any) => d.status === "ACTIVE"),
      "directory default returns only ACTIVE students"
    );

    // Source-level guard: store mapper reads the current* FK fields.
    const storeSrc = fs.readFileSync(path.join(REPO_ROOT, "lib", "store.tsx"), "utf8");
    assert.match(storeSrc, /currentDepartmentId/, "store maps currentDepartmentId");
    assert.match(storeSrc, /currentSectionId/, "store maps currentSectionId");
    assert.match(storeSrc, /currentSectionRel/, "store maps currentSectionRel relation");
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});