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

test("Fee import: preview, quarantine, isolation, and disabled legacy apply", async () => {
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

    // The old applier cannot represent reviewed opening balances safely.
    await assert.rejects(runSheet(db, { institutionId: instA, actorUserId: crypto.randomUUID(), config, plan }), /disabled/i);
    assert.equal(await db.feeInvoice.count({ where: { institutionId: instA } }), 0);
    assert.equal(await db.feePayment.count({ where: { institutionId: instA } }), 0);
    assert.equal(await db.feeReceipt.count({ where: { institutionId: instA } }), 0);

    // Repeated previews do not write or change the plan.
    const existing2 = await loadExistingKeyIndex(db, instA);
    const { plan: plan2 } = previewSheet(workbook, config, existing2, students, instA);
    assert.equal(plan2.create, 2);
    await assert.rejects(runSheet(db, { institutionId: instA, actorUserId: crypto.randomUUID(), config, plan: plan2 }), /disabled/i);
    assert.equal(await db.feePayment.count({ where: { institutionId: instA } }), 0);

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

    // No import audit is recorded when the disabled applier rejects the plan.
    const audits = await db.auditLog.findMany({ where: { institutionId: instA, action: "FEE_HISTORICAL_IMPORT" } });
    assert.equal(audits.length, 0);
  } finally {
    await pgServer.stop();
    await pg.close();
  }
});