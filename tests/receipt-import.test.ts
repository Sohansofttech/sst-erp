import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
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

async function buildReceiptWorkbookBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("1st PUC receipts");

  // Exact 14-column structure from 05_1st_PUC_receipts.xlsx
  ws.addRow([
    "Student Name",
    "Year",
    "Program",
    "Amount",
    "Payment Mode",
    "Ref Date",
    "Receipt No",
    "Amount In Words",
    "Refrence No",
    "Column 1",
    "Created By",
    "SMS Sent",
    "Column 13",
    "Column 14",
  ]);

  // 1) [VOID] row + "Test" student
  ws.addRow([
    "Test",
    "1st PUC (2026-27)",
    "SCIENCE",
    1,
    "CASH",
    "4/29/2026",
    "CSA26-27/000002 [VOID]",
    "One Rupees Only",
    "-",
    "-",
    "Mahendra H C",
    "VOIDED",
    "",
    "",
  ]);
  // 2) Second voided / "Test" student row
  ws.addRow([
    "Test",
    "1st PUC (2026-27)",
    "Admission Fees",
    100,
    "CASH",
    "4/29/2026",
    "CSA26-27/000003",
    "One Hundred Rupees Only",
    "-",
    "-",
    "Kavya Shree",
    "https://drive.google.com/file/d/void/view",
    "",
    "",
  ]);
  // 3) Combined fee head ("Admission Fees, Tuition Fees")
  ws.addRow([
    "Druthi A",
    "1st PUC (2026-27)",
    "Admission Fees, Tuition Fees",
    5000,
    "CASH",
    "5/5/2026 05:30",
    "CSA26-27/000014",
    "Five Thousand Rupees Only",
    "-",
    "-",
    "Sriram Kumar",
    "https://drive.google.com/file/d/druthi/view",
    "",
    "",
  ]);
  // 4) "1st PUC" without year + "Tution Fees" typo + Razorpay UPI
  ws.addRow([
    "Sriram Kumar",
    "1st PUC",
    "Tution Fees",
    2,
    "UPI",
    "5/9/2026 05:30",
    "CSA26-27/000017",
    "Two Rupees Only",
    "928104254713",
    "Razorpay",
    "Self (Parent Portal)",
    "https://drive.google.com/file/d/sriram1/view",
    "https://drive.google.com/file/d/sriram2/view",
    "pay_SnAwAglaSqSySD",
  ]);
  // 5..9) Student with 5+ installments (Darshan Tejomaya M)
  ws.addRow([
    "Darshan Tejomaya M",
    "1st PUC",
    "Tuition Fees",
    2,
    "UPI",
    new Date(Date.UTC(2026, 8, 13, 5, 30, 0)),
    "CSA26-27/000056",
    "Two Rupees Only",
    "215616899193",
    "Razorpay",
    "Self (Parent Portal)",
    "https://drive.google.com/file/d/darshan1/view",
    "https://ik.imagekit.io/chaitanyashree/receipts/darshan1.pdf",
    "pay_Tba4nycsBAvQBa",
  ]);
  ws.addRow([
    "Darshan Tejomaya M",
    "1st PUC",
    "Tuition Fees",
    5,
    "UPI",
    "9/25/2026",
    "CSA26-27/000057",
    "Five Rupees Only",
    "216503785609",
    "Razorpay",
    "Self (Parent Portal)",
    "https://drive.google.com/file/d/darshan2/view",
    "https://ik.imagekit.io/chaitanyashree/receipts/darshan2.pdf",
    "pay_TgAgCc5XJqX1dN",
  ]);
  ws.addRow([
    "Darshan Tejomaya M",
    "1st PUC",
    "Tuition Fees",
    10,
    "CARD",
    "9/25/2026",
    "CSA26/000001",
    "Ten Rupees Only",
    "626808669144",
    "Razorpay",
    "Self (Parent Portal)",
    "https://drive.google.com/file/d/darshan3/view",
    "https://ik.imagekit.io/chaitanyashree/receipts/darshan3.pdf",
    "pay_TgCoR2ybB018nJ",
  ]);
  ws.addRow([
    "Darshan Tejomaya M",
    "1st PUC",
    "Tuition Fees",
    1,
    "UPI",
    "10/8/2026",
    "CSA26/000027",
    "One Rupees Only",
    "217570500510",
    "Razorpay",
    "Self (Parent Portal)",
    "https://drive.google.com/file/d/darshan4/view",
    "https://ik.imagekit.io/chaitanyashree/receipts/darshan4.pdf",
    "pay_TlPtPOGppwyBHu",
  ]);
  ws.addRow([
    "Darshan Tejomaya M",
    "1st PUC",
    "Tuition Fees",
    1,
    "CARD",
    "10/11/2026",
    "CSA26/000028",
    "One Rupees Only",
    "628408591212",
    "Razorpay",
    "Self (Parent Portal)",
    "https://drive.google.com/file/d/darshan5/view",
    "https://ik.imagekit.io/chaitanyashree/receipts/darshan5.pdf",
    "pay_TmXhSumLEF6AHa",
  ]);
  // 10) Blank Student Name row (only Column 13 URL)
  ws.addRow([
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "https://ik.imagekit.io/chaitanyashree/receipts/Unknown_Student.pdf",
    "",
  ]);
  // 11) Tie-breaker match by Year/Class ("Anvitha" exists in both 1st PUC and 2nd PUC)
  ws.addRow([
    "  anvitha  ",
    "1st PUC (2026-27)",
    "Tuition Fees",
    10000,
    "CASH",
    "6/24/2026",
    "CSA26-27/000039",
    "Ten Thousand Rupees Only",
    "-",
    "-",
    "Darshan",
    "https://drive.google.com/file/d/anvitha/view",
    "",
    "",
  ]);
  // 12) Unmatched student
  ws.addRow([
    "Unmatched Student Ghost",
    "1st PUC (2026-27)",
    "Admission Fees",
    3000,
    "CASH",
    "10/12/2026",
    "CSA26/000099",
    "Three Thousand Rupees Only",
    "-",
    "-",
    "Principal",
    "https://drive.google.com/file/d/ghost/view",
    "",
    "",
  ]);
  // 13) Ambiguous duplicate-name student in same class & year -> must go to Unmatched / Needs review
  ws.addRow([
    "Same Name Student",
    "1st PUC (2026-27)",
    "Tuition Fees",
    2500,
    "CASH",
    "10/14/2026",
    "CSA26/000100",
    "Two Thousand Five Hundred Rupees Only",
    "-",
    "-",
    "Mahendra H C",
    "https://drive.google.com/file/d/dup/view",
    "",
    "",
  ]);
  ws.addRow([
    "Fee History Duplicate",
    "1st PUC (2026-27)",
    "Tuition Fees",
    700,
    "CASH",
    "10/15/2026",
    "CSA26/000101",
    "Seven Hundred Rupees Only",
    "-",
    "-",
    "Mahendra H C",
    "https://drive.google.com/file/d/fee-dup-1/view",
    "",
    "",
  ]);
  ws.addRow([
    "Fee History Duplicate",
    "2nd PUC (2026-27)",
    "Tuition Fees",
    800,
    "CASH",
    "10/16/2026",
    "CSA26/000102",
    "Eight Hundred Rupees Only",
    "-",
    "-",
    "Mahendra H C",
    "https://drive.google.com/file/d/fee-dup-2/view",
    "",
    "",
  ]);

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

