import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55478;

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
  ws.addRow(["Partial One", 1000, 400, "ADM-1"]);
  ws.addRow(["No Identifier", 500, 0, ""]);
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

test("Fee import security: isolation, partial, no name-only, gateway rejection, audit", async () => {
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
  process.env.PAYMENT_GATEWAY_SECRET = "unit_test_gateway_secret_value";

  const db = (await import("../lib/db")).default;
  const { previewSheet, loadExistingKeyIndex, runSheet, getSheetConfig, loadWorkbook } = await import(
    "../lib/services/fee-import"
  );
  const { verifyAndProcessPayment } = await import("../lib/services/payment.service");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const ayA = crypto.randomUUID();
  const divA = crypto.randomUUID();
  const courseA = crypto.randomUUID();
  const classA = crypto.randomUUID();
  const actorA = crypto.randomUUID();

  try {
    await db.institution.create({ data: { id: instA, name: "Sec Alpha", slug: "sec-alpha", code: "SEC-A", type: "SCHOOL", status: "ACTIVE" } });
    await db.institution.create({ data: { id: instB, name: "Sec Beta", slug: "sec-beta", code: "SEC-B", type: "SCHOOL", status: "ACTIVE" } });
    await db.institutionDivision.create({ data: { id: divA, institutionId: instA, name: "Science", code: "SCI", slug: "science", type: "HIGHER_SECONDARY" } });
    await db.academicYear.create({ data: { id: ayA, institutionId: instA, name: "2026-27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31"), isCurrent: true } });
    await db.course.create({ data: { id: courseA, institutionId: instA, divisionId: divA, name: "1st PUC PCMB", code: "PCMB1", durationYears: 2, totalSemesters: 4 } });
    await db.class.create({ data: { id: classA, institutionId: instA, divisionId: divA, courseId: courseA, academicYearId: ayA, name: "1st PUC", code: "PUC1" } });

    const studentA = await db.student.create({ data: { institutionId: instA, rollNumber: "R-1", admissionNumber: "ADM-1", firstName: "A", lastName: "One", fullName: "A One" } });
    const studentB = await db.student.create({ data: { institutionId: instB, rollNumber: "R-9", admissionNumber: "ADM-1", firstName: "B", lastName: "One", fullName: "B One" } });

    const beforeCount = await db.student.count();
    const buffer = await buildWorkbookBuffer();
    const workbook = await loadWorkbook(buffer);
    const config = getSheetConfig("Fee Class XI")!;

    // --- Institution A import ---
    const existingA = await loadExistingKeyIndex(db, instA);
    const studentsA = await db.student.findMany({ where: { institutionId: instA }, select: { id: true, admissionNumber: true, rollNumber: true, studentUniqueId: true } });
    const { plan: planA } = previewSheet(workbook, config, existingA, studentsA, instA);
    assert.equal(planA.create, 1, "one creatable (partial) row");
    assert.equal(planA.reject, 1, "name-only row rejected");

    const resA = await runSheet(db, { institutionId: instA, actorUserId: actorA, config, plan: planA });
    assert.equal(resA.created, 1, "A created one");

    const invA = await db.feeInvoice.findFirst({ where: { institutionId: instA, studentId: studentA.id } });
    assert.ok(invA, "invoice A exists");
    assert.equal(invA!.totalAmount, 1000, "total = academic fee");
    assert.equal(invA!.paidAmount, 400, "paid = fee paid");
    assert.equal(invA!.outstandingAmount, 600, "outstanding recomputed");
    assert.equal(invA!.status, "PARTIAL", "partial status");

    const payA = await db.feePayment.findFirst({ where: { institutionId: instA, studentId: studentA.id } });
    assert.ok(payA, "payment A exists");
    const txnA = payA!.transactionRef;

    // No student accounts auto-created
    assert.equal(await db.student.count(), beforeCount, "no student auto-created");

    // --- Institution B import (same admissionNumber, must not collide) ---
    const existingB = await loadExistingKeyIndex(db, instB);
    const studentsB = await db.student.findMany({ where: { institutionId: instB }, select: { id: true, admissionNumber: true, rollNumber: true, studentUniqueId: true } });
    const { plan: planB } = previewSheet(workbook, config, existingB, studentsB, instB);
    const resB = await runSheet(db, { institutionId: instB, actorUserId: crypto.randomUUID(), config, plan: planB });
    assert.equal(resB.created, 1, "B created one");
    const payB = await db.feePayment.findFirst({ where: { institutionId: instB, studentId: studentB.id } });
    assert.ok(payB, "payment B exists");
    assert.notEqual(payB!.transactionRef, txnA, "transactionRef differs across institutions");

    // Same receiptNumber allowed in both institutions (per-institution uniqueness)
    const recA = await db.feeReceipt.findFirst({ where: { institutionId: instA } });
    const recB = await db.feeReceipt.findFirst({ where: { institutionId: instB } });
    assert.ok(recA && recB, "receipts in both institutions");
    assert.equal(recA!.receiptNumber, recB!.receiptNumber, "same original receipt number across institutions is allowed");

    // --- Audit records correct institution + actor ---
    const audits = await db.auditLog.findMany({ where: { institutionId: instA, action: "FEE_HISTORICAL_IMPORT" } });
    assert.ok(audits.length >= 1, "audit for A");
    assert.equal(audits[0].institutionId, instA, "audit institution correct");
    assert.ok(String(audits[0].newValuesJson || "").includes(actorA), "audit records importing user");

    // --- Historical signature cannot pass gateway verification ---
    const invForVerify = await db.feeInvoice.findFirst({ where: { institutionId: instB, studentId: studentB.id } });
    // make a fresh invoice with outstanding so verification reaches signature check
    const freshInv = await db.feeInvoice.create({
      data: { institutionId: instB, studentId: studentB.id, invoiceNumber: `VERIFY-${crypto.randomUUID()}`, title: "Verify", totalAmount: 500, paidAmount: 0, outstandingAmount: 500, dueDate: new Date(), status: "UNPAID" },
    });
    let threw = false;
    try {
      await verifyAndProcessPayment({
        institutionId: instB,
        studentId: studentB.id,
        invoiceId: freshInv.id,
        amount: 100,
        paymentMethod: "UPI",
        gatewayOrderId: "order-hist",
        gatewayTransactionId: "txn-hist",
        gatewaySignature: "HISTORICAL_IMPORT",
      });
    } catch {
      threw = true;
    }
    assert.equal(threw, true, "HISTORICAL_IMPORT rejected by gateway verification");
    const afterVerify = await db.feePayment.count({ where: { invoiceId: freshInv.id } });
    assert.equal(afterVerify, 0, "no payment created by rejected verification");
    void invForVerify;
  } finally {
    await pgServer.stop();
    await pg.close();
  }
});