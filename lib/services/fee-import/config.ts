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
      year: "Year",
      program: "Program",
      paidAmount: "Amount",
      paymentMode: "Payment Mode",
      refDate: "Ref Date",
      receiptNumber: "Receipt No",
      amountInWords: "Amount In Words",
      referenceNo: "Refrence No",
      gatewaySource: "Column 1",
      createdBy: "Created By",
      smsSent: "SMS Sent",
      receiptLink2: "Column 13",
      gatewayPaymentId: "Column 14",
    },
  },
  {
    ...RECEIPT_BASE,
    sheetName: "2nd PUC receipts",
    mapping: {
      fullName: "Student Name",
      year: "Year",
      program: "Program",
      paidAmount: "Amount",
      paymentMode: "Payment Mode",
      refDate: "Ref Date",
      receiptNumber: "Receipt No",
      amountInWords: "Amount In Words",
      referenceNo: "Refrence No",
      gatewaySource: "Column 1",
      createdBy: "Created By",
      smsSent: "SMS Sent",
      receiptLink2: "Column 13",
      gatewayPaymentId: "Column 14",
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

/**
 * Resolves a worksheet config by exact sheet name first, or detects dynamic
 * receipt worksheets (by name containing "receipt" or receipt-specific headers)
 * so custom receipt sheet tabs work without duplicating config entries.
 */
export function resolveSheetConfig(
  sheetName: string,
  headers: string[],
  configs: SheetImportConfig[] = DEFAULT_SHEET_CONFIGS
): SheetImportConfig | null {
  const exact = getSheetConfig(sheetName, configs);
  if (exact) return exact;

  const normHeaders = new Set(headers.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, "")));
  const looksLikeReceiptHeaders =
    (normHeaders.has("receiptno") || normHeaders.has("receiptnumber")) &&
    (normHeaders.has("amount") || normHeaders.has("paidamount")) &&
    (normHeaders.has("studentname") || normHeaders.has("fullname"));
  if (sheetName.toLowerCase().includes("receipt") || looksLikeReceiptHeaders) {
    return {
      ...RECEIPT_BASE,
      sheetName,
      mapping: {
        fullName: "Student Name",
        year: "Year",
        program: "Program",
        paidAmount: "Amount",
        paymentMode: "Payment Mode",
        refDate: "Ref Date",
        receiptNumber: "Receipt No",
        amountInWords: "Amount In Words",
        referenceNo: "Refrence No",
        gatewaySource: "Column 1",
        createdBy: "Created By",
        smsSent: "SMS Sent",
        receiptLink2: "Column 13",
        gatewayPaymentId: "Column 14",
      },
    };
  }
  return null;
}