test("Receipt workbook import: skips voided/blank, normalizes heads/year/date, handles 5+ installments, tie-breaks by class, never creates students, and is idempotent", async () => {
  const pg = new PGlite();
  for (const stmt of extractSqlStatements()) {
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
  const { resetFeeSchemaCapabilitiesForTests } = await import("../lib/fees/schema-capabilities");
  resetFeeSchemaCapabilitiesForTests();

  const { parseImportFileBuffer } = await import("../lib/services/student-import.service");
  const {
    generateFeeImportPreview,
    loadWorkbook,
    planReceiptWorkbook,
    executeReceiptImport,
  } = await import("../lib/services/fee-import");

  const instId = crypto.randomUUID();
  const ayId = crypto.randomUUID();
  const divId = crypto.randomUUID();
  const courseId = crypto.randomUUID();
  const class1Id = crypto.randomUUID();
  const class2Id = crypto.randomUUID();
  const actorUserId = crypto.randomUUID();

  try {
    await db.institution.create({
      data: { id: instId, name: "Chaitanya Academy", slug: "chaitanya", code: "CSA", type: "COLLEGE", status: "ACTIVE" },
    });
    await db.user.create({
      data: {
        id: actorUserId,
        institutionId: instId,
        email: "admin@chaitanya.edu",
        fullName: "Admin User",
        name: "Admin User",
        role: "INSTITUTION_ADMIN",
        status: "ACTIVE",
        isActive: true,
      },
    });
    await db.institutionDivision.create({
      data: { id: divId, institutionId: instId, name: "PU", code: "PU", slug: "pu", type: "HIGHER_SECONDARY" },
    });
    await db.academicYear.create({
      data: { id: ayId, institutionId: instId, name: "2026-27", startDate: new Date("2026-04-01"), endDate: new Date("2027-03-31"), isCurrent: true },
    });
    await db.course.create({
      data: { id: courseId, institutionId: instId, divisionId: divId, name: "PCMB", code: "PCMB", durationYears: 2, totalSemesters: 4 },
    });
    await db.class.createMany({
      data: [
        { id: class1Id, institutionId: instId, divisionId: divId, courseId, academicYearId: ayId, name: "1st PUC", code: "1PUC" },
        { id: class2Id, institutionId: instId, divisionId: divId, courseId, academicYearId: ayId, name: "2nd PUC", code: "2PUC" },
      ],
    });

    const darshan = await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-DARSHAN",
        admissionNumber: "ADM-DARSHAN",
        firstName: "Darshan",
        lastName: "Tejomaya M",
        fullName: "Darshan Tejomaya M",
        currentClassId: class1Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });
    const druthi = await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-DRUTHI",
        admissionNumber: "ADM-DRUTHI",
        firstName: "Druthi",
        lastName: "A",
        fullName: "DRUTHI A",
        currentClassId: class1Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });
    const sriram = await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-SRIRAM",
        admissionNumber: "ADM-SRIRAM",
        firstName: "Sriram",
        lastName: "Kumar",
        fullName: "Sriram Kumar",
        currentClassId: class1Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });
    const anvitha1st = await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-ANV1",
        admissionNumber: "ADM-ANV1",
        firstName: "Anvitha",
        lastName: "",
        fullName: "Anvitha",
        currentClassId: class1Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });
    await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-ANV2",
        admissionNumber: "ADM-ANV2",
        firstName: "Anvitha",
        lastName: "",
        fullName: "Anvitha",
        currentClassId: class2Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });
    await db.student.createMany({
      data: [
        {
          institutionId: instId,
          rollNumber: "R-SAME1",
          admissionNumber: "ADM-SAME1",
          firstName: "Same Name",
          lastName: "Student",
          fullName: "Same Name Student",
          currentClassId: class1Id,
          currentAcademicYearId: ayId,
          currentDivisionId: divId,
        },
        {
          institutionId: instId,
          rollNumber: "R-SAME2",
          admissionNumber: "ADM-SAME2",
          firstName: "Same Name",
          lastName: "Student",
          fullName: "Same Name Student",
          currentClassId: class1Id,
          currentAcademicYearId: ayId,
          currentDivisionId: divId,
        },
      ],
    });
    const feeHistoryCandidate = await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-FEE-DUP-1",
        admissionNumber: "ADM-FEE-DUP-1",
        firstName: "Fee History",
        lastName: "Duplicate",
        fullName: "Fee History Duplicate",
        currentClassId: class2Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });
    await db.student.create({
      data: {
        institutionId: instId,
        rollNumber: "R-FEE-DUP-2",
        admissionNumber: "ADM-FEE-DUP-2",
        firstName: "Fee History",
        lastName: "Duplicate",
        fullName: "Fee History Duplicate",
        currentClassId: class1Id,
        currentAcademicYearId: ayId,
        currentDivisionId: divId,
      },
    });

    // Give Druthi A an open invoice to verify existing invoice balance updates
    const druthiInvoice = await db.feeInvoice.create({
      data: {
        institutionId: instId,
        studentId: druthi.id,
        divisionId: divId,
        academicYearId: ayId,
        invoiceNumber: "INV-2026-0001",
        title: "1st PUC Annual Fee",
        totalAmount: 25000,
        paidAmount: 0,
        outstandingAmount: 25000,
        dueDate: new Date("2026-06-01"),
        status: "UNPAID",
      },
    });
    await db.feeInvoice.create({
      data: {
        institutionId: instId,
        studentId: feeHistoryCandidate.id,
        divisionId: divId,
        academicYearId: ayId,
        invoiceNumber: "INV-2026-FEE-DUP",
        title: "2nd PUC Annual Fee",
        totalAmount: 25000,
        paidAmount: 0,
        outstandingAmount: 25000,
        dueDate: new Date("2026-06-01"),
        status: "UNPAID",
      },
    });

    const buffer = await buildReceiptWorkbookBuffer();

    // 1. Student import inspection excludes header row (15 data rows, 0 student rows)
    const studentInspect = await parseImportFileBuffer("05_1st_PUC_receipts.xlsx", "", buffer);
    assert.equal(studentInspect.rows.length, 0);
    assert.equal(studentInspect.worksheetSummaries[0].purpose, "RECEIPTS");
    assert.equal(studentInspect.worksheetSummaries[0].totalRows, 15, "header row excluded from Total inspected");

    const existingStudents = await db.student.findMany({
      where: { institutionId: instId },
      select: {
        id: true,
        fullName: true,
        firstName: true,
        lastName: true,
        rollNumber: true,
        admissionNumber: true,
        studentUniqueId: true,
        phone: true,
        status: true,
        createdAt: true,
        currentDivisionId: true,
        currentDivision: { select: { name: true } },
        currentClass: { select: { name: true, code: true } },
        currentSectionRel: { select: { name: true } },
        currentCourse: { select: { name: true, code: true } },
        currentAcademicYear: { select: { name: true } },
      },
    });
    const feeStats = await (await import("../lib/services/fee-import/receipt-import")).loadReceiptCandidateFeeStats(db, instId);
    const receiptStudents = existingStudents.map((student) => ({
      ...student,
      feeInvoiceCount: feeStats.get(student.id)?.invoiceCount ?? 0,
      feePaymentCount: feeStats.get(student.id)?.paymentCount ?? 0,
      totalPaid: feeStats.get(student.id)?.totalPaid ?? 0,
    }));

    // 2. Fee-import preview checks counts, totals, voided/blank skipping, and unmatched list
    const preview = await generateFeeImportPreview(
      instId,
      buffer,
      "05_1st_PUC_receipts.xlsx",
      receiptStudents,
      undefined,
      { existingReceiptNumbers: new Set(), currentAcademicYearName: "2026-27" }
    );
    assert.ok(preview.receiptImport);
    assert.equal(preview.receiptImport.totalRows, 15);
    assert.equal(preview.receiptImport.voidedSkipped, 2, "2 voided/Test rows skipped");
    assert.equal(preview.receiptImport.blankSkipped, 1, "1 blank Student Name row skipped");
    assert.equal(preview.receiptImport.validPayments, 12, "12 valid payment rows");
    assert.equal(preview.receiptImport.matchedStudents, 10, "10 matched payment rows");
    assert.equal(preview.receiptImport.resolvedByDuplicateRuleCount, 3, "two fee-history rows and one class/year match resolve duplicate names");
    assert.equal(preview.receiptImport.unmatchedCount, 2, "2 unmatched/ambiguous student rows");
    assert.equal(preview.receiptImport.alreadyImportedCount, 0);
    assert.equal(preview.receiptImport.totalAmount, 22021, "original receipts plus 700 + 800 for the fee-history duplicate");
    assert.equal(preview.receiptImport.unmatchedRows[0].studentName, "Unmatched Student Ghost");
    assert.equal(preview.receiptImport.unmatchedRows[1].studentName, "Same Name Student");
    assert.match(preview.receiptImport.unmatchedRows[1].reason, /Multiple existing students/i);
    assert.equal(preview.receiptImport.unmatchedRows[1].candidates?.length, 2, "ambiguous candidates are available for preview and CSV");

    // 3. Execute receipt import
    const studentCountBefore = await db.student.count({ where: { institutionId: instId } });
    const workbook = await loadWorkbook(buffer);
    const plans = planReceiptWorkbook(workbook, receiptStudents, new Set(), "2026-27");
    const academicYears = await db.academicYear.findMany({
      where: { institutionId: instId },
      select: { id: true, name: true, isCurrent: true },
    });

    const execResult = await executeReceiptImport(db, {
      institutionId: instId,
      actorUserId,
      actorDisplayName: "Admin User",
      plans,
      academicYears,
      students: receiptStudents,
    });

    assert.equal(execResult.importedCount, 10);
    assert.equal(execResult.totalImportedAmount, 16521);
    assert.equal(execResult.voidedSkipped, 2);
    assert.equal(execResult.blankSkipped, 1);
    assert.equal(execResult.unmatchedCount, 2);
    const feeHistoryPayments = await db.feePayment.findMany({
      where: { institutionId: instId, studentId: feeHistoryCandidate.id },
    });
    assert.equal(feeHistoryPayments.length, 2, "both name rows route to the candidate with the invoice");
    assert.deepEqual(feeHistoryPayments.map((payment) => payment.amount).sort((a, b) => a - b), [700, 800]);

    // Must never auto-create students
    assert.equal(await db.student.count({ where: { institutionId: instId } }), studentCountBefore);

    // Darshan Tejomaya M has 5 distinct installment payments (never deduped)
    const darshanPayments = await db.feePayment.findMany({
      where: { institutionId: instId, studentId: darshan.id },
      include: { receipt: true },
      orderBy: { amount: "asc" },
    });
    assert.equal(darshanPayments.length, 5, "all 5 Darshan installments created");
    assert.equal(
      darshanPayments.reduce((s, p) => s + p.amount, 0),
      19
    );
    const darshanFirst = darshanPayments.find((p) => p.receipt?.receiptNumber === "CSA26-27/000056")!;
    assert.ok(darshanFirst);
    assert.equal(darshanFirst.paymentSource, "IMPORT");
    assert.equal(darshanFirst.status, "SUCCESS");
    assert.equal(darshanFirst.backendVerified, true);
    assert.equal(darshanFirst.gatewayOrderId, "pay_Tba4nycsBAvQBa");
    assert.equal(darshanFirst.referenceBank, "Razorpay");
    assert.equal(darshanFirst.collectedByName, "Self (Parent Portal)");
    assert.equal(darshanFirst.paymentDate?.toISOString().slice(0, 10), "2026-09-13");
    assert.equal(darshanFirst.receipt?.pdfUrl, "https://drive.google.com/file/d/darshan1/view");
    assert.deepEqual((darshanFirst.particularsJson as any)?.feeHeads, ["Tuition Fees"]);
    assert.equal((darshanFirst.particularsJson as any)?.academicYear, "2026-27");
    assert.equal((darshanFirst.particularsJson as any)?.receiptLinks?.length, 2);

    // Combined fee head for Druthi A is stored as ONE payment with two fee heads and updates open invoice
    const druthiPayments = await db.feePayment.findMany({
      where: { institutionId: instId, studentId: druthi.id },
      include: { receipt: true },
    });
    assert.equal(druthiPayments.length, 1);
    assert.deepEqual((druthiPayments[0].particularsJson as any)?.feeHeads, [
      "Admission Fees",
      "Tuition Fees",
    ]);
    assert.equal(druthiPayments[0].paymentDate?.toISOString().slice(0, 10), "2026-05-05");
    const updatedDruthiInv = await db.feeInvoice.findUnique({ where: { id: druthiInvoice.id } });
    assert.equal(updatedDruthiInv?.paidAmount, 5000);
    assert.equal(updatedDruthiInv?.outstandingAmount, 20000);
    assert.equal(updatedDruthiInv?.status, "PARTIAL");

    // "Tution Fees" typo normalized to "Tuition Fees" and "1st PUC" resolved year from Receipt No series
    const sriramPayment = await db.feePayment.findFirst({
      where: { institutionId: instId, studentId: sriram.id },
      include: { receipt: true },
    });
    assert.ok(sriramPayment);
    assert.deepEqual((sriramPayment.particularsJson as any)?.feeHeads, ["Tuition Fees"]);
    assert.equal((sriramPayment.particularsJson as any)?.academicYear, "2026-27");
    assert.equal((sriramPayment.particularsJson as any)?.className, "1st PUC");

    // Anvitha matched to 1st PUC student via class/year tie-breaker
    const anvitha1Payments = await db.feePayment.findMany({
      where: { institutionId: instId, studentId: anvitha1st.id },
    });
    assert.equal(anvitha1Payments.length, 1);
    assert.equal(anvitha1Payments[0].amount, 10000);

    // 4. Repeated import is completely idempotent
    const existingReceiptRows = await db.feeReceipt.findMany({
      where: { institutionId: instId },
      select: { receiptNumber: true },
    });
    const existingReceiptSet = new Set(existingReceiptRows.map((r) => r.receiptNumber.toLowerCase()));

    const preview2 = await generateFeeImportPreview(
      instId,
      buffer,
      "05_1st_PUC_receipts.xlsx",
      existingStudents,
      undefined,
      { existingReceiptNumbers: existingReceiptSet, currentAcademicYearName: "2026-27" }
    );
    assert.equal(preview2.receiptImport?.alreadyImportedCount, 10);
    assert.equal(preview2.receiptImport?.readyToImportCount, 0);

    const plans2 = planReceiptWorkbook(workbook, receiptStudents, existingReceiptSet, "2026-27");
    const execResult2 = await executeReceiptImport(db, {
      institutionId: instId,
      actorUserId,
      plans: plans2,
      academicYears,
      students: receiptStudents,
    });
    assert.equal(execResult2.importedCount, 0);
    assert.equal(execResult2.skippedAlreadyImported, 10);
    assert.equal(await db.feePayment.count({ where: { institutionId: instId } }), 10);
    assert.equal(await db.feeReceipt.count({ where: { institutionId: instId } }), 10);
  } finally {
    await pgServer.stop();
    await pg.close();
  }
});
