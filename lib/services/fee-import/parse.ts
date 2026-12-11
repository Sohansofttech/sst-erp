import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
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
  { key: "year", label: "Year" },
  { key: "program", label: "Program / Fee Head" },
  { key: "amountInWords", label: "Amount In Words" },
  { key: "gatewaySource", label: "Gateway / Source" },
  { key: "createdBy", label: "Created By" },
  { key: "smsSent", label: "SMS Sent / Receipt Link" },
  { key: "receiptLink2", label: "Secondary Receipt Link" },
  { key: "gatewayPaymentId", label: "Gateway Payment ID" },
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
  referenceNo: ["referenceno", "refrenceno", "referencenumber", "utr", "transactionid", "transactionref"],
  year: ["year", "academicyear", "classyear"],
  program: ["program", "feehead", "feeheads", "particulars", "feetype"],
  amountInWords: ["amountinwords", "inwords"],
  gatewaySource: ["column1", "gateway", "gatewaysource", "source"],
  createdBy: ["createdby", "collectedby", "cashier"],
  smsSent: ["smssent", "receiptlink", "receiptpdf"],
  receiptLink2: ["column13", "receiptlink2", "secondaryreceiptlink"],
  gatewayPaymentId: ["column14", "gatewaypaymentid", "paymentid", "razorpaypaymentid"],
  vendorName: ["vendorname", "vendor"],
  expenseReferenceNumber: ["referencenumber", "expensereferencenumber"],
  expenseAmount: ["amount", "expenseamount"],
  expenseDate: ["date", "expensedate"],
};

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function extractExcelCellValue(cellValue: ExcelJS.CellValue): string {
  if (cellValue === null || cellValue === undefined) return "";
  if (cellValue instanceof Date) {
    const yyyy = cellValue.getUTCFullYear();
    const mm = String(cellValue.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(cellValue.getUTCDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  if (typeof cellValue === "object") {
    if ("hyperlink" in cellValue && typeof cellValue.hyperlink === "string") {
      const textVal = "text" in cellValue && typeof cellValue.text === "string" ? cellValue.text.trim() : "";
      if (textVal && /^https?:\/\//i.test(textVal)) return textVal;
      return cellValue.hyperlink.trim() || textVal;
    }
    if ("result" in cellValue && cellValue.result !== undefined && cellValue.result !== null) {
      if (cellValue.result instanceof Date) {
        const yyyy = cellValue.result.getUTCFullYear();
        const mm = String(cellValue.result.getUTCMonth() + 1).padStart(2, "0");
        const dd = String(cellValue.result.getUTCDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
      }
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

export function mergeColumnMapping(headers: string[], configMapping: ColumnMapping): ColumnMapping {
  const detected = detectColumnMapping(headers);
  const rawLowerToActual = new Map<string, string>();
  for (const h of headers) {
    if (h) rawLowerToActual.set(h.trim().toLowerCase(), h);
  }
  const merged: ColumnMapping = { ...detected };
  for (const [field, configuredHeader] of Object.entries(configMapping)) {
    if (!configuredHeader) continue;
    const match = rawLowerToActual.get(configuredHeader.trim().toLowerCase());
    if (match) merged[field] = match;
  }
  return merged;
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
  const maxCol = Math.max(headerRow.cellCount || 0, sheet.columnCount || 0);
  const headers: string[] = [];
  for (let c = 1; c <= maxCol; c++) {
    const text = extractExcelCellValue(headerRow.getCell(c).value);
    headers[c - 1] = text || `Column ${c}`;
  }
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
  try {
    await workbook.xlsx.load(buffer as any);
    return workbook;
  } catch (xlsxErr) {
    // Support legacy BIFF8 .xls workbooks via SheetJS fallback.
    try {
      const xlsWb = XLSX.read(buffer, { type: "buffer", cellDates: true, cellNF: true });
      if (!xlsWb.SheetNames.length) throw xlsxErr;
      const converted = new ExcelJS.Workbook();
      for (const sheetName of xlsWb.SheetNames) {
        const ws = xlsWb.Sheets[sheetName];
        if (!ws) continue;
        const target = converted.addWorksheet(sheetName);
        const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(ws, {
          header: 1,
          defval: "",
          raw: false,
          blankrows: true,
        });
        for (const row of matrix) {
          target.addRow(row.map((cell) => (cell === null || cell === undefined ? "" : cell)));
        }
      }
      return converted;
    } catch {
      throw xlsxErr;
    }
  }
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
      year: get("year"),
      program: get("program"),
      amountInWords: get("amountInWords"),
      gatewaySource: get("gatewaySource"),
      createdBy: get("createdBy"),
      smsSent: get("smsSent"),
      receiptLink2: get("receiptLink2"),
      gatewayPaymentId: get("gatewayPaymentId"),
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