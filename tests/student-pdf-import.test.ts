import assert from "node:assert/strict";
import { test } from "node:test";
import PDFDocument from "pdfkit";
import { parseStudentPdf, type PdfStudentRow } from "../lib/student-pdf-import";
import { classifyPdfStudents, getPdfStudentImportSchemaIssue, importPdfStudents } from "../lib/services/student-pdf-import.service";
import { getRootPrismaClient } from "../lib/db";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";

async function fixture(): Promise<Uint8Array> {
  const doc = new PDFDocument({ size: "A4", margin: 0 });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const completed = new Promise<Uint8Array>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const text = (value: string, x: number, y: number) => doc.fontSize(9).text(value, x, y, { lineBreak: false });
  text("Column 1", 80, 60);
  text("Academic Fee", 168, 60);
  text("Fee Paid", 264, 60);
  text("Balance", 340, 60);
  text("Admission / SATS Number", 381, 60);
  text("Example Student", 53, 90);
  text("1000", 232, 90);
  text("500", 285, 90);
  text("500", 361, 90);
  text("ADM-1", 416, 90);
  doc.addPage();
  text("Phone", 75, 60);
  text("Registered Date of Birth", 401, 60);
  text("9876543210", 80, 90);
  text("Father Example", 227, 90);
  text("PCMB", 314, 90);
  text("03/07/2009", 401, 90);
  doc.addPage();
  text("Paid to Principal", 53, 60);
  text("200", 113, 90);
  doc.addPage();
  text("Another Student", 53, 60);
  text("1000", 232, 60);
  text("500", 285, 60);
  text("500", 361, 60);
  text("TBG", 416, 60);
  doc.addPage();
  text("9876543211", 80, 60);
  doc.addPage();
  doc.addPage();
  text("Student Name", 53, 60);
  text("Amount", 340, 60);
  text("Payment Mode", 414, 60);
  text("Payment Only", 53, 90);
  text("1000", 340, 90);
  doc.addPage();
  text("Student Name", 67, 60);
  text("Academic Fee", 168, 60);
  text("Fee Paid", 264, 60);
  text("Balance", 340, 60);
  text("Third Student", 53, 90);
  text("1000", 232, 90);
  text("500", 285, 90);
  text("500", 383, 90);
  doc.addPage();
  text("Admission / SATS Number", 53, 60);
  text("Phone", 224, 60);
  text("ADM-3", 53, 90);
  text("9876543212", 239, 90);
  doc.addPage();
  text("Enrolled Course Code", 53, 60);
  text("Registered Date of Birth", 182, 60);
  text("04/08/2008", 263, 90);
  doc.addPage();
  text("No", 53, 60);
  text("Name", 127, 60);
  text("No", 233, 60);
  text("Name", 315, 60);
  text("1 Example Student", 53, 90);
  text("2 List Only", 235, 90);
  doc.addPage();
  text("Name", 95, 60);
  text("Continuation Student", 53, 90);
  doc.addPage();
  text("Student Name", 67, 60);
  text("Year", 183, 60);
  text("Program", 261, 60);
  text("Amount", 341, 60);
  text("Payment Mode", 414, 60);
  text("Payment Only", 53, 90);
  text("2026", 151, 90);
  text("Tuition", 240, 90);
  text("500", 357, 90);
  text("CASH", 437, 90);
  doc.addPage();
  text("Ref Date", 77, 60);
  text("Receipt No", 160, 60);
  text("Amount In Words", 230, 60);
  text("Refrence No", 447, 60);
  text("23/07/2026", 72, 90);
  text("REC-1", 144, 90);
  text("Five Hundred", 230, 90);
  text("REF-1", 447, 90);
  doc.addPage();
  text("Created By", 296, 60);
  text("Clerk", 288, 90);
  doc.addPage();
  text("SMS Sent", 53, 60);
  doc.addPage();
  text("Column 14", 53, 60);
  text("pay_123", 53, 90);
  doc.addPage();
  text("Payment ID", 53, 60);
  text("Student ID", 128, 60);
  text("Student Name", 204, 60);
  text("Mobile", 280, 60);
  text("Amount", 356, 60);
  text("Status", 431, 60);
  text("ZPAY-1", 53, 90);
  text("Pending Person", 204, 90);
  text("9876543213", 280, 90);
  text("2 PENDING", 410, 90);
  doc.addPage();
  text("Payment Link", 53, 60);
  text("Created Time", 204, 60);
  text("Webhook Status", 431, 60);
  text("WAITING", 431, 90);
  doc.end();
  return completed;
}

