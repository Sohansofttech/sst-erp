import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";
import { applyFeeImport } from "../lib/services/fee-import/apply";
import { detectColumnMapping, parseSheet, applyColumnMapping } from "../lib/services/fee-import/parse";
import { reconcileImportedFee } from "../lib/services/fee-import/reconcile";
import { validateRows } from "../lib/services/fee-import/validate";
import type { ImportPlan, SheetImportConfig } from "../lib/services/fee-import/types";

test("reconciles partial, full and zero opening balances exactly", () => {
  for (const [paid, balance] of [[0, "1000.20"], [400.10, "600.10"], [1000.20, "0.00"]] as const) {
    assert.deepEqual(reconcileImportedFee({
      totalAmount: 1000.20,
      suppliedHistoricalPaid: paid,
      suppliedBalance: Number(balance),
    }), { calculatedBalance: balance, issues: [] });
  }
});

test("flags unknown, invalid and inconsistent amounts without guessing", () => {
  const missing = reconcileImportedFee({ totalAmount: 100, suppliedHistoricalPaid: null, suppliedBalance: 0 });
  assert.equal(missing.calculatedBalance, null);
  assert.match(missing.issues.join(" "), /missing/i);
  assert.match(reconcileImportedFee({ totalAmount: 100, suppliedHistoricalPaid: 101, suppliedBalance: null }).issues.join(" "), /exceeds/i);
  assert.match(reconcileImportedFee({ totalAmount: 100, suppliedHistoricalPaid: 40, suppliedBalance: 59 }).issues.join(" "), /does not match/i);
  assert.match(reconcileImportedFee({ totalAmount: 100, suppliedHistoricalPaid: 1.001, suppliedBalance: null }).issues.join(" "), /two decimal/i);
});

test("maps alternate financial headers and rejects malformed or inconsistent amounts", () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Intake");
  sheet.addRow(["Student Name", "Admission No", "Total Amount", "Amount Paid", "Balance Due"]);
  sheet.addRow(["One", "A1", "1,000.20", "400.10", "600.10"]);
  sheet.addRow(["Two", "A2", "100", "40", "59"]);
  sheet.addRow(["Three", "A3", "100", "not 40", "60"]);
  const config: SheetImportConfig = {
    sheetName: "Intake",
    headerRowNumber: 1,
    target: "STUDENT_FEE",
    mapping: detectColumnMapping(["Student Name", "Admission No", "Total Amount", "Amount Paid", "Balance Due"]),
    requiredFields: ["fullName", "admissionNumber", "academicFee"],
    matchIdentifiers: ["admissionNumber"],
    keyFields: ["admissionNumber"],
  };
  const rows = applyColumnMapping(parseSheet(workbook, config).rows, config.mapping);
  const results = validateRows(config, rows);
  assert.deepEqual(results.map((result) => result.status), ["VALID", "ERROR", "ERROR"]);
  assert.match(results[1].errors.join(" "), /does not match/i);
  assert.match(results[2].errors.join(" "), /valid amount/i);
});

test("legacy applier fails before any write, even for an invoice-only plan", async () => {
  const config: SheetImportConfig = {
    sheetName: "Intake", headerRowNumber: 1, target: "STUDENT_FEE", mapping: {},
    requiredFields: [], matchIdentifiers: [], keyFields: [],
  };
  const plan: ImportPlan = {
    total: 1, create: 1, skip: 0, reject: 0, quarantined: [],
    rows: [{
      rowNumber: 2, action: "CREATE", reason: "Ready", matchedStudentId: "student",
      data: {
        rowNumber: 2, fullName: "Student", admissionNumber: "A1", rollNumber: "", studentUniqueId: "",
        phone: "", email: "", dateOfBirth: "", gender: "", academicFee: 100, paidAmount: 50, outstandingAmount: 50,
        receiptNumber: "", paymentMode: "", refDate: "", referenceNo: "", vendorName: "",
        expenseReferenceNumber: "", expenseAmount: null, expenseDate: "",
      },
    }],
  };
  const client = { $transaction: () => { throw new Error("unexpected database write"); } } as unknown as PrismaClient;
  await assert.rejects(applyFeeImport(client, { institutionId: "tenant", actorUserId: "admin", config, plan, mode: "INVOICE_ONLY" }), /disabled/i);
});
