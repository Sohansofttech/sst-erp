import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55479;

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
  return rawSql.replace(/^\uFEFF/, "").split(/;\r?\n/).map((s) => s.trim()).filter(Boolean);
}

async function buildWorkbookBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fee Class XI");
  ws.addRow(["Column 1", "Academic Fee", "Fee Paid", "Admission / SATS Number"]);
  ws.addRow(["Unpaid One", 65000, 0, "ADM-1"]);
  ws.addRow(["Zero Fee", 0, 0, "ADM-2"]);
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

test("Fee import: UNPAID invoice creates no zero payment/receipt; zero academic quarantined", async () => {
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
  process.env.JWT_SECRET = "regression_jwt_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const { previewSheet, loadExistingKeyIndex, runSheet, getSheetConfig, loadWorkbook } = await import("../lib/services/fee-import");

  const instA = crypto.randomUUID();
  const ayA = crypto.randomUUID();
  const divA = crypto.randomUUID();
  const courseA = crypto.randomUUID();
  const classA = crypto.randomUUID();

  try {
    await db.institution.create({ data: { id: instA, name: "Unpaid Alpha", slug: "unpaid-alpha", code: "UNP-A", type: "SCHOOL", status: "ACTIVE" } });
    await db.institutionDivision.create({ data: { id: divA, institutionId: instA, name: "Science", code: "SCI", slug: "science", type: "HIGHER_SECONDARY" } });
    await db.academicYear.create({ data: { id: ayA, institutionId: instA, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31"), isCurrent: true } });
    await db.course.create({ data: { id: courseA, institutionId: instA, divisionId: divA, name: "1st PUC PCMB", code: "PCMB1", durationYears: 2, totalSemesters: 4 } });
    await db.class.create({ data: { id: classA, institutionId: instA, divisionId: divA, courseId: courseA, academicYearId: ayA, name: "1st PUC", code: "PUC1" } });
    await db.student.createMany({ data: [
      { institutionId: instA, rollNumber: "R-1", admissionNumber: "ADM-1", firstName: "U", lastName: "One", fullName: "U One" },
      { institutionId: instA, rollNumber: "R-2", admissionNumber: "ADM-2", firstName: "Z", lastName: "Two", fullName: "Z Two" },
    ] });

    const workbook = await loadWorkbook(await buildWorkbookBuffer());
    const config = getSheetConfig("Fee Class XI")!;
    const existing = await loadExistingKeyIndex(db, instA);
    const students = await db.student.findMany({ where: { institutionId: instA }, select: { id: true, admissionNumber: true, rollNumber: true, studentUniqueId: true } });

    const { plan } = previewSheet(workbook, config, existing, students, instA);
    assert.equal(plan.create, 1, "only the UNPAID candidate is creatable");
    assert.equal(plan.reject, 1, "zero academic fee row quarantined");

    const res = await runSheet(db, { institutionId: instA, actorUserId: crypto.randomUUID(), config, plan });
    assert.equal(res.created, 1, "one invoice created");
    assert.equal(res.paymentIds.length, 0, "no payment for UNPAID invoice");
    assert.equal(res.receiptIds.length, 0, "no receipt for UNPAID invoice");

    const inv = await db.feeInvoice.findFirst({ where: { institutionId: instA, studentId: students.find((s) => s.admissionNumber === "ADM-1")!.id } });
    assert.ok(inv, "invoice exists");
    assert.equal(inv!.totalAmount, 65000, "total = academic fee");
    assert.equal(inv!.paidAmount, 0, "paid = 0");
    assert.equal(inv!.outstandingAmount, 65000, "outstanding = total");
    assert.equal(inv!.status, "UNPAID", "status UNPAID");

    assert.equal(await db.feePayment.count({ where: { institutionId: instA } }), 0, "no zero-value payments");
    assert.equal(await db.feeReceipt.count({ where: { institutionId: instA } }), 0, "no zero-value receipts");
    assert.equal(await db.student.count({ where: { institutionId: instA } }), 2, "no student created");

    // Idempotent retry: no duplicate invoice/payment/receipt
    const existing2 = await loadExistingKeyIndex(db, instA);
    const { plan: plan2 } = previewSheet(workbook, config, existing2, students, instA);
    assert.equal(plan2.create, 0, "retry creates nothing");
    assert.equal(plan2.skip, 1, "retry skips existing invoice");
    await runSheet(db, { institutionId: instA, actorUserId: crypto.randomUUID(), config, plan: plan2 });
    assert.equal(await db.feeInvoice.count({ where: { institutionId: instA } }), 1, "still one invoice");
    assert.equal(await db.feePayment.count({ where: { institutionId: instA } }), 0, "still no payments");
    assert.equal(await db.feeReceipt.count({ where: { institutionId: instA } }), 0, "still no receipts");

    // --- INVOICE_ONLY mode: aggregate paid on invoice, no fabricated payment/receipt ---
    const instB = crypto.randomUUID();
    await db.institution.create({ data: { id: instB, name: "InvOnly", slug: "inv-only", code: "IVO", type: "SCHOOL", status: "ACTIVE" } });
    const stuB = await db.student.create({ data: { institutionId: instB, rollNumber: "R-1", admissionNumber: "ADM-1", firstName: "P", lastName: "One", fullName: "P One" } });
    const wb2 = new ExcelJS.Workbook();
    const ws2 = wb2.addWorksheet("Fee Class XI");
    ws2.addRow(["Column 1", "Academic Fee", "Fee Paid", "Admission / SATS Number"]);
    ws2.addRow(["Paid One", 1000, 400, "ADM-1"]);
    const workbook2 = await loadWorkbook(Buffer.from((await wb2.xlsx.writeBuffer()) as ArrayBuffer));
    const existingB = await loadExistingKeyIndex(db, instB);
    const studentsB = await db.student.findMany({ where: { institutionId: instB }, select: { id: true, admissionNumber: true, rollNumber: true, studentUniqueId: true } });
    const { plan: planB } = previewSheet(workbook2, config, existingB, studentsB, instB);
    const resB = await runSheet(db, { institutionId: instB, actorUserId: crypto.randomUUID(), config, plan: planB, mode: "INVOICE_ONLY" });
    assert.equal(resB.created, 1, "invoice created in invoice-only mode");
    assert.equal(resB.paymentIds.length, 0, "no payment in invoice-only mode");
    assert.equal(resB.receiptIds.length, 0, "no receipt in invoice-only mode");
    const invB = await db.feeInvoice.findFirst({ where: { institutionId: instB, studentId: stuB.id } });
    assert.equal(invB!.paidAmount, 400, "aggregate paid recorded on invoice");
    assert.equal(invB!.outstandingAmount, 600, "outstanding recomputed");
    assert.equal(invB!.status, "PARTIAL", "partial status from aggregate");
    assert.equal(await db.feePayment.count({ where: { institutionId: instB } }), 0, "no payments fabricated");
    assert.equal(await db.feeReceipt.count({ where: { institutionId: instB } }), 0, "no receipts fabricated");
  } finally {
    await pgServer.stop();
    await pg.close();
  }
});