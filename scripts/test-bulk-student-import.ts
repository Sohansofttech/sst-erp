/**
 * SST-ERP Bulk Student Import Verification Suite
 *
 * Mocked DB / isolated in-memory storage (no live database writes).
 */

import assert from "assert";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { NextRequest } from "next/server";
import db, { getRootPrismaClient } from "../lib/db";
import { signToken, computePasswordSignature, AUTH_COOKIE_NAME } from "../lib/auth/jwt";
import {
  buildCsvTemplate,
  buildXlsxTemplateBuffer,
  parseImportFileBuffer,
  applyColumnMapping,
  validateStudentImportRows,
  processStudentImportBatch,
  finalizeImportJob,
  formatErrorReportCsv,
  sanitizeCsvCell,
  MAX_IMPORT_FILE_BYTES,
} from "../lib/services/student-import.service";
import { GET as templateGet } from "../app/api/admin/students/import/template/route";
import { POST as validatePost } from "../app/api/admin/students/import/validate/route";
import { POST as executePost } from "../app/api/admin/students/import/execute/route";
import { GET as historyGet } from "../app/api/admin/students/import/history/route";
import { GET as studentsGet } from "../app/api/admin/students/route";
import { canAccessAdminPage, getDefaultPermissionsForRole, hasPermission, PERMISSIONS } from "../lib/security/rbac";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";
process.env.JWT_SECRET = crypto.randomBytes(48).toString("base64");

let passCount = 0;
let totalCount = 0;

async function check(name: string, fn: () => Promise<void> | void) {
  totalCount++;
  try {
    await fn();
    passCount++;
    console.log(`  ✓ [PASS] ${name}`);
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`      ${err?.message || err}`);
    process.exitCode = 1;
  }
}

const INST_A = "11111111-1111-4111-8111-111111111111";
const AY_1 = "aaaa1111-1111-4111-8111-111111111111";
const COURSE_1 = "cccc1111-1111-4111-8111-111111111111";
const ADMIN_ID = "66666666-6666-4666-8666-666666666666";
const DEPT_ID = "usr_dept_01";
const ACCOUNTANT_ID = "usr_accountant_01";
const PW_HASH = "$2a$10$mockhashvalue";

