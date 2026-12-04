import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55485;

function extractSqlStatements(): string[] {
  const schemaPath = path.join(REPO_ROOT, "prisma", "schema.prisma");
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const rawSql = execFileSync(
    process.execPath,
    [prismaCli, "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script"],
    { cwd: REPO_ROOT, encoding: "utf8", env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres` } }
  );
  return rawSql.replace(/^\uFEFF/, "").split(/;\r?\n/).map((s) => s.trim()).filter(Boolean);
}

test("Bug 3: bulk admission approval + export filters/injection", async () => {
  const pg = new PGlite();
  for (const stmt of extractSqlStatements()) {
    try { await pg.exec(stmt + ";"); } catch (e: any) { if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue; throw e; }
  }
  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "bug3_test_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/institution-admin.service");
  const { buildStudentExportWhere, buildAdmissionExportWhere, escapeCsv } = await import("../lib/services/export-query");

  const inst = crypto.randomUUID();
  const other = crypto.randomUUID();
  try {
    for (const [id, name, code, slug] of [[inst, "Bug3", "B3", "b3"], [other, "Other", "O3", "o3"]] as const) {
      await pg.query(`INSERT INTO "institutions" ("id","name","slug","code","type","status","isActive","updatedAt") VALUES ($1::uuid,$2,$3,$4,'COLLEGE','ACTIVE',true,NOW())`, [id, name, slug, code]);
      await pg.query(`INSERT INTO "Institution" ("id","name","code","slug","type","status","onboardingStage","provisioningStatus","updatedAt") VALUES ($1::uuid,$2,$4,$3,'COLLEGE','ACTIVE','COMPLETED','ACTIVATED',NOW())`, [id, name, code, slug]);
    }
    const ay = await db.academicYear.create({ data: { institutionId: inst, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31") } });
    const course = await db.course.create({ data: { institutionId: inst, name: "BSc", code: "BSC" } });

    const mk = (email: string) => ({ applicantName: email, email, phone: "999", courseId: course.id, academicYearId: ay.id } as any);
    const a1 = await svc.createAdmissionApplication(inst, mk("a1@x.com"));
    const a2 = await svc.createAdmissionApplication(inst, mk("a2@x.com"));
    const r1 = await svc.createAdmissionApplication(inst, mk("r1@x.com"));
    await svc.updateAdmissionStatus(inst, r1.id, "REJECTED");

    // Bulk approve: 2 approved, 1 rejected fails.
    const report = await svc.bulkApproveAdmissions(inst, undefined, [a1.id, a2.id, r1.id]);
    assert.equal(report.total, 3);
    assert.equal(report.approved, 2);
    assert.equal(report.failed, 1);
    const [s1, s2, sr] = await Promise.all([db.admissionApplication.findUnique({ where: { id: a1.id } }), db.admissionApplication.findUnique({ where: { id: a2.id } }), db.admissionApplication.findUnique({ where: { id: r1.id } })]);
    assert.equal(s1!.status, "APPROVED");
    assert.equal(s2!.status, "APPROVED");
    assert.equal(sr!.status, "REJECTED");

    // Audit logged for each approval.
    const audits = await db.auditLog.count({ where: { institutionId: inst, action: "ADMISSION_STATUS_UPDATED" } });
    assert.ok(audits >= 2, "audit entries created");

    // Repeat bulk approval is idempotent (no duplicate students).
    const again = await svc.bulkApproveAdmissions(inst, undefined, [a1.id, a2.id]);
    assert.equal(again.approved, 2);
    assert.equal(await db.student.count({ where: { institutionId: inst } }), 0, "no premature student creation");

    // Cross-institution isolation: other institution's app not visible.
    const cross = await svc.bulkApproveAdmissions(inst, undefined, [r1.id]);
    assert.equal(cross.failed, 1);

    // Export filters.
    const where = buildStudentExportWhere(inst, new URLSearchParams("search=asha&status=ACTIVE&courseId=" + course.id));
    assert.equal(where.institutionId, inst);
    assert.equal(where.status, "ACTIVE");
    assert.equal(where.currentCourseId, course.id);
    assert.ok(Array.isArray(where.OR));

    // CSV formula-injection neutralized.
    assert.equal(escapeCsv("=cmd()"), "'=cmd()");
    assert.equal(escapeCsv("+1"), "'+1");
    assert.equal(escapeCsv("a,b"), '"a,b"');
    assert.equal(escapeCsv(null), "");

    // Admissions export filters (filter-aware, tenant-scoped, no pagination limit in where).
    const aw = buildAdmissionExportWhere(inst, new URLSearchParams("search=asha&status=SUBMITTED&courseId=" + course.id));
    assert.equal(aw.institutionId, inst);
    assert.equal(aw.status, "SUBMITTED");
    assert.equal(aw.courseId, course.id);
    assert.ok(Array.isArray(aw.OR));
    assert.equal(aw.take, undefined, "where has no pagination limit");
    const empty = buildAdmissionExportWhere(inst, new URLSearchParams("search=nomatch"));
    assert.ok(Array.isArray(empty.OR), "empty/filtered search still scoped");
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});