test("extracts tiled roster rows across pages without importing payment entries", async () => {
  const document = await parseStudentPdf(await fixture());
  assert.deepEqual(document.students.map(({ page, name, admissionNumber, phone, dateOfBirth, academicFee, feePaid, feeBalance }) =>
    ({ page, name, admissionNumber, phone, dateOfBirth, academicFee, feePaid, feeBalance })), [
    { page: 1, name: "Example Student", admissionNumber: "ADM-1", phone: "9876543210", dateOfBirth: "03/07/2009", academicFee: "1000", feePaid: "500", feeBalance: "500" },
    { page: 4, name: "Another Student", admissionNumber: "", phone: "9876543211", dateOfBirth: "", academicFee: "1000", feePaid: "500", feeBalance: "500" },
    { page: 8, name: "Third Student", admissionNumber: "ADM-3", phone: "9876543212", dateOfBirth: "04/08/2008", academicFee: "1000", feePaid: "500", feeBalance: "500" },
    { page: 11, name: "List Only", admissionNumber: "", phone: "", dateOfBirth: "", academicFee: "", feePaid: "", feeBalance: "" },
    { page: 12, name: "Continuation Student", admissionNumber: "", phone: "", dateOfBirth: "", academicFee: "", feePaid: "", feeBalance: "" },
  ]);
  assert.equal(document.students[0].fatherName, "Father Example");
  assert.equal(document.students[0].course, "PCMB");
  assert.equal(document.students[0].paidToPrincipal, "200");
  assert.equal(document.payments.length, 2);
  assert.equal(document.payments[0].studentName, "Payment Only");
  assert.equal(document.payments[0].receiptNumber, "REC-1");
  assert.equal(document.payments[0].amountInWords, "Five Hundred");
  assert.equal(document.payments[1].status, "PENDING");
  assert.equal(document.payments[1].webhookStatus, "WAITING");
});

test("rejects non-PDF files and unsupported roster layouts", async () => {
  await assert.rejects(parseStudentPdf(new TextEncoder().encode("not a PDF")), /not a PDF/);
  const doc = new PDFDocument();
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const complete = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.text("Student Name     Payment Amount");
  doc.end();
  await assert.rejects(parseStudentPdf(await complete), /No supported student roster/);
});

function row(name: string, rollNumber = "", admissionNumber = ""): PdfStudentRow {
  return {
    page: 1, name, rollNumber, admissionNumber, sourceAdmission: admissionNumber, phone: "",
    dateOfBirth: "", fatherName: "", course: "", academicFee: "", feePaid: "", feeBalance: "",
    paidToPrincipal: "", photoFragment: "",
  };
}

test("blocks imports when demographic constraints would reject or invent data", async () => {
  const db = getRootPrismaClient();
  const descriptor = Object.getOwnPropertyDescriptor(db, "$queryRaw");
  let columns = [
    { column_name: "dateOfBirth", is_nullable: "YES", column_default: null },
    { column_name: "gender", is_nullable: "YES", column_default: null as string | null },
  ];
  let approvalColumns = 5;
  Object.defineProperty(db, "$queryRaw", { configurable: true, value: async (query: TemplateStringsArray) =>
    query.join("").includes("approvalSummaryStatus") ? Array.from({ length: approvalColumns }, () => ({})) : columns });
  try {
    assert.equal(await getPdfStudentImportSchemaIssue(), null);
    columns[0].is_nullable = "NO";
    assert.match((await getPdfStudentImportSchemaIssue()) ?? "", /database requires a birth date/i);
    columns[0].is_nullable = "YES";
    columns[1].column_default = "'MALE'::text";
    assert.match((await getPdfStudentImportSchemaIssue()) ?? "", /default gender/i);
    columns[1].column_default = null;
    approvalColumns = 4;
    assert.match((await getPdfStudentImportSchemaIssue()) ?? "", /approval schema is missing/i);
    columns = [];
    await assert.rejects(getPdfStudentImportSchemaIssue(), /could not be inspected/i);
  } finally {
    if (descriptor) Object.defineProperty(db, "$queryRaw", descriptor);
    else Reflect.deleteProperty(db, "$queryRaw");
  }
});

