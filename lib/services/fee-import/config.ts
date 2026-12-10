import type { SheetImportConfig } from "./types";

const STUDENT_FEE_BASE: Omit<SheetImportConfig, "sheetName" | "mapping"> = {
  target: "STUDENT_FEE",
  headerRowNumber: 1,
  requiredFields: ["fullName", "admissionNumber", "academicFee"],
  matchIdentifiers: ["admissionNumber", "rollNumber", "studentUniqueId"],
  keyFields: ["admissionNumber"],
};

const RECEIPT_BASE: Omit<SheetImportConfig, "sheetName" | "mapping"> = {
  target: "RECEIPT",
  headerRowNumber: 1,
  requiredFields: ["fullName", "receiptNumber", "paidAmount"],
  matchIdentifiers: ["admissionNumber", "rollNumber", "studentUniqueId"],
  keyFields: ["receiptNumber"],
};

export const PR101_SHEET_CONFIGS: SheetImportConfig[] = [
  {
    ...STUDENT_FEE_BASE,
    sheetName: "Fee Class XI",
    mapping: {
      fullName: "Column 1",
      admissionNumber: "Admission / SATS Number",
      phone: "Phone",
      dateOfBirth: "Registered Date of Birth",
      academicFee: "Academic Fee",
      paidAmount: "Fee Paid",
      outstandingAmount: "Balance",
    },
  },
  {
    ...STUDENT_FEE_BASE,
    sheetName: "Fee Class XII",
    mapping: {
      fullName: "Student Name",
      admissionNumber: "Admission / SATS Number",
      phone: "Phone",
      dateOfBirth: "Registered Date of Birth",
      academicFee: "Academic Fee",
      paidAmount: "Fee Paid",
      outstandingAmount: "Balance",
    },
  },
  {
    ...RECEIPT_BASE,
    sheetName: "1st PUC receipts",
    mapping: {
      fullName: "Student Name",
      receiptNumber: "Receipt No",
      paidAmount: "Amount",
      paymentMode: "Payment Mode",
      refDate: "Ref Date",
      referenceNo: "Refrence No",
    },
  },
  {
    ...RECEIPT_BASE,
    sheetName: "2nd PUC receipts",
    mapping: {
      fullName: "Student Name",
      receiptNumber: "Receipt No",
      paidAmount: "Amount",
      paymentMode: "Payment Mode",
      refDate: "Ref Date",
    },
  },
  {
    sheetName: "Expenses",
    headerRowNumber: 1,
    target: "EXPENSE",
    mapping: {
      vendorName: "vendor_name",
      expenseReferenceNumber: "reference_number",
      expenseAmount: "amount",
      expenseDate: "Date",
    },
    requiredFields: ["vendorName", "expenseAmount"],
    matchIdentifiers: [],
    keyFields: ["expenseReferenceNumber"],
  },
  { sheetName: "Total", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
  { sheetName: "SMS Log", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
  { sheetName: "Zoho Payments", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
  { sheetName: "Sheet12", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
  { sheetName: "System Logs", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
  { sheetName: "Academic Years", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
  { sheetName: "SMS Credits", headerRowNumber: 1, target: "IGNORED", mapping: {}, requiredFields: [], matchIdentifiers: [], keyFields: [] },
];

export const DEFAULT_SHEET_CONFIGS = PR101_SHEET_CONFIGS;

/**
 * Returns the sheet import configuration set for an institution type.
 * Schools and colleges share the same workbook layout but may override the
 * academic structure (division/course/class) at apply time; the sheet
 * mapping itself is type-agnostic and safe to reuse.
 */
export function getSheetConfigs(_institutionType?: string | null): SheetImportConfig[] {
  return DEFAULT_SHEET_CONFIGS;
}

export function getSheetConfig(sheetName: string, configs: SheetImportConfig[] = DEFAULT_SHEET_CONFIGS) {
  return configs.find((c) => c.sheetName.toLowerCase() === sheetName.toLowerCase()) ?? null;
}