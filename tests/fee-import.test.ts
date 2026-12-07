import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55477;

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

async function buildWorkbookBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fee Class XI");
  ws.addRow(["Column 1", "Academic Fee", "Fee Paid", "Admission / SATS Number"]);
  ws.addRow(["Student One", 1000, 400, "ADM-1"]);
  ws.addRow(["Student Two", 2000, 2000, "ADM-2"]);
  ws.addRow(["Ghost Student", 500, 0, "ADM-404"]);
  ws.addRow(["Student One Duplicate", 1000, 400, "ADM-1"]);
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

test("Fee import: preview, apply, idempotency, quarantine, isolation, no gateway", async () => {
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
  const { previewSheet, loadExistingKeyIndex, runSheet, getSheetConfig, buildErrorReportCsv } = await import(
    "../lib/services/fee-import"
  );

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const ayA = crypto.randomUUID();
  const divA = crypto.randomUUID();
  const courseA = crypto.randomUUID();
  const classA = crypto.randomUUID();

  try {
    await db.institution.create({ data: { id: instA, name: "Fee Alpha", slug: "fee-alpha", code: "FEE-A", type: "SCHOOL", status: "ACTIVE" } });
    await db.institution.create({ data: { id: instB, name: "Fee Beta", slug: "fee-beta", code: "FEE-B", type: "COLLEGE", status: "ACTIVE" } });
    await db.institutionDivision.create({ data: { id: divA, institutionId: instA, name: "Science", code: "SCI", slug: "science", type: "HIGHER_SECONDARY" } });
    await db.academicYear.create({ data: { id: ayA, institutionId: instA, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31"), isCurrent: true } });
    await db.course.create({ data: { id: courseA, institutionId: instA, divisionId: divA, name: "1st PUC PCMB", code: "PCMB1", durationYears: 2, totalSemesters: 4 } });
    await db.class.create({ data: { id: classA, institutionId: instA, divisionId: divA, courseId: courseA, academicYearId: ayA, name: "1st PUC", code: "PUC1" } });
    await db.student.createMany({
      data: [
        { institutionId: instA, rollNumber: "R-1", admissionNumber: "ADM-1", firstName: "One", lastName: "Student", fullName: "Student One" },
        { institutionId: instA, rollNumber: "R-2", admissionNumber: "ADM-2", firstName: "Two", lastName: "Student", fullName: "Student Two" },
        { institutionId: instB, rollNumber: "R-9", admissionNumber: "ADM-9", firstName: "Nine", lastName: "Student", fullName: "Student Nine" },
      ],
    });

    const buffer = await buildWorkbookBuffer();
    const { loadWorkbook } = await import("../lib/services/fee-import");
    const workbook = await loadWorkbook(buffer);
    const config = getSheetConfig("Fee Class XI")!;

    // 1) Preview
    const existing = await loadExistingKeyIndex(db, instA);
    const students = await db.student.findMany({ where: { institutionId: instA }, select: { id: true, admissionNumber: true, rollNumber: true, studentUniqueId: true } });
    const { plan } = previewSheet(workbook, config, existing, students, instA);
    assert.equal(plan.total, 4, "four data rows");
    assert.equal(plan.create, 2, "two creatable rows");
    assert.equal(plan.reject, 2, "one no-student + one duplicate-in-file");
    assert.equal(plan.skip, 0, "nothing imported yet");

    // 2) Apply
    const result = await runSheet(db, { institutionId: instA, actorUserId: crypto.randomUUID(), config, plan });
    assert.equal(result.created, 2, "two rows created");
    assert.equal(result.receiptIds.length, 2, "two receipts");

    const payments = await db.feePayment.findMany({ where: { institutionId: instA } });
    assert.equal(payments.length, 2, "two payments");
    for (const p of payments) {
      assert.equal(p.status, "SUCCESS", "historical payment is SUCCESS");
      assert.equal(p.backendVerified, true, "backend verified");
      assert.equal(p.gatewaySignature, "HISTORICAL_IMPORT", "marked historical, never gateway");
      assert.ok(p.transactionRef.startsWith(`IMPFEE-${instA}-`), "deterministic synthetic transactionRef");
    }

    // 3) Idempotent re-preview + re-apply
    const existing2 = await loadExistingKeyIndex(db, instA);
    const { plan: plan2 } = previewSheet(workbook, config, existing2, students, instA);
    assert.equal(plan2.create, 0, "no new creates on retry");
    assert.equal(plan2.skip, 2, "two idempotent skips");
    const result2 = await runSheet(db, { institutionId: instA, actorUserId: crypto.randomUUID(), config, plan: plan2 });
    assert.equal(result2.created, 0, "retry created nothing");
    assert.equal(result2.skipped, 2, "retry skipped both");

    const finalPayments = await db.feePayment.findMany({ where: { institutionId: instA } });
    assert.equal(finalPayments.length, 2, "no duplicate payments after retry");

    // 4) Institution isolation: ADM-9 belongs to instB
    const ghost = await db.student.findFirst({ where: { institutionId: instB, admissionNumber: "ADM-9" } });
    assert.ok(ghost, "instB student exists");
    const isoConfig = config;
    const isoExisting = await loadExistingKeyIndex(db, instA);
    const isoWorkbook = new ExcelJS.Workbook();
    const isoWs = isoWorkbook.addWorksheet("Fee Class XI");
    isoWs.addRow(["Column 1", "Academic Fee", "Fee Paid", "Admission / SATS Number"]);
    isoWs.addRow(["Nine", 100, 100, "ADM-9"]);
    const { plan: isoPlan } = previewSheet(isoWorkbook, isoConfig, isoExisting, students, instA);
    assert.equal(isoPlan.reject, 1, "cross-institution student rejected");

    // 5) Error report
    const csv = buildErrorReportCsv(plan.quarantined.map((q) => ({ rowNumber: q.rowNumber, sheetName: "Fee Class XI", reason: q.reason, data: q.data as any })));
    assert.ok(csv.includes("rowNumber") || csv.includes("sheetName"), "csv header present");
    assert.ok(csv.includes("ADM-404") || csv.includes("No matching student"), "csv captures rejected reason");

    // 6) Expense target is unsupported (no Expense model)
    assert.equal(getSheetConfig("Expenses")!.target, "EXPENSE", "expenses mapped to unsupported target");

    // 7) Audit trail written
    const audits = await db.auditLog.findMany({ where: { institutionId: instA, action: "FEE_HISTORICAL_IMPORT" } });
    assert.ok(audits.length >= 1, "audit entry recorded");
  } finally {
    await pgServer.stop();
    await pg.close();
  }
});