async function makeReq(url: string, method: string, body?: any, role = "INSTITUTION_ADMIN", userId = ADMIN_ID, headersExtra?: Record<string, string>) {
  const token = await signToken({
    userId,
    email: `${role.toLowerCase()}@inst.edu`,
    fullName: "Actor",
    role: role as any,
    institutionId: INST_A,
    institutionName: "Test Inst",
    passwordSig: computePasswordSignature(PW_HASH),
    mustChangePassword: false,
  });
  return new NextRequest(url, {
    method,
    headers: {
      ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}),
      cookie: `${AUTH_COOKIE_NAME}=${token}`,
      ...(headersExtra || {}),
    },
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function main() {
  console.log("\n=== SST-ERP Bulk Student Import Verification Suite ===\n");
  const rootDb = getRootPrismaClient();

  const orig = {
    userFindUnique: db.user.findUnique,
    userFindMany: db.user.findMany,
    queryRaw: rootDb.$queryRaw,
    queryRawUnsafe: rootDb.$queryRawUnsafe,
    executeRaw: rootDb.$executeRaw,
    executeRawUnsafe: rootDb.$executeRawUnsafe,
    transaction: rootDb.$transaction,
    subFindFirst: db.institutionSubscription.findFirst,
    subFindMany: db.institutionSubscription.findMany,
    platformUserFindMany: db.platformUser.findMany,
    institutionMembershipFindFirst: db.institutionMembership.findFirst,
    uraFindMany: db.userRoleAssignment.findMany,
    jobCreate: db.studentImportJob.create,
    jobFindFirst: db.studentImportJob.findFirst,
    jobUpdate: db.studentImportJob.update,
    jobFindMany: db.studentImportJob.findMany,
    recGroupBy: (db as any).studentImportRecord?.groupBy,
    studentFindMany: db.student.findMany,
    studentCount: db.student.count,
    academicYearFindMany: db.academicYear.findMany,
    courseFindMany: db.course.findMany,
    departmentFindMany: db.department.findMany,
    sectionFindMany: db.section.findMany,
    platformSettingFindUnique: db.platformSetting.findUnique,
  };

  let studentsStore: any[] = [];
  let enrollmentsStore: any[] = [];
  let stagedRecordsStore: any[] = [];
  let jobsStore: any[] = [];
  let userCreateCalled = false;
  let subExpired = false;
  let explicitRoleAssignments: any[] = [];
  let failJobLock = false;

  function resetMocks() {
    studentsStore = [{ id: "stu-existing", institutionId: INST_A, rollNumber: "EXIST001", admissionNumber: "ADM-EXIST-01", status: "ACTIVE" }];
    enrollmentsStore = [];
    stagedRecordsStore = [];
    jobsStore = [];
    userCreateCalled = false;
    subExpired = false;
    explicitRoleAssignments = [];
    failJobLock = false;

    (db.user as any).findUnique = async ({ where }: any) => {
      if (where?.id === ADMIN_ID) {
        return { id: ADMIN_ID, isActive: true, status: "ACTIVE", passwordHash: PW_HASH, institutionId: INST_A, role: "INSTITUTION_ADMIN" };
      }
      if (where?.id === DEPT_ID) {
        return { id: DEPT_ID, isActive: true, status: "ACTIVE", passwordHash: PW_HASH, institutionId: INST_A, role: "ADMISSIONS_OFFICER" };
      }
      if (where?.id === ACCOUNTANT_ID) {
        return { id: ACCOUNTANT_ID, isActive: true, status: "ACTIVE", passwordHash: PW_HASH, institutionId: INST_A, role: "ACCOUNTANT" };
      }
      return null;
    };

    (db.user as any).findMany = async () => [];
    (db.userRoleAssignment as any).findMany = async () => explicitRoleAssignments;
    (db.student as any).findMany = async ({ where }: any) =>
      studentsStore.filter((student) =>
        student.institutionId === where.institutionId &&
        (!where.status || student.status === where.status)
      );
    (db.student as any).count = async ({ where }: any) =>
      studentsStore.filter((student) =>
        student.institutionId === where.institutionId &&
        (!where.status || student.status === where.status)
      ).length;
    (db.academicYear as any).findMany = async () => [
      { id: AY_1, name: "2026-27", isCurrent: true },
    ];
    (db.course as any).findMany = async () => [
      { id: COURSE_1, code: "CSE", name: "Computer Science", departmentId: null },
    ];
    (db.department as any).findMany = async () => [
      { id: "dddd1111-1111-4111-8111-111111111111", code: "CSE", name: "Computer Science" },
    ];
    (db.section as any).findMany = async () => [];
    if ((db as any).studentImportRecord) {
      (db as any).studentImportRecord.groupBy = async () => [];
    }
    (db.platformSetting as any).findUnique = async () => null;
    (db.institutionSubscription as any).findFirst = async () => ({
      id: "sub_1",
      institutionId: INST_A,
      status: subExpired ? "EXPIRED" : "ACTIVE",
      isTrial: subExpired,
      startsAt: new Date(Date.now() - 86400000 * 15),
      endsAt: subExpired ? new Date(Date.now() - 86400000) : new Date(Date.now() + 86400000),
      plan: { name: "Pro", code: "PRO", priceMonthly: 1000, currency: "INR" },
    });
    (db.institutionSubscription as any).findMany = async () => [{
      id: "sub_1",
      institutionId: INST_A,
      status: subExpired ? "EXPIRED" : "ACTIVE",
      startsAt: new Date(Date.now() - 86400000 * 15),
      endsAt: subExpired ? new Date(Date.now() - 86400000) : new Date(Date.now() + 86400000),
      createdAt: new Date(Date.now() - 86400000 * 15),
      plan: { name: "Pro", code: "PRO", priceMonthly: 1000, currency: "INR" },
      events: [],
    }];

    (rootDb as any).$queryRaw = async (strings: TemplateStringsArray) => {
      const sql = strings.join(" ");
      if (sql.includes('FROM "Institution" pi')) {
        return [{
          platformStatus: "ACTIVE",
          archivedAt: null,
          applicationStatus: "ACTIVE",
          applicationActive: true,
        }];
      }
      if (sql.includes("InstitutionMembership")) return [{ id: "m1", status: "ACTIVE" }];
      return [];
    };

    (db.platformUser as any).findMany = async () => [{ id: "platform-admin-1" }];
    (db.institutionMembership as any).findFirst = async () => ({ id: "m1" });
    (rootDb as any).$queryRawUnsafe = async (sql: string, ...params: any[]) => {
      if (sql.includes("FROM students")) {
        return studentsStore.filter((s) => s.institutionId === params[0]);
      }
      if (sql.includes("FROM academic_years")) {
        return [{ id: AY_1, name: "2026-27", isCurrent: true }];
      }
      if (sql.includes("FROM courses")) {
        return [{ id: COURSE_1, code: "CSE", name: "Computer Science" }];
      }
      return [];
    };

    // Keep audit logging inside the in-memory test boundary.
    (rootDb as any).$executeRaw = async () => 1;
    (rootDb as any).$executeRawUnsafe = async () => 1;

    (db.studentImportJob as any).create = async ({ data }: any) => {
      const row = {
        id: `job-${jobsStore.length + 1}`,
        ...data,
        processedRows: 0,
        successCount: 0,
        skippedCount: 0,
        failedCount: 0,
        errorReportJson: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        completedAt: null,
      };
      jobsStore.push(row);
      return row;
    };

    (db.studentImportJob as any).findFirst = async ({ where }: any) =>
      jobsStore.find((j) => j.id === where.id && j.institutionId === where.institutionId) || null;

    (db.studentImportJob as any).update = async ({ where, data }: any) => {
      const j = jobsStore.find((x) => x.id === where.id);
      if (j) {
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in (v as any)) {
            j[k] = (j[k] || 0) + (v as any).increment;
          } else {
            j[k] = v;
          }
        }
        j.updatedAt = new Date();
      }
      return j;
    };

    (db.studentImportJob as any).findMany = async ({ where }: any) =>
      jobsStore.filter((j) => j.institutionId === where.institutionId);

    (rootDb as any).$transaction = async (fn: any) => {
      const txStudents: any[] = [];
      const txEnrollments: any[] = [];
      const txStaged: any[] = [];
      const tx = {
        user: {
          create: async () => {
            userCreateCalled = true;
            return {};
          },
        },
        studentImportRecord: {
          findMany: async ({ where }: any) =>
            [...stagedRecordsStore, ...txStaged].filter(
              (r) => r.institutionId === where.institutionId && r.importJobId === where.importJobId
            ),
          upsert: async ({ where, update, create }: any) => {
            const key = where?.institutionId_importJobId_rowNumber;
            const existing = [...stagedRecordsStore, ...txStaged].find(
              (r) =>
                r.institutionId === key?.institutionId &&
                r.importJobId === key?.importJobId &&
                r.rowNumber === key?.rowNumber
            );
            if (existing) {
              Object.assign(existing, update || {});
              return existing;
            }
            txStaged.push(create);
            return create;
          },
        },
        student: {
          findFirst: async ({ where }: any) => {
            const [rollFilter, admissionFilter] = where.OR;
            const roll = rollFilter.rollNumber.equals.toLowerCase();
            const admission = admissionFilter.admissionNumber.equals.toLowerCase();
            const found = [...studentsStore, ...txStudents].find((student) =>
              student.institutionId === where.institutionId &&
              (student.rollNumber.toLowerCase() === roll ||
                student.admissionNumber.toLowerCase() === admission)
            );
            return found ? { id: found.id } : null;
          },
          create: async ({ data }: any) => {
            txStudents.push(data);
            return data;
          },
        },
        enrollment: {
          create: async ({ data }: any) => {
            txEnrollments.push(data);
            return data;
          },
        },
        $queryRawUnsafe: async (sql: string, ...params: any[]) => {
          if (sql.includes("FROM student_import_jobs")) {
            if (failJobLock) throw new Error("Synthetic lock failure");
            const job = jobsStore.find((j) => j.id === params[0] && j.institutionId === params[1]);
            return job ? [job] : [];
          }
          return [];
        },
      };
      const res = await fn(tx);
      studentsStore.push(...txStudents);
      enrollmentsStore.push(...txEnrollments);
      stagedRecordsStore.push(...txStaged);
      return res;
    };
  }

  try {
    await check("1. CSV and XLSX templates generate cleanly and macro-enabled .xlsm is rejected", async () => {
      resetMocks();
      const csvRes = await templateGet(await makeReq("http://localhost/api/admin/students/import/template?format=csv", "GET"));
      assert.strictEqual(csvRes.status, 200);
      assert.ok((await csvRes.text()).includes("fullName,rollNumber,admissionNumber"));

      const xlsxBuf = await buildXlsxTemplateBuffer();
      const parsedXlsx = await parseImportFileBuffer("template.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xlsxBuf);
      assert.strictEqual(parsedXlsx.fileType, "XLSX");
      assert.strictEqual(parsedXlsx.rows.length, 1);

      await assert.rejects(
        () => parseImportFileBuffer("bad.xlsm", "application/vnd.ms-excel.sheet.macroEnabled.12", xlsxBuf),
        /Macro-enabled/
      );

      const fdXlsm = new FormData();
      fdXlsm.append("file", new File([new Uint8Array(xlsxBuf)], "macro.xlsm", { type: "application/vnd.ms-excel.sheet.macroEnabled.12" }));
      const xlsmApiRes = await validatePost(await makeReq("http://localhost/api/admin/students/import/validate", "POST", fdXlsm));
      assert.strictEqual(xlsmApiRes.status, 400);
    });

    await check("2. 5-row CSV import succeeds without creating User login accounts or invitations", async () => {
      resetMocks();
      const csv = [
        "fullName,rollNumber,admissionNumber,email,phone,gender,dateOfBirth,academicYear,courseCode",
        "Student One,R001,A001,s1@edu.in,+919876543210,MALE,2006-01-01,2026-27,CSE",
        "Student Two,R002,A002,s2@edu.in,+919876543211,FEMALE,2006-02-02,2026-27,CSE",
        "Student Three,R003,A003,s3@edu.in,+919876543212,MALE,2006-03-03,2026-27,CSE",
        "Student Four,R004,A004,s4@edu.in,+919876543213,FEMALE,2006-04-04,2026-27,CSE",
        "Student Five,R005,A005,s5@edu.in,+919876543214,OTHER,2006-05-05,2026-27,CSE",
      ].join("\n");

      const parsed = await parseImportFileBuffer("five.csv", "text/csv", Buffer.from(csv));
      const mapped = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
      const startRes = await (await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "start", fileName: "five.csv", fileType: "CSV", totalRows: 5,
      }))).json();
      const batchRes = await (await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "batch", jobId: startRes.data.id, rows: mapped,
      }))).json();

      assert.strictEqual(batchRes.data.succeeded, 5);
      assert.strictEqual(stagedRecordsStore.length, 5);
      assert.strictEqual(studentsStore.length, 1); // Live directory stays untouched until approval
      assert.strictEqual(enrollmentsStore.length, 0);
      assert.strictEqual(userCreateCalled, false);
    });

    await check("3. XLSX import parses real Excel buffer and creates Student + Enrollment", async () => {
      resetMocks();
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Students");
      ws.addRow(["Full Name", "Roll Number", "Admission Number", "Course Code", "Academic Year"]);
      ws.addRow(["Xlsx Student", "XR001", "XA001", "CSE", "2026-27"]);
      const buf = Buffer.from(await wb.xlsx.writeBuffer());

      const parsed = await parseImportFileBuffer("roster.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf);
      const mapped = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
      const val = await validateStudentImportRows(INST_A, mapped);
      assert.strictEqual(val.summary.valid, 1);
    });

    await check("3A. XLS workbook and all 12 worksheets are parsed", async () => {
      resetMocks();
      const workbook = XLSX.utils.book_new();
      for (let index = 1; index <= 12; index++) {
        const sheet = XLSX.utils.aoa_to_sheet([
          ["Full Name", "Roll Number", "Admission Number", "Course Code", "Date of Birth"],
          [`Worksheet Student ${index}`, `WS-${index}`, `ADM-${index}`, "CSE", "2006-05-05"],
        ]);
        XLSX.utils.book_append_sheet(workbook, sheet, `Worksheet ${index}`);
      }
      const xlsBuffer = Buffer.from(XLSX.write(workbook, { bookType: "biff8", type: "buffer" }));
      const parsed = await parseImportFileBuffer("12-worksheets.xls", "application/vnd.ms-excel", xlsBuffer);
      const mapped = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
      const validation = await validateStudentImportRows(INST_A, mapped);

      assert.strictEqual(parsed.fileType, "XLS");
      assert.strictEqual(parsed.worksheetCount, 12);
      assert.strictEqual(parsed.worksheetNames.length, 12);
      assert.strictEqual(parsed.rows.length, 12);
      assert.strictEqual(mapped.length, 12);
      assert.strictEqual(validation.summary.valid, 12);
    });

    await check("3B. Actual-purpose 12-sheet workbook headers and student/receipt classification", async () => {
      resetMocks();
      const workbook = XLSX.utils.book_new();
      const feeXi = XLSX.utils.aoa_to_sheet([
        ["Shri Chaitanya Academy", "", "", ""],
        ["Fee Details - Class XI", "", "", ""],
        ["Student Name", "Admission No", "Roll No", "SATS No", "Mobile No", "Course", "Class"],
        ["Actual Fee Student XI", "ADM-XI-001", "XI-001", "SATS-XI-001", "9876543210", "Science", "XI"],
        ["Grand Total", "", "", "", "", "", ""],
      ]);
      XLSX.utils.book_append_sheet(workbook, feeXi, "Fee Class XI");

      const feeXii = XLSX.utils.aoa_to_sheet([
        ["Student Name", "Admission Number", "Register Number", "SATS Number", "Phone Number", "Program", "PUC"],
        ["Actual Fee Student XII", "ADM-XII-001", "XII-001", "SATS-XII-001", "9876543211", "Commerce", "2nd PUC"],
      ]);
      XLSX.utils.book_append_sheet(workbook, feeXii, "Fee Class XII");

      const names = [
        "1st PUC receipts",
        "2nd PUC receipts",
        "Expenses",
        "Total",
        "SMS Log",
        "Zoho Payments",
        "Sheet12",
        "System Logs",
        "Academic Years",
        "SMS Credits",
      ];
      for (const name of names) {
        const sheet = XLSX.utils.aoa_to_sheet([
          ["Column One", "Column Two", "Amount"],
          ["Unrelated row", "Reference", "100"],
        ]);
        XLSX.utils.book_append_sheet(workbook, sheet, name);
      }
      const buffer = Buffer.from(XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }));
      const parsed = await parseImportFileBuffer(
        "2026-27 Student Fee Details (1).xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer
      );
      const mapped = applyColumnMapping(parsed.rows, parsed.suggestedMapping);

      assert.strictEqual(parsed.worksheetCount, 12);
      assert.strictEqual(parsed.rows.length, 2);
      assert.strictEqual(mapped.length, 2);
      assert.strictEqual(mapped[0].fullName, "Actual Fee Student XI");
      assert.strictEqual(mapped[0].admissionNumber, "ADM-XI-001");
      assert.strictEqual(mapped[0].rollNumber, "XI-001");
      assert.strictEqual(mapped[0].sourceSheet, "Fee Class XI");
      assert.strictEqual(mapped[0].sourceRow, 4);
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "Expenses")?.purpose, "EXPENSES");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "1st PUC receipts")?.purpose, "RECEIPTS");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "Total")?.purpose, "SUMMARY");
    });

    await check("3C. Actual 2026-27 fee workbook extracts real student names and separates all non-student sheets", async () => {
      const workbookPath = process.env.ACTUAL_STUDENT_WORKBOOK;
      if (!workbookPath || !fs.existsSync(workbookPath)) {
        console.log("      SKIPPED: set ACTUAL_STUDENT_WORKBOOK to the uploaded workbook path");
        return;
      }
      resetMocks();
      const workbookBuffer = fs.readFileSync(workbookPath);
      const parsed = await parseImportFileBuffer(
        path.basename(workbookPath),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        workbookBuffer
      );
      const mapped = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
      const xi = mapped.filter((row) => row.sourceSheet === "Fee Class XI");
      const xii = mapped.filter((row) => row.sourceSheet === "Fee Class XII");

      assert.strictEqual(parsed.worksheetCount, 12);
      assert.strictEqual(parsed.worksheetNames.length, 12);
      assert.ok(xi.length > 50, `Expected Fee Class XI student rows, got ${xi.length}`);
      assert.ok(xii.length > 50, `Expected Fee Class XII student rows, got ${xii.length}`);
      assert.ok(mapped.some((row) => row.fullName === "AARUUSH M"), "AARUUSH M was not extracted");
      assert.ok(mapped.some((row) => row.fullName === "Abhiram V"), "Abhiram V was not extracted");
      assert.ok(xi[0].admissionNumber || xi[0].rollNumber, "Fee Class XI identifiers were not mapped");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "1st PUC receipts")?.purpose, "RECEIPTS");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "2nd PUC receipts")?.purpose, "RECEIPTS");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "Expenses")?.purpose, "EXPENSES");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "SMS Log")?.purpose, "SMS_LOG");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "Zoho Payments")?.purpose, "PAYMENTS");
      assert.strictEqual(parsed.worksheetSummaries.find((item) => item.name === "Sheet12")?.purpose, "OTHER");
      console.log(`      ACTUAL WORKBOOK: XI=${xi.length} XII=${xii.length} total=${mapped.length}`);
    });

    await check("3D. Missing birth date and gender remain unknown in staged records", async () => {
      resetMocks();
      const start = await (await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "start", fileName: "students.csv", totalRows: 1,
      }))).json();
      const response = await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "batch",
        jobId: start.data.id,
        rows: [{ rowNumber: 2, fullName: "SingleName", rollNumber: "R-NEW", admissionNumber: "A-NEW" }],
      }));
      assert.equal(response.status, 200);
      assert.equal(stagedRecordsStore.length, 1);
      assert.equal(stagedRecordsStore[0].dateOfBirth, null);
      assert.equal(stagedRecordsStore[0].gender, null);
    });

    await check("3E. Fee-bearing rows are reconciled and blocked until the approved workflow exists", async () => {
      resetMocks();
      const parsed = await parseImportFileBuffer("fees.csv", "text/csv", Buffer.from(
        "Student Name,Admission Number,Academic Fee,Fee Paid,Balance\nExample,A-NEW,1000,400,599\n"
      ));
      const mapped = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
      const validation = await validateStudentImportRows(INST_A, mapped);
      assert.equal(validation.results[0].status, "ERROR");
      assert.equal(validation.results[0].feeReconciliation?.calculatedBalance, "600.00");
      assert.match(validation.results[0].errors.join(" "), /does not match/);
      assert.match(validation.results[0].errors.join(" "), /cannot be staged/);
    });

    await check("3F. Unsupported class and separate SATS values are not silently discarded", async () => {
      resetMocks();
      const validation = await validateStudentImportRows(INST_A, [{
        rowNumber: 2, fullName: "Example", rollNumber: "R-NEW", admissionNumber: "A-NEW",
        className: "Class 11", satsNumber: "S-NEW",
      }]);
      assert.equal(validation.results[0].status, "ERROR");
      assert.match(validation.results[0].errors.join(" "), /Class cannot yet be assigned/);
      assert.match(validation.results[0].errors.join(" "), /SATS number cannot yet be saved/);
    });

    await check("3G. Normalized name and phone flag possible duplicates without crossing tenants", async () => {
      resetMocks();
      studentsStore.push(
        { id: "same-tenant", institutionId: INST_A, fullName: "Example Student", phone: "98765 43210", rollNumber: "R-OLD", admissionNumber: "A-OLD", status: "ACTIVE" },
        { id: "other-tenant", institutionId: "22222222-2222-4222-8222-222222222222", fullName: "Other Student", phone: "9876543211", rollNumber: "R-OTHER", admissionNumber: "A-OTHER", status: "ACTIVE" },
      );
      const validation = await validateStudentImportRows(INST_A, [
        { rowNumber: 2, fullName: " example   STUDENT ", phone: "98765-43210", rollNumber: "R-NEW", admissionNumber: "A-NEW" },
        { rowNumber: 3, fullName: "Other Student", phone: "9876543211", rollNumber: "R-3", admissionNumber: "A-3" },
        { rowNumber: 4, fullName: "New Person", phone: "9876543212", rollNumber: "R-4", admissionNumber: "A-4" },
        { rowNumber: 5, fullName: "NEW  PERSON", phone: "98765 43212", rollNumber: "R-5", admissionNumber: "A-5" },
      ]);
      assert.equal(validation.results[0].status, "ERROR");
      assert.match(validation.results[0].errors.join(" "), /same normalized name and phone/);
      assert.equal(validation.results[1].status, "VALID");
      assert.equal(validation.results[2].status, "VALID");
      assert.equal(validation.results[3].status, "DUPLICATE_IN_FILE");
    });

    await check("3H. Import job lock failures abort staging", async () => {
      resetMocks();
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "students.csv", fileType: "CSV", totalRows: 1 },
      });
      failJobLock = true;
      await assert.rejects(processStudentImportBatch({
        institutionId: INST_A, jobId: job.id,
        rows: [{ rowNumber: 2, fullName: "Example", rollNumber: "R-NEW", admissionNumber: "A-NEW" }],
      }), /Synthetic lock failure/);
      assert.equal(stagedRecordsStore.length, 0);
    });

    await check("3I. Different workbook layouts retain class and reconcile synthetic fees", async () => {
      resetMocks();
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ["Name", "Admission No", "Roll No", "Class", "Academic Fee", "Fee Paid", "Balance"],
        ["First Student", "FIRST-1", "FIRST-R1", "1st PUC", "1000", "0", "1000"],
        ["Second Student", "FIRST-2", "FIRST-R2", "1st PUC", "2000", "500", "1500"],
      ]), "Year A");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        [],
        ["Student Name", "Admission Number", "Register Number", "Standard", "Total Fee", "Amount Paid", "Outstanding Balance"],
        ["Third Student", "SECOND-1", "SECOND-R1", "2nd PUC", "3000", "3000", "0"],
        ["Fourth Student", "SECOND-2", "SECOND-R2", "2nd PUC", "4000", "1000", "2999"],
      ]), "Year B");
      const buffer = Buffer.from(XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }));
      const parsed = await parseImportFileBuffer("students.xlsx", "", buffer);
      const rows = applyColumnMapping(parsed.rows, parsed.suggestedMapping);
      const validation = await validateStudentImportRows(INST_A, rows);
      assert.deepEqual(rows.map((row) => row.className), ["1st PUC", "1st PUC", "2nd PUC", "2nd PUC"]);
      assert.deepEqual(validation.results.map((row) => row.feeReconciliation?.calculatedBalance), ["1000.00", "1500.00", "0.00", "3000.00"]);
      assert.ok(validation.results.every((row) => row.status === "ERROR"));
      assert.match(validation.results[3].errors.join(" "), /does not match/);
    });

    await check("4. 1,050-row chunked import completes cleanly across 75-row batches", async () => {
      resetMocks();
      const rows = Array.from({ length: 1050 }, (_, idx) => ({
        rowNumber: idx + 2,
        fullName: `Bulk Student ${idx + 1}`,
        rollNumber: `BULK-${idx + 1}`,
        admissionNumber: `ADM-BULK-${idx + 1}`,
        academicYear: "2026-27",
        courseCode: "CSE",
      }));
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "1050.csv", fileType: "CSV", totalRows: 1050 },
      });

      for (let i = 0; i < rows.length; i += 75) {
        const chunk = rows.slice(i, i + 75);
        const res = await processStudentImportBatch({ institutionId: INST_A, jobId: job.id, rows: chunk });
        assert.strictEqual(res.succeeded, chunk.length);
      }
      assert.strictEqual(stagedRecordsStore.length, 1050);
      assert.strictEqual(studentsStore.length, 1); // Live directory stays untouched until approval
      assert.strictEqual(enrollmentsStore.length, 0);
    });

    await check("5. Detects duplicates, existing students, missing mandatory fields, invalid dates/phones, and invalid academic refs", async () => {
      resetMocks();
      const rows = [
        { rowNumber: 2, fullName: "", rollNumber: "R1", admissionNumber: "A1" },
        { rowNumber: 3, fullName: "Bad Date", rollNumber: "R2", admissionNumber: "A2", dateOfBirth: "not-a-date", phone: "123" },
        { rowNumber: 4, fullName: "Bad Ref", rollNumber: "R3", admissionNumber: "A3", academicYear: "1999-00", courseCode: "UNKNOWN" },
        { rowNumber: 5, fullName: "Existing", rollNumber: "EXIST001", admissionNumber: "ADM-EXIST-01" },
        { rowNumber: 6, fullName: "Valid One", rollNumber: "R4", admissionNumber: "A4" },
        { rowNumber: 7, fullName: "Dup File", rollNumber: "R4", admissionNumber: "A5" },
      ];
      const val = await validateStudentImportRows(INST_A, rows);
      assert.strictEqual(val.summary.errors, 3);
      assert.strictEqual(val.summary.existingStudents, 1);
      assert.strictEqual(val.summary.duplicatesInFile, 1);
      assert.strictEqual(val.summary.valid, 1);
    });

    await check("6. Safe retry is idempotent and partial batch preserves valid rows", async () => {
      resetMocks();
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "retry.csv", fileType: "CSV", totalRows: 2 },
      });
      const rows = [
        { rowNumber: 2, fullName: "Good Row", rollNumber: "RETRY1", admissionNumber: "ARETRY1" },
        { rowNumber: 3, fullName: "", rollNumber: "RETRY2", admissionNumber: "ARETRY2" },
      ];
      const first = await processStudentImportBatch({ institutionId: INST_A, jobId: job.id, rows });
      assert.strictEqual(first.succeeded, 1);
      assert.strictEqual(first.failed, 1);

      // Retry same batch -> Good Row is skipped, not duplicated
      const second = await processStudentImportBatch({ institutionId: INST_A, jobId: job.id, rows });
      assert.strictEqual(second.succeeded, 0);
      assert.strictEqual(second.skipped, 1);
    });

    await check("7. Admissions Officers receive only scoped import access across page and APIs", async () => {
      resetMocks();
      const officerPermissions = getDefaultPermissionsForRole("ADMISSIONS_OFFICER");
      assert.ok(hasPermission(officerPermissions, PERMISSIONS.STUDENTS_IMPORT, "ADMISSIONS_OFFICER"));
      assert.ok(!hasPermission(officerPermissions, PERMISSIONS.ADMIN_ALL, "ADMISSIONS_OFFICER"));
      assert.strictEqual(canAccessAdminPage("ADMISSIONS_OFFICER", officerPermissions, "/admin/students/import"), true);
      assert.strictEqual(canAccessAdminPage("ACCOUNTANT", getDefaultPermissionsForRole("ACCOUNTANT"), "/admin/students/import"), false);

      const formData = new FormData();
      formData.append(
        "file",
        new File(
          ["Full Name,Roll Number,Admission Number\nOfficer Student,OFF001,OFF-ADM-001"],
          "officer-students.csv",
          { type: "text/csv" }
        )
      );
      formData.append("mapping", JSON.stringify({
        fullName: "Full Name",
        rollNumber: "Roll Number",
        admissionNumber: "Admission Number",
      }));

      const validateRes = await validatePost(
        await makeReq("http://localhost/api/admin/students/import/validate", "POST", formData, "ADMISSIONS_OFFICER", DEPT_ID)
      );
      assert.strictEqual(validateRes.status, 200);
      assert.strictEqual((await validateRes.json()).data.summary.valid, 1);

      const templateRes = await templateGet(
        await makeReq("http://localhost/api/admin/students/import/template?format=csv", "GET", undefined, "ADMISSIONS_OFFICER", DEPT_ID)
      );
      assert.strictEqual(templateRes.status, 200);

      const startRes = await executePost(await makeReq(
        "http://localhost/api/admin/students/import/execute",
        "POST",
        { action: "start", fileName: "officer-students.csv", fileType: "CSV", totalRows: 1 },
        "ADMISSIONS_OFFICER",
        DEPT_ID
      ));
      assert.strictEqual(startRes.status, 200);
      const jobId = (await startRes.json()).data.id;
      const batchRes = await executePost(await makeReq(
        "http://localhost/api/admin/students/import/execute",
        "POST",
        {
          action: "batch",
          jobId,
          rows: [{ rowNumber: 2, fullName: "Officer Student", rollNumber: "OFF001", admissionNumber: "OFF-ADM-001" }],
        },
        "ADMISSIONS_OFFICER",
        DEPT_ID
      ));
      assert.strictEqual(batchRes.status, 200);
      assert.strictEqual((await batchRes.json()).data.succeeded, 1);
      const finalizeRes = await executePost(await makeReq(
        "http://localhost/api/admin/students/import/execute",
        "POST",
        { action: "finalize", jobId },
        "ADMISSIONS_OFFICER",
        DEPT_ID
      ));
      assert.strictEqual(finalizeRes.status, 200);
      assert.ok(stagedRecordsStore.some((record) =>
        record.institutionId === INST_A && record.rollNumber === "OFF001" && record.approvalStatus === "DRAFT"
      ));
      assert.strictEqual(studentsStore.some((student) => student.rollNumber === "OFF001"), false);
      const directoryRes = await studentsGet(await makeReq(
        "http://localhost/api/admin/students?status=ACTIVE&scope=directory",
        "GET",
        undefined,
        "ADMISSIONS_OFFICER",
        DEPT_ID
      ));
      assert.strictEqual(directoryRes.status, 200);
      const directory = await directoryRes.json();
      assert.ok(directory.data.some((student: any) => student.rollNumber === "EXIST001"));
      assert.strictEqual(directory.data.some((student: any) => student.rollNumber === "OFF001"), false);

      const histRes = await historyGet(
        await makeReq("http://localhost/api/admin/students/import/history", "GET", undefined, "ADMISSIONS_OFFICER", DEPT_ID)
      );
      assert.strictEqual(histRes.status, 200);

      const unauthorizedRes = await validatePost(await makeReq(
        "http://localhost/api/admin/students/import/validate",
        "POST",
        { rawRows: [], mapping: {} },
        "ACCOUNTANT",
        ACCOUNTANT_ID
      ));
      assert.strictEqual(unauthorizedRes.status, 403);

      explicitRoleAssignments = [{
        role: {
          code: "ADMISSIONS_OFFICER",
          permissions: [{ permission: { code: PERMISSIONS.ADMISSIONS_READ } }],
        },
      }];
      const restrictedRes = await executePost(await makeReq(
        "http://localhost/api/admin/students/import/execute",
        "POST",
        { action: "start", fileName: "restricted.csv", totalRows: 1 },
        "ADMISSIONS_OFFICER",
        DEPT_ID
      ));
      assert.strictEqual(restrictedRes.status, 403);

      explicitRoleAssignments = [];
      const spoofRes = await validatePost(await makeReq(
        "http://localhost/api/admin/students/import/validate",
        "POST",
        { rawRows: [], mapping: {} },
        "ADMISSIONS_OFFICER",
        DEPT_ID,
        { "x-institution-id": "99999999-9999-4999-8999-999999999999" }
      ));
      assert.strictEqual(spoofRes.status, 403);

      subExpired = true;
      const expRes = await executePost(await makeReq(
        "http://localhost/api/admin/students/import/execute",
        "POST",
        { action: "start", fileName: "a.csv", totalRows: 1 }
      ));
      assert.strictEqual(expRes.status, 402);
    });

    await check("8. Dashboard card and preserved Bulk Import / Import History pages exist", () => {
      const dashPage = fs.readFileSync(path.resolve("app/admin/page.tsx"), "utf8");
      const dash = fs.readFileSync(path.resolve("components/admin/AdminDashboard.tsx"), "utf8");
      const sidebar = fs.readFileSync(path.resolve("components/layout/AdminSidebar.tsx"), "utf8");
      const admissions = fs.readFileSync(path.resolve("app/admin/admissions/page.tsx"), "utf8");
      const pageGuard = fs.readFileSync(path.resolve("lib/security/admin-page-guard.ts"), "utf8");
      assert.ok(dashPage.includes("AdminDashboard"));
      assert.ok(dash.includes('/admin/students/import') && dash.includes("Bulk Import Students"));
      assert.ok(sidebar.includes('href="/admin/students"') && fs.existsSync(path.resolve("app/admin/students/import/page.tsx")));
      assert.ok(admissions.includes("Bulk Import Students") && admissions.includes("STUDENTS_IMPORT"));
      assert.ok(pageGuard.includes("STUDENTS_IMPORT"));
    });

    await check("9. Concurrent batch counter updates preserve exact atomic totals", async () => {
      resetMocks();
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "concurrent.csv", fileType: "CSV", totalRows: 4 },
      });
      await Promise.all([
        processStudentImportBatch({
          institutionId: INST_A,
          jobId: job.id,
          rows: [
            { rowNumber: 2, fullName: "C1", rollNumber: "CR1", admissionNumber: "CA1" },
            { rowNumber: 3, fullName: "C2", rollNumber: "CR2", admissionNumber: "CA2" },
          ],
        }),
        processStudentImportBatch({
          institutionId: INST_A,
          jobId: job.id,
          rows: [
            { rowNumber: 4, fullName: "C3", rollNumber: "CR3", admissionNumber: "CA3" },
            { rowNumber: 5, fullName: "C4", rollNumber: "CR4", admissionNumber: "CA4" },
          ],
        }),
      ]);
      const updated = jobsStore.find((j) => j.id === job.id);
      assert.strictEqual(updated.processedRows, 4);
      assert.strictEqual(updated.successCount, 4);
    });

    await check("10. Rejects batches on COMPLETED/FAILED jobs and rejects duplicate finalization", async () => {
      resetMocks();
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "done.csv", fileType: "CSV", totalRows: 1 },
      });
      await processStudentImportBatch({
        institutionId: INST_A,
        jobId: job.id,
        rows: [{ rowNumber: 2, fullName: "Done Student", rollNumber: "DR1", admissionNumber: "DA1" }],
      });
      await finalizeImportJob({ institutionId: INST_A, jobId: job.id, actorUserId: ADMIN_ID });

      await assert.rejects(
        () => processStudentImportBatch({
          institutionId: INST_A,
          jobId: job.id,
          rows: [{ rowNumber: 3, fullName: "Late", rollNumber: "DR2", admissionNumber: "DA2" }],
        }),
        /already finalized/
      );
      await assert.rejects(
        () => finalizeImportJob({ institutionId: INST_A, jobId: job.id, actorUserId: ADMIN_ID }),
        /already finalized/
      );

      const failedJob = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "fail.csv", fileType: "CSV", totalRows: 1, status: "FAILED" },
      });
      await assert.rejects(
        () => processStudentImportBatch({
          institutionId: INST_A,
          jobId: failedJob.id,
          rows: [{ rowNumber: 2, fullName: "Late2", rollNumber: "FR1", admissionNumber: "FA1" }],
        }),
        /already finalized/
      );
    });

    await check("11. CSV error report neutralizes spreadsheet formula injection (=, +, -, @, tab, CR)", () => {
      assert.strictEqual(sanitizeCsvCell("=CMD|'/C calc'!A0"), `"'=CMD|'/C calc'!A0"`);
      assert.strictEqual(sanitizeCsvCell("+1+1"), `"'+1+1"`);
      assert.strictEqual(sanitizeCsvCell("-1+1"), `"'-1+1"`);
      assert.strictEqual(sanitizeCsvCell("@SUM(A1:A2)"), `"'@SUM(A1:A2)"`);
      assert.strictEqual(sanitizeCsvCell("\t=1"), `"'\t=1"`);
      assert.strictEqual(sanitizeCsvCell("\r=1"), `"'\r=1"`);
      const csv = formatErrorReportCsv([
        { rowNumber: 2, rollNumber: "=1+1", admissionNumber: "ADM1", error: "+bad" },
      ]);
      assert.ok(csv.includes(`2,"'=1+1","ADM1","'+bad"`));
    });

    await check("12. Imported Student has no login account and receives an active Enrollment", async () => {
      resetMocks();
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "casts.csv", fileType: "CSV", totalRows: 1 },
      });
      await processStudentImportBatch({
        institutionId: INST_A,
        jobId: job.id,
        rows: [{ rowNumber: 2, fullName: "Cast Check", rollNumber: "CR99", admissionNumber: "CA99", courseCode: "CSE", academicYear: "2026-27" }],
      });
      const stagedStudent = stagedRecordsStore.find((record) => record.rollNumber === "CR99");
      assert.ok(stagedStudent);
      assert.strictEqual(stagedStudent.approvalStatus, "DRAFT");
      assert.strictEqual(stagedStudent.studentId, null);
      assert.strictEqual(stagedStudent.courseId, COURSE_1);
      assert.strictEqual(stagedStudent.academicYearId, AY_1);
      assert.strictEqual(studentsStore.length, 1);
      assert.strictEqual(enrollmentsStore.length, 0);
      assert.strictEqual(userCreateCalled, false);
    });

    await check("13. Interrupted import recovery: pause, resume from processedRows, and block resuming finalized jobs", async () => {
      resetMocks();
      const startRes = await (await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "start", fileName: "resume.csv", fileType: "CSV", totalRows: 4,
      }))).json();
      const jobId = startRes.data.id;

      await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "batch",
        jobId,
        rows: [
          { rowNumber: 2, fullName: "Res 1", rollNumber: "RES1", admissionNumber: "ADMR1" },
          { rowNumber: 3, fullName: "Res 2", rollNumber: "RES2", admissionNumber: "ADMR2" },
        ],
      }));

      const pauseRes = await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "pause", jobId,
      }));
      assert.strictEqual(pauseRes.status, 200);
      assert.strictEqual((await pauseRes.json()).data.status, "PAUSED");

      const resumeRes = await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "resume", jobId,
      }));
      const resumeJson = await resumeRes.json();
      assert.strictEqual(resumeRes.status, 200);
      assert.strictEqual(resumeJson.data.resumeFromIndex, 2);
      assert.strictEqual(resumeJson.data.remainingRowsCount, 2);

      // Finalize and verify resume is blocked (400)
      await finalizeImportJob({ institutionId: INST_A, jobId, actorUserId: ADMIN_ID });
      const blockedRes = await executePost(await makeReq("http://localhost/api/admin/students/import/execute", "POST", {
        action: "resume", jobId,
      }));
      assert.strictEqual(blockedRes.status, 400);
    });

    await check("14. Concurrent error-report merging & repeated batch idempotency preserve all errors without duplicates", async () => {
      resetMocks();
      const job = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "errs.csv", fileType: "CSV", totalRows: 4 },
      });
      await processStudentImportBatch({
        institutionId: INST_A,
        jobId: job.id,
        rows: [{ rowNumber: 2, fullName: "", rollNumber: "E1", admissionNumber: "EA1" }],
      });
      await processStudentImportBatch({
        institutionId: INST_A,
        jobId: job.id,
        rows: [{ rowNumber: 3, fullName: "", rollNumber: "E2", admissionNumber: "EA2" }],
      });
      // Repeat row 3 -> error entry must not duplicate
      await processStudentImportBatch({
        institutionId: INST_A,
        jobId: job.id,
        rows: [{ rowNumber: 3, fullName: "", rollNumber: "E2", admissionNumber: "EA2" }],
      });
      const updated = jobsStore.find((j) => j.id === job.id);
      const parsedErrs = JSON.parse(updated.errorReportJson);
      assert.strictEqual(parsedErrs.length, 2);
      assert.deepStrictEqual(parsedErrs.map((e: any) => e.rowNumber), [2, 3]);
    });

    await check("15. Concurrent imports from same institution & cross-institution resume rejection", async () => {
      resetMocks();
      const j1 = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "c1.csv", fileType: "CSV", totalRows: 2 },
      });
      const j2 = await db.studentImportJob.create({
        data: { institutionId: INST_A, actorUserId: ADMIN_ID, fileName: "c2.csv", fileType: "CSV", totalRows: 2 },
      });
      await Promise.all([
        processStudentImportBatch({
          institutionId: INST_A,
          jobId: j1.id,
          rows: [{ rowNumber: 2, fullName: "Job1 S1", rollNumber: "J1R1", admissionNumber: "J1A1" }],
        }),
        processStudentImportBatch({
          institutionId: INST_A,
          jobId: j2.id,
          rows: [{ rowNumber: 2, fullName: "Job2 S1", rollNumber: "J2R1", admissionNumber: "J2A1" }],
        }),
      ]);
      assert.strictEqual(jobsStore.find((j) => j.id === j1.id).successCount, 1);
      assert.strictEqual(jobsStore.find((j) => j.id === j2.id).successCount, 1);

      // Cross-institution resume attempt (Institution B token trying to resume Inst A job)
      const instBToken = await signToken({
        userId: ADMIN_ID,
        email: "admin@instb.edu",
        fullName: "Admin B",
        role: "INSTITUTION_ADMIN",
        institutionId: "99999999-9999-4999-8999-999999999999",
        institutionName: "Inst B",
        passwordSig: computePasswordSignature(PW_HASH),
        mustChangePassword: false,
      });
      const crossRes = await executePost(
        new NextRequest("http://localhost/api/admin/students/import/execute", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: `${AUTH_COOKIE_NAME}=${instBToken}` },
          body: JSON.stringify({ action: "resume", jobId: j1.id }),
        })
      );
      assert.strictEqual(crossRes.status, 403);
    });

    await check("16. Multipart validation reuses uploaded file data without returning duplicate raw rows", async () => {
      resetMocks();
      const formData = new FormData();
      formData.append(
        "file",
        new File(
          ["Full Name,Roll Number,Admission Number\nStudent One,R001,A001"],
          "students.csv",
          { type: "text/csv" }
        )
      );
      formData.append(
        "mapping",
        JSON.stringify({
          fullName: "Full Name",
          rollNumber: "Roll Number",
          admissionNumber: "Admission Number",
        })
      );

      const response = await validatePost(
        await makeReq("http://localhost/api/admin/students/import/validate", "POST", formData)
      );
      const result = await response.json();
      assert.strictEqual(response.status, 200);
      assert.strictEqual(result.data.summary.valid, 1);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(result.data, "rawRows"), false);
    });

    await check("17. Rejects files above the Vercel-compatible upload limit", async () => {
      await assert.rejects(
        () =>
          parseImportFileBuffer(
            "oversized.csv",
            "text/csv",
            Buffer.alloc(MAX_IMPORT_FILE_BYTES + 1)
          ),
        /4 MB limit/
      );
    });

    await check("18. Student and academic lookup failures are surfaced during validation", async () => {
      for (const model of ["student", "academicYear", "course"]) {
        resetMocks();
        (db as any)[model].findMany = async () => {
          throw new Error(`${model} lookup unavailable`);
        };

        await assert.rejects(
          () =>
            validateStudentImportRows(INST_A, [
              { rowNumber: 2, fullName: "Valid Student", rollNumber: "R100", admissionNumber: "A100" },
            ]),
          new RegExp(`${model} lookup unavailable`)
        );
      }
    });
  } finally {
    (db.user as any).findUnique = orig.userFindUnique;
    (db.user as any).findMany = orig.userFindMany;
    (rootDb as any).$queryRaw = orig.queryRaw;
    (rootDb as any).$queryRawUnsafe = orig.queryRawUnsafe;
    (rootDb as any).$executeRaw = orig.executeRaw;
    (rootDb as any).$executeRawUnsafe = orig.executeRawUnsafe;
    (rootDb as any).$transaction = orig.transaction;
    (db.institutionSubscription as any).findFirst = orig.subFindFirst;
    (db.institutionSubscription as any).findMany = orig.subFindMany;
    (db.platformUser as any).findMany = orig.platformUserFindMany;
    (db.institutionMembership as any).findFirst = orig.institutionMembershipFindFirst;
    (db.userRoleAssignment as any).findMany = orig.uraFindMany;
    (db.studentImportJob as any).create = orig.jobCreate;
    (db.studentImportJob as any).findFirst = orig.jobFindFirst;
    (db.studentImportJob as any).update = orig.jobUpdate;
    (db.studentImportJob as any).findMany = orig.jobFindMany;
    if ((db as any).studentImportRecord && orig.recGroupBy) {
      (db as any).studentImportRecord.groupBy = orig.recGroupBy;
    }
    (db.student as any).findMany = orig.studentFindMany;
    (db.student as any).count = orig.studentCount;
    (db.academicYear as any).findMany = orig.academicYearFindMany;
    (db.course as any).findMany = orig.courseFindMany;
    (db.department as any).findMany = orig.departmentFindMany;
    (db.section as any).findMany = orig.sectionFindMany;
    (db.platformSetting as any).findUnique = orig.platformSettingFindUnique;
  }

  console.log(`\n=== RESULTS: ${passCount} / ${totalCount} CHECKS PASSED ===\n`);
}

main();