test("generates stable provisional identifiers and flags ambiguous names, identifiers and dates", () => {
  const results = classifyPdfStudents([
    { ...row("New Student", "", "ADM-2"), dateOfBirth: "03/07/2009", course: "PCMB" },
    row("Repeated Name"), row("repeated name"),
    row("First", "", "102"), row("Second", "", "102"),
    row("Existing", "", "ADM-1"),
    row("Different", "R-1", "ADM-9"),
    { ...row("Unambiguous"), dateOfBirth: "23/07/2009" },
  ], [{ fullName: "Existing", firstName: "Existing", lastName: "", rollNumber: "R-1", admissionNumber: "ADM-1" }],
  [{ id: "course-1", name: "PCMB", code: "PCMB" }]);
  assert.deepEqual(results.map((result) => result.status), ["valid", "failed", "failed", "failed", "failed", "skipped", "failed", "valid"]);
  assert.match(results[0].mapped.rollNumber, /^PDF-TEMP-R-/);
  assert.equal(results[0].mapped.admissionNumber, "ADM-2");
  assert.equal(results[0].mapped.dateOfBirth, null);
  assert.match(results[0].warnings.join(" "), /ambiguous/i);
  assert.equal(results[0].mapped.courseId, "course-1");
  assert.equal(results[7].mapped.dateOfBirth, "2009-07-23");
  assert.equal(results[0].mapped.rollNumber, classifyPdfStudents([row(" NEW   STUDENT ")], [], [])[0].mapped.rollNumber);
  const previous = results[0].mapped;
  assert.equal(classifyPdfStudents([row("New Student", "", "ADM-2")], [{
    fullName: "New Student", firstName: "New", lastName: "Student",
    rollNumber: previous.rollNumber, admissionNumber: previous.admissionNumber,
  }], [])[0].status, "skipped");
});

test("stages only valid tenant-scoped students and skips repeated submissions", async () => {
  const db = getRootPrismaClient();
  const staged: Array<{ institutionId: string; fullName: string; rollNumber: string; admissionNumber: string; dateOfBirth: Date | null; gender: string | null }> = [];
  const jobs: Array<{ institutionId: string; fileType: string; successCount: number }> = [];
  const transactionDescriptor = Object.getOwnPropertyDescriptor(db, "$transaction");
  const tx = {
    $queryRaw: async () => [{ id: "tenant-a" }],
    $executeRaw: async () => 1,
    student: {
      findMany: async (args: { where: { institutionId: string } }) => {
        assert.equal(args.where.institutionId, "tenant-a");
        return [{ fullName: "Existing", firstName: "Existing", lastName: "", rollNumber: "existing", admissionNumber: "old" }];
      },
    },
    course: { findMany: async () => [] },
    studentImportRecord: {
      findMany: async (args: { where: { institutionId: string } }) => staged.filter((item) => item.institutionId === args.where.institutionId),
      createMany: async (args: { data: typeof staged }) => { staged.push(...args.data); return { count: args.data.length }; },
    },
    studentImportJob: {
      create: async (args: { data: typeof jobs[number] }) => { jobs.push(args.data); return { id: "job-1" }; },
    },
  };
  Object.defineProperty(db, "$transaction", {
    configurable: true,
    value: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  });
  try {
    const result = await importPdfStudents("tenant-a", [
      row("Existing", "existing", "different"),
      { ...row("New Student", "", "new-admission"), dateOfBirth: "03/07/2009" },
      row(""),
    ], "actor-a");
    assert.deepEqual({ submitted: result.submitted, skipped: result.skipped, failed: result.failed },
      { submitted: 1, skipped: 1, failed: 1 });
    assert.equal(staged.length, 1);
    assert.equal(staged[0].institutionId, "tenant-a");
    assert.match(staged[0].rollNumber, /^PDF-TEMP-R-/);
    assert.equal(staged[0].dateOfBirth, null);
    assert.equal(staged[0].gender, null);
    assert.equal(jobs[0].fileType, "PDF");
    const retry = await importPdfStudents("tenant-a", [row("New Student", "", "new-admission")], "actor-a");
    assert.equal(retry.skipped, 1);
    assert.equal(retry.submitted, 0);
    assert.equal(jobs.length, 1);
  } finally {
    if (transactionDescriptor) Object.defineProperty(db, "$transaction", transactionDescriptor);
    else Reflect.deleteProperty(db, "$transaction");
  }
});
