import ExcelJS from "exceljs";
import type {
  ColumnMapping,
  FeeImportTargetField,
  MappedFeeRow,
  ParsedSheet,
  RawSheetRow,
  SheetImportConfig,
} from "./types";
import { MAX_IMPORT_ROWS } from "@/lib/constants/student-import";
import { parseImportedFeeAmount } from "./reconcile";
import { getSheetConfigs } from "./config";

export const IMPORT_TARGET_FIELDS: Array<{ key: FeeImportTargetField; label: string }> = [
  { key: "fullName", label: "Full Name" },
  { key: "admissionNumber", label: "Admission / SATS Number" },
  { key: "rollNumber", label: "Roll Number" },
  { key: "studentUniqueId", label: "Student Unique ID" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "dateOfBirth", label: "Date of Birth" },
  { key: "gender", label: "Gender" },
  { key: "academicFee", label: "Academic Fee" },
  { key: "paidAmount", label: "Fee Paid" },
  { key: "outstandingAmount", label: "Outstanding Balance" },
  { key: "receiptNumber", label: "Receipt No" },
  { key: "paymentMode", label: "Payment Mode" },
  { key: "refDate", label: "Ref Date" },
  { key: "referenceNo", label: "Reference No" },
  { key: "vendorName", label: "Vendor Name" },
  { key: "expenseReferenceNumber", label: "Expense Reference Number" },
  { key: "expenseAmount", label: "Expense Amount" },
  { key: "expenseDate", label: "Expense Date" },
];

const HEADER_ALIASES: Record<FeeImportTargetField, string[]> = {
  fullName: ["fullname", "studentname", "name", "column1"],
  admissionNumber: ["admissionnumber", "admissionsatsnumber", "admission", "sats", "satsnumber", "admno", "admissionno"],
  rollNumber: ["rollnumber", "rollno", "roll"],
  studentUniqueId: ["studentuniqueid", "uniqueid", "studentid"],
  phone: ["phone", "mobile", "mobileno", "contact", "phonenumber"],
  email: ["email", "studentemail", "emailaddress"],
  dateOfBirth: ["dateofbirth", "dob", "registereddateofbirth", "birthdate"],
  gender: ["gender", "sex"],
  academicFee: ["academicfee", "totalamount", "fee", "invoiceamount"],
  paidAmount: ["feepaid", "paidamount", "amountpaid", "amount"],
  outstandingAmount: ["balance", "outstanding", "outstandingbalance", "outstandingfee", "balancedue"],
  receiptNumber: ["receiptno", "receiptnumber", "receipt"],
  paymentMode: ["paymentmode", "mode", "paymentmethod"],
  refDate: ["refdate", "referencedate", "paymentdate", "date"],
  referenceNo: ["referenceno", "referencenumber", "transactionid", "transactionref"],
  vendorName: ["vendorname", "vendor"],
  expenseReferenceNumber: ["referencenumber", "expensereferencenumber"],
  expenseAmount: ["amount", "expenseamount"],
  expenseDate: ["date", "expensedate"],
};

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function extractExcelCellValue(cellValue: ExcelJS.CellValue): string {
  if (cellValue === null || cellValue === undefined) return "";
  if (cellValue instanceof Date) return cellValue.toISOString().slice(0, 10);
  if (typeof cellValue === "object") {
    if ("result" in cellValue && cellValue.result !== undefined && cellValue.result !== null) {
      return String(cellValue.result).trim();
    }
    if ("text" in cellValue && typeof cellValue.text === "string") return cellValue.text.trim();
    if ("richText" in cellValue && Array.isArray(cellValue.richText)) {
      return cellValue.richText.map((rt: any) => rt.text).join("").trim();
    }
    return "";
  }
  return String(cellValue).trim();
}

