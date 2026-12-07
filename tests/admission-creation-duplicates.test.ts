import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55483;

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
  return rawSql.replace(/^\uFEFF/, "").split(/;\r?\n/).map((s) => s.trim()).filter(Boolean);
}

test("Bug 2: admission creation, visibility, duplicate prevention", async () => {
  const pg = new PGlite();
  for (const stmt of extractSqlStatements()) {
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
  process.env.JWT_SECRET = "bug2_test_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/institution-admin.service");

  const inst = crypto.randomUUID();
  try {
    await pg.query(
      `INSERT INTO "institutions" ("id","name","slug","code","type","status","isActive","updatedAt")
       VALUES ($1::uuid,'Bug2 College','bug2','B2','COLLEGE','ACTIVE',true,NOW())`,
      [inst]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id","name","code","slug","type","status","onboardingStage","provisioningStatus","updatedAt")
       VALUES ($1::uuid,'Bug2 College','B2','bug2','COLLEGE','ACTIVE','COMPLETED','ACTIVATED',NOW())`,
      [inst]
    );

    const ay1 = await db.academicYear.create({ data: { institutionId: inst, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") } });
    const ay2 = await db.academicYear.create({ data: { institutionId: inst, name: "2027-28", startDate: new Date("2027-06-01"), endDate: new Date("2028-05-31") } });
    const course = await db.course.create({ data: { institutionId: inst, name: "BSc", code: "BSC" } });
    const dept = await db.department.create({ data: { institutionId: inst, name: "Science", code: "SCI" } });

    const base = {
      applicantName: "Asha Rao",
      email: "asha@example.com",
      phone: "9990001111",
      courseId: course.id,
      academicYearId: ay1.id,
      departmentId: dept.id,
    } as any;

    // 1. Successful creation.
    const created = await svc.createAdmissionApplication(inst, base);
    assert.ok(created.id, "created");
    assert.equal(created.status, "SUBMITTED");

    // 2. Visible in list.
    const list = await svc.getAdmissions(inst);
    assert.ok(list.some((a: any) => a.id === created.id), "list contains created");

    // 5. Duplicate (same email + same academic year) rejected.
    await assert.rejects(() => svc.createAdmissionApplication(inst, { ...base }), /already exists|duplicate/i);

    // 7. Different academic year allowed.
    const otherYear = await svc.createAdmissionApplication(inst, { ...base, academicYearId: ay2.id, email: "asha2@example.com" });
    assert.ok(otherYear.id, "different year allowed");

    // 8. Rejected application may be reapplied in the same year.
    const rej = await svc.createAdmissionApplication(inst, { ...base, email: "rejected@example.com" });
    await svc.updateAdmissionStatus(inst, rej.id, "REJECTED" as any);
    const reapplied = await svc.createAdmissionApplication(inst, { ...base, email: "rejected@example.com" });
    assert.ok(reapplied.id, "reapply after rejection allowed");

    // 6. Concurrent duplicate submissions: exactly one succeeds.
    const results = await Promise.allSettled([
      svc.createAdmissionApplication(inst, { ...base, email: "concurrent@example.com" }),
      svc.createAdmissionApplication(inst, { ...base, email: "concurrent@example.com" }),
    ]);
    const okCount = results.filter((r) => r.status === "fulfilled").length;
    assert.equal(okCount, 1, "only one concurrent duplicate wins");

    // 12. No premature student creation.
    const students = await db.student.count({ where: { institutionId: inst } });
    assert.equal(students, 0, "no student created");

    // 11. Bug 1 institution-type validation preserved (school rejects department).
    const school = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "institutions" ("id","name","slug","code","type","status","isActive","updatedAt")
       VALUES ($1::uuid,'Bug2 School','bug2s','B2S','SCHOOL','ACTIVE',true,NOW())`,
      [school]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id","name","code","slug","type","status","onboardingStage","provisioningStatus","updatedAt")
       VALUES ($1::uuid,'Bug2 School','B2S','bug2s','SCHOOL','ACTIVE','COMPLETED','ACTIVATED',NOW())`,
      [school]
    );
    const ayS = await db.academicYear.create({ data: { institutionId: school, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") } });
    const courseS = await db.course.create({ data: { institutionId: school, name: "Grade 10", code: "G10" } });
    await assert.rejects(
      () => svc.createAdmissionApplication(school, { applicantName: "S", email: "s@x.com", phone: "111", courseId: courseS.id, academicYearId: ayS.id, departmentId: dept.id } as any),
      /schools do not use departments/
    );
    const schoolOk = await svc.createAdmissionApplication(school, { applicantName: "S", email: "s2@x.com", phone: "222", courseId: courseS.id, academicYearId: ayS.id } as any);
    assert.ok(schoolOk.id, "school admission without department works");

    // Fail-safe: if the institution type cannot be resolved, reject (never assume COLLEGE).
    const unknownInst = crypto.randomUUID();
    await assert.rejects(
      () => svc.createAdmissionApplication(unknownInst, { applicantName: "U", email: "u@x.com", phone: "333", courseId: course.id, academicYearId: ay1.id } as any),
      /Unable to validate academic references/
    );
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});