export function detectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedToRaw = new Map<string, string>();
  for (const h of headers) {
    const norm = normalizeHeader(h);
    if (norm && !normalizedToRaw.has(norm)) normalizedToRaw.set(norm, h);
  }
  for (const field of IMPORT_TARGET_FIELDS) {
    for (const alias of HEADER_ALIASES[field.key]) {
      const match = normalizedToRaw.get(normalizeHeader(alias));
      if (match) {
        mapping[field.key] = match;
        break;
      }
    }
  }
  return mapping;
}

export function parseSheet(workbook: ExcelJS.Workbook, config: SheetImportConfig): ParsedSheet {
  const sheet = workbook.getWorksheet(config.sheetName);
  if (!sheet) throw new Error(`Worksheet '${config.sheetName}' not found.`);
  const headerRow = sheet.getRow(config.headerRowNumber);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell: ExcelJS.Cell, colNumber: number) => {
    const text = extractExcelCellValue(cell.value);
    if (text) headers[colNumber - 1] = text;
  });
  const rows: RawSheetRow[] = [];
  for (let r = config.headerRowNumber + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values: Record<string, string> = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      const val = extractExcelCellValue(row.getCell(c + 1).value);
      if (val) hasValue = true;
      values[header] = val;
    }
    if (hasValue) {
      rows.push({ rowNumber: r, values });
      if (rows.length > MAX_IMPORT_ROWS) {
        throw new Error(`Sheet '${config.sheetName}' exceeds the ${MAX_IMPORT_ROWS.toLocaleString()} row limit.`);
      }
    }
  }
  return { sheetName: config.sheetName, headers, rows };
}

export function parseWorkbookBuffer(buffer: Buffer): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  // load is synchronous when given a Buffer in exceljs; wrap for API symmetry
  workbook.xlsx.load(buffer as any);
  return workbook;
}

export async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  return workbook;
}

const MISSING_PLACEHOLDER_TOKENS = new Set([
  "na",
  "n/a",
  "to be updated",
  "to_be_updated",
  "tbd",
  "none",
  "null",
  "nil",
  "-",
  "--",
  "not available",
]);

export function normalizeImportCellValue(value: unknown): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  return MISSING_PLACEHOLDER_TOKENS.has(trimmed.toLowerCase()) ? "" : trimmed;
}

function toNumber(value: string): number | null {
  return parseImportedFeeAmount(value);
}

export function applyColumnMapping(rows: RawSheetRow[], mapping: ColumnMapping): MappedFeeRow[] {
  return rows.map((row) => {
    const get = (field: FeeImportTargetField): string => {
      const col = mapping[field];
      if (!col) return "";
      return normalizeImportCellValue(row.values[col]);
    };
    return {
      rowNumber: row.rowNumber,
      fullName: get("fullName"),
      admissionNumber: get("admissionNumber"),
      rollNumber: get("rollNumber"),
      studentUniqueId: get("studentUniqueId"),
      phone: get("phone"),
      email: get("email"),
      dateOfBirth: get("dateOfBirth"),
      gender: get("gender"),
      academicFee: toNumber(get("academicFee")),
      paidAmount: toNumber(get("paidAmount")),
      outstandingAmount: toNumber(get("outstandingAmount")),
      receiptNumber: get("receiptNumber"),
      paymentMode: get("paymentMode"),
      refDate: get("refDate"),
      referenceNo: get("referenceNo"),
      vendorName: get("vendorName"),
      expenseReferenceNumber: get("expenseReferenceNumber"),
      expenseAmount: toNumber(get("expenseAmount")),
      expenseDate: get("expenseDate"),
    };
  });
}

export interface ParsedImportFile {
  sheets: ParsedSheet[];
  sheetConfigs: SheetImportConfig[];
}

export async function parseImportFileBuffer(buffer: Buffer): Promise<ParsedImportFile> {
  const workbook = await loadWorkbook(buffer);
  const sheetConfigs = getSheetConfigs();
  const sheets: ParsedSheet[] = [];

  for (const config of sheetConfigs) {
    const sheet = workbook.getWorksheet(config.sheetName);
    if (!sheet) continue;
    const parsed = parseSheet(workbook, config);
    sheets.push(parsed);
  }

  return { sheets, sheetConfigs };
}