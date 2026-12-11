import crypto from "crypto";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import db from "@/lib/db";
import { MAX_IMPORT_FILE_BYTES, MAX_IMPORT_ROWS } from "@/lib/constants/student-import";
import { recordAuditLog } from "./institution-admin.service";
import { parseImportedFeeAmount, reconcileImportedFee, type FeeReconciliation } from "./fee-import/reconcile";
import { studentNamePhoneKey } from "./student-import-identity";

export { MAX_IMPORT_FILE_BYTES, MAX_IMPORT_ROWS } from "@/lib/constants/student-import";
export const IMPORT_BATCH_SIZE = 75;
const MAX_WORKSHEET_CELLS = 2_000_000;

export const ALLOWED_IMPORT_EXTENSIONS = [".csv", ".xlsx", ".xls"] as const;
export const BLOCKED_MACRO_EXTENSIONS = [".xlsm", ".xlsb", ".xltm", ".xla", ".xlam"] as const;

export const IMPORT_TARGET_FIELDS = [
  { key: "fullName", label: "Full Name", required: true },
  { key: "rollNumber", label: "Roll Number", required: true },
  { key: "admissionNumber", label: "Admission Number", required: true },
  { key: "email", label: "Email", required: false },
  { key: "phone", label: "Phone", required: false },
  { key: "gender", label: "Gender", required: false },
  { key: "dateOfBirth", label: "Date of Birth (YYYY-MM-DD)", required: false },
  { key: "academicYear", label: "Academic Year", required: false },
  { key: "courseCode", label: "Course Code / Name", required: false },
  { key: "department", label: "Department Code / Name", required: false },
  { key: "semester", label: "Semester", required: false },
  { key: "section", label: "Section", required: false },
  { key: "batch", label: "Batch", required: false },
  { key: "satsNumber", label: "SATS Number", required: false },
  { key: "className", label: "Class / PUC / Standard", required: false },
  { key: "addressLine", label: "Address", required: false },
  { key: "city", label: "City", required: false },
  { key: "state", label: "State", required: false },
  { key: "postalCode", label: "Postal Code", required: false },
  { key: "feeTotal", label: "Total Fee", required: false },
  { key: "feePaid", label: "Historical Fee Paid", required: false },
  { key: "feeBalance", label: "Supplied Fee Balance", required: false },
] as const;

export type ImportTargetField = (typeof IMPORT_TARGET_FIELDS)[number]["key"];
export type ImportRowAction = "CREATE" | "UPDATE" | "SKIP";

export interface ParsedSpreadsheetResult {
  fileType: "CSV" | "XLSX" | "XLS";
  headers: string[];
  rows: Record<string, string>[];
  suggestedMapping: Partial<Record<ImportTargetField, string>>;
  worksheetCount: number;
  worksheetNames: string[];
  worksheetSummaries: WorksheetSummary[];
}

export interface WorksheetSummary {
  name: string;
  purpose: "STUDENT_ROSTER" | "RECEIPTS" | "EXPENSES" | "SUMMARY" | "SMS_LOG" | "PAYMENTS" | "ACADEMIC_YEARS" | "SYSTEM_LOG" | "SMS_CREDITS" | "OTHER";
  totalRows: number;
  studentRecords: number;
  nonStudentRecords: number;
  reason: string;
}

export interface MappedStudentRow {
  rowNumber: number;
  sourceSheet?: string;
  sourceRow?: number;
  fullName: string;
  rollNumber: string;
  admissionNumber: string;
  email?: string;
  phone?: string;
  gender?: string;
  dateOfBirth?: string;
  academicYear?: string;
  courseCode?: string;
  department?: string;
  semester?: string;
  section?: string;
  batch?: string;
  satsNumber?: string;
  className?: string;
  addressLine?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  feeTotal?: string;
  feePaid?: string;
  feeBalance?: string;
  action?: ImportRowAction;
}

export interface ExistingStudentMatch {
  id: string;
  fullName: string;
  rollNumber: string;
  admissionNumber: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  batch: string | null;
  academicYearId: string | null;
  courseId: string | null;
  departmentId: string | null;
  semester: number;
  section: string;
  status: string;
  hasUserAccount: boolean;
  matchedBy: "ROLL_AND_ADMISSION" | "ROLL_NUMBER" | "ADMISSION_NUMBER";
  changedFields: string[];
}

export interface RowValidationResult {
  rowNumber: number;
  status: "VALID" | "DUPLICATE_IN_FILE" | "EXISTING_STUDENT" | "ERROR";
  errors: string[];
  data: MappedStudentRow;
  resolvedAcademicYearId?: string | null;
  resolvedAcademicYearName?: string | null;
  resolvedCourseId?: string | null;
  resolvedCourseCode?: string | null;
  resolvedDepartmentId?: string | null;
  resolvedDepartmentName?: string | null;
  existingStudent?: ExistingStudentMatch | null;
  recommendedAction?: ImportRowAction;
  feeReconciliation?: FeeReconciliation;
}

export interface ImportErrorEntry {
  rowNumber: number;
  rollNumber: string;
  admissionNumber: string;
  error: string;
}

const HEADER_ALIASES: Record<ImportTargetField, string[]> = {
  fullName: ["fullname", "full_name", "name", "studentname", "student_name", "student", "learnername", "learner_name", "column1"],
  rollNumber: ["rollnumber", "roll_number", "rollno", "roll_no", "roll", "registernumber", "register_no", "register", "registerno", "universityrollno"],
  admissionNumber: ["admissionnumber", "admission_number", "admissionno", "admission_no", "admno", "admission", "studentadmissionnumber", "student_admission_no", "admissionsatsnumber"],
  email: ["email", "emailaddress", "email_address", "studentemail"],
  phone: ["phone", "phonenumber", "phone_number", "mobile", "mobileno", "mobilenumber", "contact"],
  gender: ["gender", "sex"],
  dateOfBirth: ["dateofbirth", "date_of_birth", "dob", "birthdate", "registereddatofbirth", "registereddateofbirth"],
  academicYear: ["academicyear", "academic_year", "academicyearid", "ay", "year"],
  courseCode: ["coursecode", "course_code", "course", "program", "courseid", "enrolledcoursecode", "stream"],
  department: ["department", "departmentcode", "department_code", "dept", "deptcode", "departmentname", "department_name"],
  semester: ["semester", "sem", "currentsemester"],
  section: ["section", "sec", "currentsection"],
  batch: ["batch", "cohort"],
  addressLine: ["addressline", "address_line", "address"],
  city: ["city"],
  state: ["state"],
  postalCode: ["postalcode", "postal_code", "pincode", "zip"],
  satsNumber: ["satsnumber", "sats_no", "satsno", "sats", "satsid", "satssnumber", "admissionsatsnumber"],
  className: ["class", "standard", "grade", "pucc", "puc", "1stpuc", "2ndpuc", "classname", "courseclass"],
  feeTotal: ["academicfee", "totalfee", "totalfees", "totalamount", "feeamount", "invoiceamount"],
  feePaid: ["feepaid", "paidamount", "amountpaid", "totalpaid", "feescollected"],
  feeBalance: ["balance", "balancedue", "outstanding", "outstandingbalance", "outstandingfee"],
};

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function createImportValidationError(message: string): Error {
  const err = new Error(message);
  err.name = "ValidationError";
  return err;
}

export function detectColumnMapping(headers: string[]): Partial<Record<ImportTargetField, string>> {
  const mapping: Partial<Record<ImportTargetField, string>> = {};
  const normalizedToRaw = new Map<string, string>();
  for (const h of headers) {
    const norm = normalizeHeader(h);
    if (norm && !normalizedToRaw.has(norm)) {
      normalizedToRaw.set(norm, h);
    }
  }

  for (const field of IMPORT_TARGET_FIELDS) {
    const aliases = HEADER_ALIASES[field.key];
    for (const alias of aliases) {
      const normAlias = normalizeHeader(alias);
      const match = normalizedToRaw.get(normAlias);
      if (match) {
        mapping[field.key] = match;
        break;
      }
    }
  }

  return mapping;
}

export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        currentRow.push(currentField.trim());
        currentField = "";
      } else if (ch === "\r" && next === "\n") {
        currentRow.push(currentField.trim());
        if (currentRow.some((c) => c.length > 0)) records.push(currentRow);
        currentRow = [];
        currentField = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        currentRow.push(currentField.trim());
        if (currentRow.some((c) => c.length > 0)) records.push(currentRow);
        currentRow = [];
        currentField = "";
      } else {
        currentField += ch;
      }
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((c) => c.length > 0)) {
    records.push(currentRow);
  }

  if (records.length === 0) {
    throw createImportValidationError("Uploaded CSV file is empty.");
  }

  const headers = records[0].map((h, idx) => h || `Column_${idx + 1}`);
  const dataRows = records.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw createImportValidationError(`File exceeds maximum supported limit of ${MAX_IMPORT_ROWS.toLocaleString()} rows.`);
  }

  const rows = dataRows.map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      obj[header] = (cols[idx] ?? "").trim();
    });
    return obj;
  });

  return { headers, rows };
}

export async function parseImportFileBuffer(
  fileName: string,
  mimeType: string,
  buffer: Buffer
): Promise<ParsedSpreadsheetResult> {
  const lowerName = (fileName || "").trim().toLowerCase();

  if (BLOCKED_MACRO_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    throw createImportValidationError("Macro-enabled Excel formats (.xlsm, .xlsb, .xltm, .xla, .xlam) are not permitted.");
  }

  const isCsv = lowerName.endsWith(".csv");
  const isXlsx = lowerName.endsWith(".xlsx");
  const isXls = lowerName.endsWith(".xls");
  if (!isCsv && !isXlsx && !isXls) {
    throw createImportValidationError("Unsupported file extension. Only .csv, .xlsx and .xls files are accepted.");
  }

  if (buffer.byteLength === 0) {
    throw createImportValidationError("Uploaded file is empty.");
  }
  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw createImportValidationError(`File size exceeds the ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB limit.`);
  }

  const allowedMimes = new Set([
    "",
    "text/csv",
    "application/csv",
    "text/plain",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
  ]);
  if (mimeType && !allowedMimes.has(mimeType.toLowerCase())) {
    throw createImportValidationError(`Unsupported MIME type: ${mimeType}`);
  }

  if (isCsv) {
    const { headers, rows } = parseCsvText(buffer.toString("utf8"));
    return {
      fileType: "CSV",
      headers,
      rows,
      suggestedMapping: detectColumnMapping(headers),
      worksheetCount: 1,
      worksheetNames: ["CSV"],
      worksheetSummaries: [{
        name: "CSV",
        purpose: "STUDENT_ROSTER",
        totalRows: rows.length,
        studentRecords: rows.length,
        nonStudentRecords: 0,
        reason: "CSV rows processed as a student roster.",
      }],
    };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: true,
      cellNF: true,
      sheetStubs: false,
    });
  } catch (error) {
    throw createImportValidationError(`Could not read the Excel workbook: ${error instanceof Error ? error.message : "Invalid workbook."}`);
  }

  if (!workbook.SheetNames.length) {
    throw createImportValidationError("Uploaded Excel workbook has no worksheets.");
  }

  const rows: Record<string, string>[] = [];
  const worksheetSummaries: WorksheetSummary[] = [];
  let sequentialRowNumber = 2;

  const classifyWorksheet = (name: string): WorksheetSummary["purpose"] => {
    const n = normalizeHeader(name);
    if ((n.includes("fee") && n.includes("class")) || n.includes("classxi") || n.includes("classxii")) return "STUDENT_ROSTER";
    if (n.includes("student") || n.includes("roster")) return "STUDENT_ROSTER";
    if (n.includes("receipt") || n.includes("receipts")) return "RECEIPTS";
    if (n.includes("expense")) return "EXPENSES";
    if (n === "total" || n.includes("summary") || n.includes("consolidated")) return "SUMMARY";
    if (n.includes("smslog") || n.includes("sms_log")) return "SMS_LOG";
    if (n.includes("payment") || n.includes("zoho")) return "PAYMENTS";
    if (n.includes("academicyear") || n.includes("academic_year")) return "ACADEMIC_YEARS";
    if (n.includes("systemlog") || n.includes("log")) return "SYSTEM_LOG";
    if (n.includes("smscredit")) return "SMS_CREDITS";
    return "OTHER";
  };

  for (const worksheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[worksheetName];
    if (!worksheet) continue;
    const sheetRange = worksheet["!ref"] ? XLSX.utils.decode_range(worksheet["!ref"]) : null;
    if (sheetRange) {
      if ((sheetRange.e.r + 1) * (sheetRange.e.c + 1) > MAX_WORKSHEET_CELLS) {
        throw createImportValidationError(
          `Worksheet '${worksheetName}' exceeds the supported range of ${MAX_WORKSHEET_CELLS.toLocaleString()} cells.`
        );
      }
      sheetRange.s.r = 0;
      sheetRange.s.c = 0;
    }
    const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(
      worksheet,
      { header: 1, defval: "", raw: false, blankrows: true, ...(sheetRange ? { range: sheetRange } : {}) }
    );
    const sourceRowHasValues = matrix.map((values) =>
      values.some((value) => normalizeImportCellValue(value).length > 0)
    );
    for (const merge of worksheet["!merges"] || []) {
      const top = matrix[merge.s.r]?.[merge.s.c];
      if (top === undefined || top === null || String(top).trim() === "") continue;
      for (let rr = merge.s.r; rr <= merge.e.r; rr++) {
        if (!matrix[rr]) matrix[rr] = [];
        for (let cc = merge.s.c; cc <= merge.e.c; cc++) {
          if (String(matrix[rr][cc] ?? "").trim() === "") matrix[rr][cc] = top;
        }
      }
    }
    if (matrix.length === 0) {
      worksheetSummaries.push({
        name: worksheetName,
        purpose: classifyWorksheet(worksheetName),
        totalRows: 0,
        studentRecords: 0,
        nonStudentRecords: 0,
        reason: "Worksheet is empty.",
      });
      continue;
    }

    let purpose = classifyWorksheet(worksheetName);
    if (purpose === "OTHER") {
      let fallbackHeaderScore = 0;
      let hasReceiptHeader = false;
      let examinedRows = 0;
      for (let r = 0; r < matrix.length && examinedRows < 50; r++) {
        if (!sourceRowHasValues[r]) continue;
        examinedRows++;
        const normalized = matrix[r].map((value) => normalizeHeader(String(value ?? "")));
        if (normalized.some((h) => h.includes("studentname") || h === "name" || h === "fullname")) fallbackHeaderScore += 4;
        if (normalized.some((h) => h.includes("admission") || h.includes("sats"))) fallbackHeaderScore += 3;
        if (normalized.some((h) => h.includes("roll") || h.includes("register"))) fallbackHeaderScore += 2;
        if (
          normalized.some((h) => h === "receiptno" || h === "receiptnumber") &&
          normalized.some((h) => h === "amount" || h === "paidamount") &&
          normalized.some((h) => h.includes("studentname") || h === "fullname")
        ) {
          hasReceiptHeader = true;
        }
      }
      if (hasReceiptHeader) purpose = "RECEIPTS";
      else if (fallbackHeaderScore >= 5) purpose = "STUDENT_ROSTER";
    }
    if (purpose !== "STUDENT_ROSTER") {
      // Exclude the header row (first non-empty row) from inspected data count.
      let headerIdx = -1;
      let nonStudentCount = 0;
      for (let r = 0; r < matrix.length; r++) {
        const hasRowValues = matrix[r].some((value) => normalizeImportCellValue(value).length > 0);
        if (!hasRowValues) continue;
        if (headerIdx === -1) {
          headerIdx = r;
          continue;
        }
        nonStudentCount++;
      }
      const exclusionReasons: Record<WorksheetSummary["purpose"], string> = {
        STUDENT_ROSTER: "Student roster.",
        RECEIPTS: "Receipt/payment records are excluded from student creation.",
        EXPENSES: "Expense records are excluded from student creation.",
        SUMMARY: "Summary rows are excluded from student creation.",
        SMS_LOG: "SMS log records are excluded from student creation.",
        PAYMENTS: "Payment transactions are excluded from student creation.",
        ACADEMIC_YEARS: "Academic-year configuration rows are excluded from student creation.",
        SYSTEM_LOG: "System log entries are excluded from student creation.",
        SMS_CREDITS: "SMS billing/credit rows are excluded from student creation.",
        OTHER: "Worksheet did not contain a recognized student roster header.",
      };
      worksheetSummaries.push({
        name: worksheetName,
        purpose,
        totalRows: nonStudentCount,
        studentRecords: 0,
        nonStudentRecords: nonStudentCount,
        reason: exclusionReasons[purpose],
      });
      continue;
    }

    let headerRowIndex = -1;
    let headers: string[] = [];
    let bestScore = -1;
    const headerAliases = Object.values(HEADER_ALIASES).flat().map(normalizeHeader);
    let examinedRows = 0;
    for (let r = 0; r < matrix.length && examinedRows < 50; r++) {
      if (!sourceRowHasValues[r]) continue;
      examinedRows++;
      const candidate = matrix[r].map((v) => String(v ?? "").trim());
      const normalized = candidate.map(normalizeHeader);
      let score = 0;
      for (const header of normalized) {
        if (headerAliases.includes(header)) score += 3;
      }
      if (normalized.some((h) => h.includes("studentname") || h === "name" || h === "fullname")) score += 3;
      if (normalized.some((h) => h.includes("admission") || h.includes("sats"))) score += 3;
      if (normalized.some((h) => h.includes("roll") || h.includes("register"))) score += 2;
      if (normalized.some((h) => h.includes("fee") || h.includes("paid") || h.includes("balance"))) score += 1;
      if (score > bestScore) {
        bestScore = score;
        headerRowIndex = r;
        headers = candidate.map((h, idx) => h || `Column_${idx + 1}`);
      }
    }
    if (headerRowIndex < 0 || bestScore < 4) {
      worksheetSummaries.push({
        name: worksheetName,
        purpose,
        totalRows: matrix.length,
        studentRecords: 0,
        nonStudentRecords: matrix.filter((values) => values.some((value) => normalizeImportCellValue(value))).length,
        reason: "No reliable student header row was found.",
      });
      continue;
    }

    const uniqueHeaders = headers.map((header, idx) => {
      const base = header || `Column_${idx + 1}`;
      let unique = base;
      let suffix = 2;
      const seen = new Set(headers.slice(0, idx));
      while (seen.has(unique)) unique = `${base}_${suffix++}`;
      return unique;
    });
    let studentRecordCount = 0;
    let nonStudentRecordCount = 0;
    for (let r = headerRowIndex + 1; r < matrix.length; r++) {
      if (!sourceRowHasValues[r]) continue;
      const obj: Record<string, string> = {};
      let hasValue = false;
      const values = matrix[r];
      for (let c = 0; c < uniqueHeaders.length; c++) {
        const val = normalizeImportCellValue(values[c]);
        if (val) hasValue = true;
        obj[uniqueHeaders[c]] = val;
      }
      if (!hasValue) continue;
      const summaryRow = values.map((value) => normalizeHeader(String(value ?? ""))).join(" ");
      if (/^(total|grandtotal|subtotal|summary)/.test(summaryRow.replace(/\s/g, ""))) {
        nonStudentRecordCount++;
        continue;
      }
      obj.__sourceSheet = worksheetName;
      obj.__sourceRow = String(r + 1);
      obj.__rowNumber = String(sequentialRowNumber++);
      rows.push(obj);
      studentRecordCount++;
      if (rows.length > MAX_IMPORT_ROWS) {
        throw createImportValidationError(`Workbook exceeds maximum supported limit of ${MAX_IMPORT_ROWS.toLocaleString()} rows.`);
      }
    }
    worksheetSummaries.push({
      name: worksheetName,
      purpose,
      totalRows: matrix.length - headerRowIndex - 1,
      studentRecords: studentRecordCount,
      nonStudentRecords: nonStudentRecordCount,
      reason: `${studentRecordCount} candidate student rows found in ${worksheetName}.`,
    });
  }

  const normalizedHeaders = Array.from(new Set(rows.flatMap((row) =>
    Object.keys(row).filter((key) => !key.startsWith("__"))
  )));
  const suggestedMapping = detectColumnMapping(normalizedHeaders);

  return {
    fileType: isXls ? "XLS" : "XLSX",
    headers: normalizedHeaders,
    rows,
    suggestedMapping,
    worksheetCount: workbook.SheetNames.length,
    worksheetNames: workbook.SheetNames,
    worksheetSummaries,
  };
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

/**
 * Normalizes explicit missing-value placeholders (`TO BE UPDATED`, `NA`, blanks, dashes)
 * into an empty string without inventing data.
 */
export function normalizeImportCellValue(value: unknown): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  return MISSING_PLACEHOLDER_TOKENS.has(trimmed.toLowerCase()) ? "" : trimmed;
}

export function normalizeMappedImportRows(rows: Record<string, unknown>[]): MappedStudentRow[] {
  return rows.map((raw, idx) => {
    const clean = (key: ImportTargetField): string => normalizeImportCellValue(raw[key]);
    const rowNum = Number(raw.rowNumber);
    const sourceRow = Number(raw.sourceRow);
    return {
      rowNumber: Number.isInteger(rowNum) && rowNum >= 2 ? rowNum : idx + 2,
      sourceSheet: typeof raw.sourceSheet === "string" ? raw.sourceSheet : undefined,
      sourceRow: Number.isInteger(sourceRow) && sourceRow >= 1 ? sourceRow : undefined,
      fullName: clean("fullName"),
      rollNumber: clean("rollNumber"),
      admissionNumber: clean("admissionNumber"),
      email: clean("email") || undefined,
      phone: clean("phone") || undefined,
      gender: clean("gender") || undefined,
      dateOfBirth: clean("dateOfBirth") || undefined,
      academicYear: clean("academicYear") || undefined,
      courseCode: clean("courseCode") || undefined,
      department: clean("department") || undefined,
      semester: clean("semester") || undefined,
      section: clean("section") || undefined,
      batch: clean("batch") || undefined,
      addressLine: clean("addressLine") || undefined,
      city: clean("city") || undefined,
      state: clean("state") || undefined,
      postalCode: clean("postalCode") || undefined,
      satsNumber: clean("satsNumber") || undefined,
      className: clean("className") || undefined,
      feeTotal: clean("feeTotal") || undefined,
      feePaid: clean("feePaid") || undefined,
      feeBalance: clean("feeBalance") || undefined,
    };
  });
}

export function applyColumnMapping(
  rawRows: Record<string, string>[],
  mapping: Partial<Record<ImportTargetField, string>>
): MappedStudentRow[] {
  return rawRows.map((raw, idx) => {
    const get = (field: ImportTargetField): string => {
      const colName = mapping[field];
      if (colName) {
        const exact = normalizeImportCellValue(raw[colName]);
        if (exact) return exact;
      }
      const aliases = HEADER_ALIASES[field].map(normalizeHeader);
      for (const [rawName, value] of Object.entries(raw)) {
        if (rawName.startsWith("__")) continue;
        if (aliases.includes(normalizeHeader(rawName))) {
          const resolved = normalizeImportCellValue(value);
          if (resolved) return resolved;
        }
      }
      return "";
    };
    const fullName = get("fullName");
    const satsNumber = get("satsNumber");
    const rollNumber = get("rollNumber");
    const admissionNumber = get("admissionNumber");
    const internalRowNumber = Number(raw.__rowNumber);
    return {
      rowNumber: Number.isInteger(internalRowNumber) && internalRowNumber >= 2 ? internalRowNumber : idx + 2,
      sourceSheet: raw.__sourceSheet || undefined,
      sourceRow: Number(raw.__sourceRow) > 0 ? Number(raw.__sourceRow) : undefined,
      fullName,
      rollNumber,
      admissionNumber,
      email: get("email") || undefined,
      phone: get("phone") || undefined,
      gender: get("gender") || undefined,
      dateOfBirth: get("dateOfBirth") || undefined,
      academicYear: get("academicYear") || undefined,
      courseCode: get("courseCode") || undefined,
      department: get("department") || undefined,
      semester: get("semester") || undefined,
      section: get("section") || undefined,
      batch: get("batch") || undefined,
      addressLine: get("addressLine") || undefined,
      city: get("city") || undefined,
      state: get("state") || undefined,
      postalCode: get("postalCode") || undefined,
      satsNumber: get("satsNumber") || undefined,
      className: get("className") || undefined,
      feeTotal: get("feeTotal") || undefined,
      feePaid: get("feePaid") || undefined,
      feeBalance: get("feeBalance") || undefined,
    };
  });
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+?[0-9\s\-()]{7,18}$/;

function isValidIsoOrParseableDate(value: string): boolean {
  const d = new Date(value);
  return !isNaN(d.getTime()) && d.getFullYear() >= 1950 && d.getFullYear() <= 2100;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeGender(value?: string): "MALE" | "FEMALE" | "OTHER" {
  const raw = (value || "MALE").trim().toUpperCase();
  if (raw === "M" || raw === "MALE") return "MALE";
  if (raw === "F" || raw === "FEMALE") return "FEMALE";
  return "OTHER";
}

function computeChangedProfileFields(
  row: MappedStudentRow,
  existing: {
    fullName: string | null;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    phone?: string | null;
    gender?: string | null;
    dateOfBirth?: Date | string | null;
    currentAcademicYearId?: string | null;
    currentCourseId?: string | null;
    currentDepartmentId?: string | null;
    currentSemester?: number | null;
    currentSection?: string | null;
    batch?: string | null;
    addressLine?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
  },
  resolved: {
    academicYearId: string | null;
    courseId: string | null;
    departmentId: string | null;
  }
): string[] {
  const changed: string[] = [];
  const existingFull = (existing.fullName || `${existing.firstName || ""} ${existing.lastName || ""}`).trim();
  if (row.fullName.trim() && row.fullName.trim() !== existingFull) changed.push("fullName");
  if (row.email && row.email.trim().toLowerCase() !== (existing.email || "").trim().toLowerCase()) changed.push("email");
  if (row.phone && row.phone.trim() !== (existing.phone || "").trim()) changed.push("phone");
  if (row.gender && normalizeGender(row.gender) !== String(existing.gender || "").toUpperCase()) changed.push("gender");
  if (row.dateOfBirth) {
    const incomingIso = new Date(row.dateOfBirth).toISOString().slice(0, 10);
    const currentIso = existing.dateOfBirth ? new Date(existing.dateOfBirth).toISOString().slice(0, 10) : "";
    if (incomingIso !== currentIso) changed.push("dateOfBirth");
  }
  if (row.academicYear && resolved.academicYearId !== (existing.currentAcademicYearId || null)) changed.push("academicYear");
  if (row.courseCode && resolved.courseId !== (existing.currentCourseId || null)) changed.push("courseCode");
  if (row.department && resolved.departmentId !== (existing.currentDepartmentId || null)) changed.push("department");
  if (row.semester && parseInt(row.semester, 10) !== existing.currentSemester) changed.push("semester");
  if (row.section && row.section.trim() !== (existing.currentSection || "")) changed.push("section");
  if (row.batch && row.batch.trim() !== (existing.batch || "").trim()) changed.push("batch");
  if (row.addressLine && row.addressLine.trim() !== (existing.addressLine || "").trim()) changed.push("addressLine");
  if (row.city && row.city.trim() !== (existing.city || "").trim()) changed.push("city");
  if (row.state && row.state.trim() !== (existing.state || "").trim()) changed.push("state");
  if (row.postalCode && row.postalCode.trim() !== (existing.postalCode || "").trim()) changed.push("postalCode");
  return changed;
}

export async function validateStudentImportRows(
  institutionId: string,
  mappedRows: MappedStudentRow[]
): Promise<{
  results: RowValidationResult[];
  summary: { total: number; valid: number; duplicatesInFile: number; existingStudents: number; errors: number };
}> {
  const candidateEmails = Array.from(
    new Set(
      mappedRows
        .map((r) => (r.email || "").trim().toLowerCase())
        .filter((e) => EMAIL_REGEX.test(e))
    )
  );
  const candidateRolls = Array.from(
    new Set(
      mappedRows
        .map((r) => (r.rollNumber || "").trim())
        .filter(Boolean)
        .flatMap((v) => [v, v.toUpperCase(), v.toLowerCase()])
    )
  );
  const candidateAdmissions = Array.from(
    new Set(
      mappedRows
        .map((r) => (r.admissionNumber || "").trim())
        .filter(Boolean)
        .flatMap((v) => [v, v.toUpperCase(), v.toLowerCase()])
    )
  );
  const candidateEmailVariants = Array.from(
    new Set(candidateEmails.flatMap((v) => [v, v.toUpperCase()]))
  );

  const studentBatchOrFilters: any[] = [];
  if (mappedRows.length <= 500 && !mappedRows.some((row) => studentNamePhoneKey(row.fullName, row.phone))) {
    if (candidateRolls.length > 0) studentBatchOrFilters.push({ rollNumber: { in: candidateRolls } });
    if (candidateAdmissions.length > 0) studentBatchOrFilters.push({ admissionNumber: { in: candidateAdmissions } });
    if (candidateEmailVariants.length > 0) studentBatchOrFilters.push({ email: { in: candidateEmailVariants } });
  }

  // Preload institution-scoped existing identifiers & academic references
  const [existingStudents, academicYears, courses, departments, sections, matchedUsers] = await Promise.all([
    db.student.findMany({
      where: {
        institutionId,
        ...(studentBatchOrFilters.length > 0 ? { OR: studentBatchOrFilters } : {}),
      },
      select: {
        id: true,
        userId: true,
        rollNumber: true,
        admissionNumber: true,
        fullName: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        gender: true,
        dateOfBirth: true,
        currentAcademicYearId: true,
        currentCourseId: true,
        currentDepartmentId: true,
        currentSemester: true,
        currentSection: true,
        batch: true,
        addressLine: true,
        city: true,
        state: true,
        postalCode: true,
        status: true,
      },
    }),
    db.academicYear.findMany({
      where: { institutionId },
      select: { id: true, name: true, isCurrent: true },
    }),
    db.course.findMany({
      where: { institutionId },
      select: { id: true, code: true, name: true, departmentId: true },
    }),
    typeof (db as any).department?.findMany === "function"
      ? (db as any).department.findMany({
          where: { institutionId },
          select: { id: true, code: true, name: true },
        })
      : Promise.resolve([]),
    typeof (db as any).section?.findMany === "function"
      ? (db as any).section.findMany({
          where: { institutionId },
          select: { id: true, batchName: true },
        })
      : Promise.resolve([]),
    candidateEmails.length > 0 && typeof (db as any).user?.findMany === "function"
      ? (db as any).user.findMany({
          where: { institutionId, email: { in: candidateEmails } },
          select: { id: true, email: true, institutionId: true, role: true },
        })
      : Promise.resolve([]),
  ]);

  const existingByRoll = new Map<string, (typeof existingStudents)[number]>();
  const existingByAdm = new Map<string, (typeof existingStudents)[number]>();
  const existingByEmail = new Map<string, (typeof existingStudents)[number]>();
  const existingByNamePhone = new Map<string, Set<string>>();
  for (const s of existingStudents) {
    const rn = (s.rollNumber || "").trim().toLowerCase();
    const an = (s.admissionNumber || "").trim().toLowerCase();
    const em = (s.email || "").trim().toLowerCase();
    if (rn) existingByRoll.set(rn, s);
    if (an) existingByAdm.set(an, s);
    if (em) existingByEmail.set(em, s);
    const identity = studentNamePhoneKey(s.fullName || `${s.firstName || ""} ${s.lastName || ""}`, s.phone);
    if (identity) {
      const ids = existingByNamePhone.get(identity) || new Set<string>();
      ids.add(s.id);
      existingByNamePhone.set(identity, ids);
    }
  }

  const userByEmail = new Map<string, { id: string; email: string; institutionId: string | null; role: string | null }>();
  for (const u of (matchedUsers || []) as Array<{ id: string; email: string; institutionId: string | null; role: string | null }>) {
    if (u.email) userByEmail.set(u.email.trim().toLowerCase(), u);
  }

  const ayMap = new Map<string, { id: string; name: string }>();
  const ayById = new Map<string, { id: string; name: string }>();
  let defaultAy: { id: string; name: string } | null = null;
  for (const ay of academicYears) {
    const entry = { id: ay.id, name: ay.name };
    ayMap.set(ay.id.toLowerCase(), entry);
    ayById.set(ay.id, entry);
    if (ay.name) ayMap.set(ay.name.trim().toLowerCase(), entry);
    if (ay.isCurrent && !defaultAy) defaultAy = entry;
  }
  if (!defaultAy && academicYears.length > 0) defaultAy = { id: academicYears[0].id, name: academicYears[0].name };

  const deptMap = new Map<string, { id: string; code: string; name: string }>();
  const deptById = new Map<string, { id: string; code: string; name: string }>();
  for (const d of (departments || []) as Array<{ id: string; code: string; name: string }>) {
    const entry = { id: d.id, code: d.code, name: d.name };
    deptMap.set(d.id.toLowerCase(), entry);
    deptById.set(d.id, entry);
    if (d.code) deptMap.set(d.code.trim().toLowerCase(), entry);
    if (d.name) deptMap.set(d.name.trim().toLowerCase(), entry);
  }

  const courseMap = new Map<string, { id: string; code: string; name: string; departmentId: string | null }>();
  for (const c of courses as Array<{ id: string; code: string; name: string; departmentId?: string | null }>) {
    const entry = { id: c.id, code: c.code, name: c.name, departmentId: c.departmentId ?? null };
    courseMap.set(c.id.toLowerCase(), entry);
    if (c.code) courseMap.set(c.code.trim().toLowerCase(), entry);
    if (c.name) courseMap.set(c.name.trim().toLowerCase(), entry);
  }

  const validSectionIds = new Set(
    ((sections || []) as Array<{ id: string; batchName?: string | null }>).map((s) => s.id.toLowerCase())
  );

  const seenRolls = new Set<string>();
  const seenAdms = new Set<string>();
  const seenEmails = new Set<string>();
  const seenNamePhones = new Set<string>();

  let valid = 0;
  let duplicatesInFile = 0;
  let existingCount = 0;
  let errorsCount = 0;

  const results: RowValidationResult[] = mappedRows.map((row) => {
    const errors: string[] = [];
    const hasFeeValues = Boolean(row.feeTotal || row.feePaid || row.feeBalance);
    const feeReconciliation = hasFeeValues ? reconcileImportedFee({
      totalAmount: parseImportedFeeAmount(row.feeTotal || ""),
      suppliedHistoricalPaid: parseImportedFeeAmount(row.feePaid || ""),
      suppliedBalance: parseImportedFeeAmount(row.feeBalance || ""),
    }) : undefined;
    if (feeReconciliation) {
      errors.push(...feeReconciliation.issues);
      errors.push("Fee import is not available yet; these amounts cannot be staged or approved safely.");
    }
    if (row.className) {
      errors.push("Class cannot yet be assigned by this spreadsheet import; review this record manually.");
    }
    if (row.satsNumber && row.satsNumber !== row.admissionNumber) {
      errors.push("A separate SATS number cannot yet be saved by this spreadsheet import; review this record manually.");
    }
    const rollNorm = row.rollNumber.trim().toLowerCase();
    const admNorm = row.admissionNumber.trim().toLowerCase();
    const emailNorm = (row.email || "").trim().toLowerCase();
    const namePhone = studentNamePhoneKey(row.fullName, row.phone);

    if (!row.fullName.trim()) errors.push("Full Name is required.");
    if (!rollNorm) errors.push("Roll Number is required.");
    if (!admNorm) errors.push("Admission Number is required.");

    if (emailNorm && !EMAIL_REGEX.test(emailNorm)) {
      errors.push(`Invalid email format: '${row.email}'.`);
    }
    if (row.phone && !PHONE_REGEX.test(row.phone.trim())) {
      errors.push(`Invalid phone number: '${row.phone}'.`);
    }
    if (row.dateOfBirth && !isValidIsoOrParseableDate(row.dateOfBirth.trim())) {
      errors.push(`Invalid dateOfBirth: '${row.dateOfBirth}'.`);
    }
    if (row.gender) {
      const g = row.gender.trim().toUpperCase();
      if (!["MALE", "FEMALE", "OTHER", "M", "F"].includes(g)) {
        errors.push(`Invalid gender '${row.gender}'. Allowed: MALE, FEMALE, OTHER.`);
      }
    }
    if (row.semester) {
      const sem = Number(row.semester);
      if (!Number.isInteger(sem) || sem < 1 || sem > 16) {
        errors.push(`Invalid semester '${row.semester}'. Must be integer 1–16.`);
      }
    }

    let resolvedAcademicYearId: string | null = defaultAy?.id ?? null;
    let resolvedAcademicYearName: string | null = defaultAy?.name ?? null;
    if (row.academicYear && row.academicYear.trim()) {
      const matchedAy = ayMap.get(row.academicYear.trim().toLowerCase());
      if (!matchedAy) {
        errors.push(`Academic Year '${row.academicYear}' not found for this institution.`);
      } else {
        resolvedAcademicYearId = matchedAy.id;
        resolvedAcademicYearName = matchedAy.name;
      }
    }

    let resolvedDepartmentId: string | null = null;
    let resolvedDepartmentName: string | null = null;
    if (row.department && row.department.trim()) {
      const matchedDept = deptMap.get(row.department.trim().toLowerCase());
      if (!matchedDept) {
        errors.push(`Department '${row.department}' not found for this institution.`);
      } else {
        resolvedDepartmentId = matchedDept.id;
        resolvedDepartmentName = matchedDept.name;
      }
    }

    let resolvedCourseId: string | null = null;
    let resolvedCourseCode: string | null = null;
    if (row.courseCode && row.courseCode.trim()) {
      const matchedCourse = courseMap.get(row.courseCode.trim().toLowerCase());
      if (!matchedCourse) {
        errors.push(`Course '${row.courseCode}' not found for this institution.`);
      } else {
        resolvedCourseId = matchedCourse.id;
        resolvedCourseCode = matchedCourse.code || matchedCourse.name;
        if (matchedCourse.departmentId) {
          if (resolvedDepartmentId && resolvedDepartmentId !== matchedCourse.departmentId) {
            errors.push(`Course '${row.courseCode}' does not belong to Department '${row.department}' in this institution.`);
          } else if (!resolvedDepartmentId) {
            resolvedDepartmentId = matchedCourse.departmentId;
            resolvedDepartmentName = deptById.get(matchedCourse.departmentId)?.name ?? null;
          }
        }
      }
    }

    if (row.batch && UUID_REGEX.test(row.batch.trim()) && !validSectionIds.has(row.batch.trim().toLowerCase())) {
      errors.push(`Batch identifier '${row.batch}' does not belong to this institution.`);
    }

    if (emailNorm) {
      const existingUser = userByEmail.get(emailNorm);
      if (existingUser) {
        if (existingUser.institutionId && existingUser.institutionId !== institutionId) {
          errors.push(`Email '${row.email}' is already registered under another institution.`);
        } else if (existingUser.role && existingUser.role !== "STUDENT") {
          errors.push(`Email '${row.email}' belongs to an existing '${existingUser.role}' account.`);
        }
      }
    }

    const rollMatch = rollNorm ? existingByRoll.get(rollNorm) : undefined;
    const admMatch = admNorm ? existingByAdm.get(admNorm) : undefined;
    if (rollMatch && admMatch && rollMatch.id !== admMatch.id) {
      errors.push("Roll Number and Admission Number match two different existing students in this institution.");
    }
    const matchedStudent = rollMatch || admMatch || null;
    const possibleMatches = namePhone ? existingByNamePhone.get(namePhone) : undefined;
    if (possibleMatches && [...possibleMatches].some((id) => id !== matchedStudent?.id)) {
      errors.push("A student with the same normalized name and phone already exists; review the identity before importing.");
    }

    if (emailNorm) {
      const emailOwnerStudent = existingByEmail.get(emailNorm);
      if (emailOwnerStudent && (!matchedStudent || emailOwnerStudent.id !== matchedStudent.id)) {
        errors.push(`Email '${row.email}' is already assigned to another student in this institution.`);
      }
    }

    let status: RowValidationResult["status"] = "VALID";
    let existingStudent: ExistingStudentMatch | null = null;
    let recommendedAction: ImportRowAction = row.action || "CREATE";

    if (errors.length > 0) {
      status = "ERROR";
      errorsCount++;
      recommendedAction = "SKIP";
    } else if (
      (rollNorm && seenRolls.has(rollNorm)) ||
      (admNorm && seenAdms.has(admNorm)) ||
      (emailNorm && seenEmails.has(emailNorm)) ||
      (namePhone && seenNamePhones.has(namePhone))
    ) {
      status = "DUPLICATE_IN_FILE";
      errors.push("Duplicate Roll Number, Admission Number, Email, or normalized name and phone within uploaded file.");
      duplicatesInFile++;
      recommendedAction = "SKIP";
    } else if (matchedStudent) {
      status = "EXISTING_STUDENT";
      const matchedBy: ExistingStudentMatch["matchedBy"] =
        rollMatch && admMatch
          ? "ROLL_AND_ADMISSION"
          : rollMatch
            ? "ROLL_NUMBER"
            : "ADMISSION_NUMBER";
      const changedFields = computeChangedProfileFields(row, matchedStudent, {
        academicYearId: resolvedAcademicYearId,
        courseId: resolvedCourseId,
        departmentId: resolvedDepartmentId,
      });
      existingStudent = {
        id: matchedStudent.id,
        fullName:
          (matchedStudent.fullName || `${matchedStudent.firstName || ""} ${matchedStudent.lastName || ""}`).trim(),
        rollNumber: matchedStudent.rollNumber,
        admissionNumber: matchedStudent.admissionNumber,
        email: matchedStudent.email ?? null,
        phone: matchedStudent.phone ?? null,
        gender: matchedStudent.gender ?? null,
        batch: matchedStudent.batch ?? null,
        academicYearId: matchedStudent.currentAcademicYearId ?? null,
        courseId: matchedStudent.currentCourseId ?? null,
        departmentId: matchedStudent.currentDepartmentId ?? null,
        semester: matchedStudent.currentSemester ?? 1,
        section: matchedStudent.currentSection ?? "A",
        status: matchedStudent.status ?? "ACTIVE",
        hasUserAccount: Boolean(matchedStudent.userId),
        matchedBy,
        changedFields,
      };
      recommendedAction = row.action === "UPDATE" ? "UPDATE" : "SKIP";
      errors.push(
        changedFields.length > 0
          ? `Existing student matched (${matchedStudent.rollNumber}). Select Update Profile or Skip.`
          : `Existing student matched (${matchedStudent.rollNumber}); no profile changes detected.`
      );
      existingCount++;
    } else {
      valid++;
      recommendedAction = row.action === "SKIP" ? "SKIP" : "CREATE";
    }

    if (rollNorm) seenRolls.add(rollNorm);
    if (admNorm) seenAdms.add(admNorm);
    if (emailNorm) seenEmails.add(emailNorm);
    if (namePhone) seenNamePhones.add(namePhone);

    return {
      rowNumber: row.rowNumber,
      status,
      errors,
      data: row,
      resolvedAcademicYearId,
      resolvedAcademicYearName,
      resolvedCourseId,
      resolvedCourseCode,
      resolvedDepartmentId,
      resolvedDepartmentName,
      existingStudent,
      recommendedAction,
      feeReconciliation,
    };
  });

  return {
    results,
    summary: {
      total: mappedRows.length,
      valid,
      duplicatesInFile,
      existingStudents: existingCount,
      errors: errorsCount,
    },
  };
}

export async function createImportJob(params: {
  institutionId: string;
  actorUserId: string;
  fileName: string;
  fileType: "CSV" | "XLSX" | "XLS";
  totalRows: number;
}) {
  const job = await db.studentImportJob.create({
    data: {
      institutionId: params.institutionId,
      actorUserId: params.actorUserId,
      fileName: params.fileName,
      fileType: params.fileType,
      status: "PROCESSING",
      totalRows: params.totalRows,
    },
  });

  await recordAuditLog(db, {
    institutionId: params.institutionId,
    actorUserId: params.actorUserId,
    action: "STUDENTS_BULK_IMPORT_STARTED",
    entityType: "STUDENT_IMPORT_JOB",
    entityId: job.id,
    newValuesJson: JSON.stringify({
      fileName: params.fileName,
      fileType: params.fileType,
      totalRows: params.totalRows,
    }),
  }).catch(() => {});

  return job;
}

/**
 * Inserts a batch of validated student rows inside one transaction.
 * Does NOT create User login accounts or send password/parent invitations.
 */
export async function processStudentImportBatch(params: {
  institutionId: string;
  jobId: string;
  rows: MappedStudentRow[];
}): Promise<{
  processed: number;
  succeeded: number;
  skipped: number;
  failed: number;
  errors: ImportErrorEntry[];
}> {
  const { institutionId, jobId, rows } = params;
  if (rows.length > 100) {
    throw new Error("Batch size cannot exceed 100 rows.");
  }

  const job = await db.studentImportJob.findFirst({
    where: { id: jobId, institutionId },
  });
  if (!job) {
    throw createImportValidationError("Import job not found for this institution.");
  }
  if (
    job.status === "COMPLETED" ||
    job.status === "PARTIAL" ||
    job.status === "FAILED" ||
    job.completedAt !== null
  ) {
    throw createImportValidationError(
      `Import job is already finalized (${job.status}) and cannot accept additional batches.`
    );
  }

  const validation = await validateStudentImportRows(institutionId, rows);
  let succeeded = 0;
  let skipped = 0;
  let failed = 0;
  const batchErrors: ImportErrorEntry[] = [];

  await db.$transaction(
    async (tx) => {
      // Acquire row-level lock on the job inside the same transaction so concurrent batches
      // serialize safely and cannot overwrite each other's errorReportJson or counters.
      const lockedRows = await tx.$queryRawUnsafe<Array<{
        status: string;
        errorReportJson: string | null;
        completedAt: Date | null;
      }>>(
        `SELECT id, status, "processedRows", "errorReportJson", "completedAt"
         FROM student_import_jobs
         WHERE id = $1::uuid AND "institutionId" = $2::uuid
         FOR UPDATE`,
        jobId,
        institutionId
      );
      const lockedJob = lockedRows[0];
      if (!lockedJob) {
        throw createImportValidationError("Import job not found for this institution.");
      }

      if (
        (lockedJob.status === "COMPLETED" ||
          lockedJob.status === "PARTIAL" ||
          lockedJob.status === "FAILED" ||
          lockedJob.completedAt !== null)
      ) {
        throw createImportValidationError(
          `Import job is already finalized (${lockedJob.status}) and cannot accept additional batches.`
        );
      }

      const existingStagedRowSet = new Set<number>();
      if (typeof (tx as any).studentImportRecord?.findMany === "function") {
        const rowNumbers = validation.results.map((item) => item.data.rowNumber);
        const existingStaged = await (tx as any).studentImportRecord.findMany({
          where: {
            institutionId,
            importJobId: job.id,
            ...(rowNumbers.length > 0 ? { rowNumber: { in: rowNumbers } } : {}),
          },
          select: { rowNumber: true },
        });
        for (const s of existingStaged || []) {
          if (typeof s?.rowNumber === "number") existingStagedRowSet.add(s.rowNumber);
        }
      }

      // Batch-preload existing students inside the transaction when tx.student.findMany is available
      const canBatchStudentLookup = typeof (tx as any).student?.findMany === "function";
      const txStudentsById = new Map<string, any>();
      const txStudentsByRollOrAdm = new Set<string>();
      if (canBatchStudentLookup) {
        const updateIds: string[] = [];
        const createRolls: string[] = [];
        const createAdms: string[] = [];
        for (const item of validation.results) {
          const r = item.data;
          const act: ImportRowAction = r.action || (item.status === "EXISTING_STUDENT" ? "SKIP" : "CREATE");
          if (act === "UPDATE" && item.status === "EXISTING_STUDENT" && item.existingStudent?.id) {
            updateIds.push(item.existingStudent.id);
          } else if (act === "CREATE" && item.status === "VALID") {
            const rn = r.rollNumber.trim();
            const an = r.admissionNumber.trim();
            if (rn) createRolls.push(rn, rn.toUpperCase(), rn.toLowerCase());
            if (an) createAdms.push(an, an.toUpperCase(), an.toLowerCase());
          }
        }
        const txOrFilters: any[] = [];
        if (updateIds.length > 0) txOrFilters.push({ id: { in: Array.from(new Set(updateIds)) } });
        if (createRolls.length > 0) txOrFilters.push({ rollNumber: { in: Array.from(new Set(createRolls)) } });
        if (createAdms.length > 0) txOrFilters.push({ admissionNumber: { in: Array.from(new Set(createAdms)) } });
        if (txOrFilters.length > 0) {
          const txFound = await (tx as any).student.findMany({
            where: { institutionId, OR: txOrFilters },
            select: {
              id: true,
              userId: true,
              rollNumber: true,
              admissionNumber: true,
              currentAcademicYearId: true,
              currentCourseId: true,
            },
          });
          for (const st of txFound || []) {
            txStudentsById.set(st.id, st);
            if (st.rollNumber) txStudentsByRollOrAdm.add(`r:${String(st.rollNumber).trim().toLowerCase()}`);
            if (st.admissionNumber) txStudentsByRollOrAdm.add(`a:${String(st.admissionNumber).trim().toLowerCase()}`);
          }
        }
      }

      const canBatchCreateImportRecords = typeof (tx as any).studentImportRecord?.createMany === "function";
      const stagedRecordsToCreate: any[] = [];

      for (const item of validation.results) {
        const r = item.data;
        const explicitAction: ImportRowAction =
          r.action || (item.status === "EXISTING_STUDENT" ? "SKIP" : "CREATE");

        if (explicitAction === "SKIP" || item.status === "DUPLICATE_IN_FILE") {
          skipped++;
          continue;
        }
        if (item.status === "ERROR") {
          failed++;
          batchErrors.push({
            rowNumber: r.rowNumber,
            rollNumber: r.rollNumber,
            admissionNumber: r.admissionNumber,
            error: item.errors.join(" "),
          });
          continue;
        }
        if (existingStagedRowSet.has(r.rowNumber)) {
          skipped++;
          continue;
        }

        const fullName = r.fullName.trim();
        const genderStr = normalizeGender(r.gender);
        const semesterInt = r.semester ? Math.max(1, Math.min(16, parseInt(r.semester, 10) || 1)) : 1;
        const sectionStr = (r.section || "A").trim() || "A";

        if (explicitAction === "UPDATE") {
          if (item.status !== "EXISTING_STUDENT" || !item.existingStudent?.id) {
            failed++;
            batchErrors.push({
              rowNumber: r.rowNumber,
              rollNumber: r.rollNumber,
              admissionNumber: r.admissionNumber,
              error: "Cannot update row because no matching student exists in this institution.",
            });
            continue;
          }

          // Re-verify existing student ownership inside transaction
          const targetStudent = canBatchStudentLookup
            ? txStudentsById.get(item.existingStudent.id) || null
            : await tx.student.findFirst({
                where: { id: item.existingStudent.id, institutionId },
                select: {
                  id: true,
                  userId: true,
                  rollNumber: true,
                  admissionNumber: true,
                  currentAcademicYearId: true,
                  currentCourseId: true,
                },
              });
          if (!targetStudent) {
            failed++;
            batchErrors.push({
              rowNumber: r.rowNumber,
              rollNumber: r.rollNumber,
              admissionNumber: r.admissionNumber,
              error: "Matched student is unavailable or belongs to another institution.",
            });
            continue;
          }

          const finalAyId = item.resolvedAcademicYearId || targetStudent.currentAcademicYearId;
          const finalCourseId = item.resolvedCourseId || targetStudent.currentCourseId;

          const updateStagedPayload = {
            id: crypto.randomUUID(),
            institutionId,
            importJobId: job.id,
            rowNumber: r.rowNumber,
            operation: "UPDATE",
            approvalStatus: "DRAFT",
            studentId: targetStudent.id,
            fullName,
            rollNumber: targetStudent.rollNumber,
            admissionNumber: targetStudent.admissionNumber,
            email: r.email ? r.email.trim().toLowerCase() : null,
            phone: r.phone ? r.phone.trim() : null,
            gender: r.gender ? genderStr : null,
            dateOfBirth: r.dateOfBirth ? new Date(r.dateOfBirth) : null,
            academicYearId: finalAyId || null,
            academicYearName: item.resolvedAcademicYearName || null,
            courseId: finalCourseId || null,
            courseCode: item.resolvedCourseCode || r.courseCode || null,
            departmentId: item.resolvedDepartmentId || null,
            departmentName: item.resolvedDepartmentName || r.department || null,
            semester: semesterInt,
            section: sectionStr,
            batch: r.batch ? r.batch.trim() : null,
            addressLine: r.addressLine ? r.addressLine.trim() : null,
            city: r.city ? r.city.trim() : null,
            state: r.state ? r.state.trim() : null,
            postalCode: r.postalCode ? r.postalCode.trim() : null,
            changedFieldsJson: JSON.stringify(item.existingStudent.changedFields || []),
          };

          if (canBatchCreateImportRecords) {
            stagedRecordsToCreate.push(updateStagedPayload);
          } else if (typeof (tx as any).studentImportRecord?.upsert === "function") {
            await (tx as any).studentImportRecord.upsert({
              where: {
                institutionId_importJobId_rowNumber: {
                  institutionId,
                  importJobId: job.id,
                  rowNumber: r.rowNumber,
                },
              },
              update: {},
              create: updateStagedPayload,
            });
          }
          existingStagedRowSet.add(r.rowNumber);

          succeeded++;
          continue;
        }

        if (item.status === "EXISTING_STUDENT") {
          skipped++;
          continue;
        }

        // Idempotency guard inside transaction for CREATE
        const rollKey = `r:${r.rollNumber.trim().toLowerCase()}`;
        const admKey = `a:${r.admissionNumber.trim().toLowerCase()}`;
        const existingInTx = canBatchStudentLookup
          ? txStudentsByRollOrAdm.has(rollKey) || txStudentsByRollOrAdm.has(admKey)
          : Boolean(
              await tx.student.findFirst({
                where: {
                  institutionId,
                  OR: [
                    { rollNumber: { equals: r.rollNumber.trim(), mode: "insensitive" } },
                    { admissionNumber: { equals: r.admissionNumber.trim(), mode: "insensitive" } },
                  ],
                },
                select: { id: true },
              })
            );
        if (existingInTx) {
          skipped++;
          continue;
        }

        const safeDob = r.dateOfBirth ? new Date(r.dateOfBirth) : null;

        const createStagedPayload = {
          id: crypto.randomUUID(),
          institutionId,
          importJobId: job.id,
          rowNumber: r.rowNumber,
          operation: "CREATE",
          approvalStatus: "DRAFT",
          studentId: null,
          fullName,
          rollNumber: r.rollNumber.trim(),
          admissionNumber: r.admissionNumber.trim(),
          email: r.email ? r.email.trim().toLowerCase() : null,
          phone: r.phone ? r.phone.trim() : null,
          gender: r.gender ? genderStr : null,
          dateOfBirth: safeDob,
          academicYearId: item.resolvedAcademicYearId || null,
          academicYearName: item.resolvedAcademicYearName || null,
          courseId: item.resolvedCourseId || null,
          courseCode: item.resolvedCourseCode || r.courseCode || null,
          departmentId: item.resolvedDepartmentId || null,
          departmentName: item.resolvedDepartmentName || r.department || null,
          semester: semesterInt,
          section: sectionStr,
          batch: r.batch ? r.batch.trim() : null,
          addressLine: r.addressLine ? r.addressLine.trim() : null,
          city: r.city ? r.city.trim() : null,
          state: r.state ? r.state.trim() : null,
          postalCode: r.postalCode ? r.postalCode.trim() : null,
          changedFieldsJson: JSON.stringify(["fullName", "rollNumber", "admissionNumber"]),
        };

        if (canBatchCreateImportRecords) {
          stagedRecordsToCreate.push(createStagedPayload);
        } else if (typeof (tx as any).studentImportRecord?.upsert === "function") {
          await (tx as any).studentImportRecord.upsert({
            where: {
              institutionId_importJobId_rowNumber: {
                institutionId,
                importJobId: job.id,
                rowNumber: r.rowNumber,
              },
            },
            update: {},
            create: createStagedPayload,
          });
        }
        existingStagedRowSet.add(r.rowNumber);

        succeeded++;
      }

      if (canBatchCreateImportRecords && stagedRecordsToCreate.length > 0) {
        await (tx as any).studentImportRecord.createMany({
          data: stagedRecordsToCreate,
          skipDuplicates: true,
        });
      }

      const rawErrJson = lockedJob ? lockedJob.errorReportJson : job.errorReportJson;
      let existingErrors: ImportErrorEntry[] = [];
      if (rawErrJson) {
        try {
          existingErrors = JSON.parse(rawErrJson);
        } catch {
          existingErrors = [];
        }
      }

      // Deduplicate by rowNumber so retried batches never duplicate error entries
      const errorByRow = new Map<number, ImportErrorEntry>();
      for (const e of existingErrors) errorByRow.set(e.rowNumber, e);
      for (const e of batchErrors) errorByRow.set(e.rowNumber, e);
      const mergedErrors = Array.from(errorByRow.values()).sort((a, b) => a.rowNumber - b.rowNumber);

      const updatePayload = {
        where: { id: job.id },
        data: {
          status: "PROCESSING",
          processedRows: { increment: rows.length },
          successCount: { increment: succeeded },
          skippedCount: { increment: skipped },
          failedCount: { increment: failed },
          ...(batchErrors.length > 0 ? { errorReportJson: JSON.stringify(mergedErrors) } : {}),
        },
      };

      if ((tx as any).studentImportJob?.update) {
        await (tx as any).studentImportJob.update(updatePayload);
      } else {
        await db.studentImportJob.update(updatePayload);
      }
    },
    { maxWait: 15000, timeout: 30000 }
  );

  return {
    processed: rows.length,
    succeeded,
    skipped,
    failed,
    errors: batchErrors,
  };
}

export async function pauseImportJob(params: { institutionId: string; jobId: string }) {
  const job = await db.studentImportJob.findFirst({
    where: { id: params.jobId, institutionId: params.institutionId },
  });
  if (!job) throw createImportValidationError("Import job not found.");
  if (
    job.status === "COMPLETED" ||
    job.status === "PARTIAL" ||
    job.status === "FAILED" ||
    job.completedAt !== null
  ) {
    throw createImportValidationError(`Cannot pause finalized job (${job.status}).`);
  }
  return await db.studentImportJob.update({
    where: { id: job.id },
    data: { status: "PAUSED" },
  });
}

export async function resumeImportJob(params: { institutionId: string; jobId: string }) {
  const job = await db.studentImportJob.findFirst({
    where: { id: params.jobId, institutionId: params.institutionId },
  });
  if (!job) throw createImportValidationError("Import job not found for this institution.");
  if (
    job.status === "COMPLETED" ||
    job.status === "PARTIAL" ||
    job.status === "FAILED" ||
    job.completedAt !== null
  ) {
    throw createImportValidationError(`Cannot resume finalized job (${job.status}).`);
  }
  const updated = await db.studentImportJob.update({
    where: { id: job.id },
    data: { status: "PROCESSING" },
  });
  return {
    job: updated,
    resumeFromIndex: updated.processedRows,
    remainingRowsCount: Math.max(0, updated.totalRows - updated.processedRows),
  };
}

export async function finalizeImportJob(params: {
  institutionId: string;
  jobId: string;
  actorUserId: string;
  failedFatal?: boolean;
}) {
  const job = await db.studentImportJob.findFirst({
    where: { id: params.jobId, institutionId: params.institutionId },
  });
  if (!job) throw createImportValidationError("Import job not found.");
  if (
    job.status === "COMPLETED" ||
    job.status === "PARTIAL" ||
    job.status === "FAILED" ||
    job.completedAt !== null
  ) {
    throw createImportValidationError(`Import job is already finalized (${job.status}).`);
  }

  let finalStatus = "COMPLETED";
  if (params.failedFatal || (job.successCount === 0 && job.failedCount > 0)) {
    finalStatus = "FAILED";
  } else if (job.failedCount > 0) {
    finalStatus = "PARTIAL";
  }

  const updated = await db.studentImportJob.update({
    where: { id: job.id },
    data: {
      status: finalStatus,
      completedAt: new Date(),
    },
  });

  await recordAuditLog(db, {
    institutionId: params.institutionId,
    actorUserId: params.actorUserId,
    action: finalStatus === "FAILED" ? "STUDENTS_BULK_IMPORT_FAILED" : "STUDENTS_BULK_IMPORT_COMPLETED",
    entityType: "STUDENT_IMPORT_JOB",
    entityId: job.id,
    newValuesJson: JSON.stringify({
      status: finalStatus,
      totalRows: updated.totalRows,
      successCount: updated.successCount,
      skippedCount: updated.skippedCount,
      failedCount: updated.failedCount,
    }),
  }).catch(() => {});

  return updated;
}

export async function submitImportJobForApproval(params: {
  institutionId: string;
  jobId: string;
  actorUserId: string;
}) {
  const { institutionId, jobId, actorUserId } = params;
  const now = new Date();

  return await db.$transaction(async (tx) => {
    const job = await tx.studentImportJob.findFirst({
      where: { id: jobId, institutionId },
    });
    if (!job) {
      throw createImportValidationError("Import job not found for this institution.");
    }

    const updatedRecords = await tx.studentImportRecord.updateMany({
      where: {
        institutionId,
        importJobId: job.id,
        approvalStatus: "DRAFT",
      },
      data: {
        approvalStatus: "PENDING_APPROVAL",
        submittedAt: now,
        submittedByUserId: actorUserId,
      },
    });

    const pendingCount = await tx.studentImportRecord.count({
      where: { institutionId, importJobId: job.id, approvalStatus: "PENDING_APPROVAL" },
    });

    if (pendingCount === 0 && updatedRecords.count === 0) {
      const existingApprovedOrRejected = await tx.studentImportRecord.count({
        where: { institutionId, importJobId: job.id, approvalStatus: { in: ["APPROVED", "REJECTED"] } },
      });
      if (existingApprovedOrRejected === 0) {
        throw createImportValidationError("This import batch has no imported or updated student records to submit.");
      }
    }

    const summaryStatus = pendingCount > 0 ? "PENDING_APPROVAL" : job.approvalSummaryStatus;
    const updatedJob = await tx.studentImportJob.update({
      where: { id: job.id },
      data: {
        submittedForApprovalAt: job.submittedForApprovalAt || now,
        submittedByUserId: job.submittedByUserId || actorUserId,
        approvalSummaryStatus: summaryStatus,
      },
    });

    await recordAuditLog(tx, {
      institutionId,
      actorUserId,
      action: "STUDENTS_BULK_IMPORT_SUBMITTED_FOR_APPROVAL",
      entityType: "STUDENT_IMPORT_JOB",
      entityId: job.id,
      newValuesJson: JSON.stringify({
        submittedCount: updatedRecords.count,
        pendingApprovalCount: pendingCount,
      }),
    }).catch(() => {});

    return {
      job: updatedJob,
      submittedCount: updatedRecords.count,
      pendingApprovalCount: pendingCount,
    };
  });
}

export async function getImportHistory(institutionId: string, take = 25) {
  const jobs = await db.studentImportJob.findMany({
    where: { institutionId },
    orderBy: { createdAt: "desc" },
    take,
  });

  if (jobs.length === 0 || typeof (db as any).studentImportRecord?.groupBy !== "function") {
    return jobs;
  }

  const jobIds = jobs.map((j) => j.id);
  const grouped = await db.studentImportRecord.groupBy({
    by: ["importJobId", "approvalStatus"],
    where: { institutionId, importJobId: { in: jobIds } },
    _count: { _all: true },
  });

  const countMap = new Map<string, { draft: number; pendingApproval: number; approved: number; rejected: number }>();
  for (const row of grouped) {
    const entry = countMap.get(row.importJobId) || { draft: 0, pendingApproval: 0, approved: 0, rejected: 0 };
    const cnt = row._count._all;
    if (row.approvalStatus === "DRAFT") entry.draft += cnt;
    else if (row.approvalStatus === "PENDING_APPROVAL") entry.pendingApproval += cnt;
    else if (row.approvalStatus === "APPROVED") entry.approved += cnt;
    else if (row.approvalStatus === "REJECTED") entry.rejected += cnt;
    countMap.set(row.importJobId, entry);
  }

  return jobs.map((job) => ({
    id: job.id,
    institutionId: job.institutionId,
    actorUserId: job.actorUserId,
    fileName: job.fileName,
    fileType: job.fileType,
    status: job.status,
    totalRows: job.totalRows,
    processedRows: job.processedRows,
    successCount: job.successCount,
    skippedCount: job.skippedCount,
    failedCount: job.failedCount,
    errorReportJson: job.errorReportJson,
    submittedForApprovalAt: job.submittedForApprovalAt ?? null,
    submittedByUserId: job.submittedByUserId ?? null,
    approvalSummaryStatus: job.approvalSummaryStatus ?? "NOT_SUBMITTED",
    approvalCounts: countMap.get(job.id) || { draft: 0, pendingApproval: 0, approved: 0, rejected: 0 },
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    completedAt: job.completedAt,
  }));
}

export function buildCsvTemplate(): string {
  const headers = IMPORT_TARGET_FIELDS.map((f) => f.key).join(",");
  const sample = [
    "Aarav Sharma",
    "2026CSE001",
    "ADM-2026-0001",
    "aarav.sharma@example.edu",
    "+919876543210",
    "MALE",
    "2006-05-14",
    "2026-27",
    "CSE",
    "CSE",
    "1",
    "A",
    "2026-2030",
    "12 MG Road",
    "Bengaluru",
    "Karnataka",
    "560001",
  ].join(",");
  return `${headers}\r\n${sample}\r\n`;
}

export async function buildXlsxTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.addRow(IMPORT_TARGET_FIELDS.map((f) => f.key));
  ws.addRow([
    "Aarav Sharma",
    "2026CSE001",
    "ADM-2026-0001",
    "aarav.sharma@example.edu",
    "+919876543210",
    "MALE",
    "2006-05-14",
    "2026-27",
    "CSE",
    "CSE",
    1,
    "A",
    "2026-2030",
    "12 MG Road",
    "Bengaluru",
    "Karnataka",
    "560001",
  ]);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on exported CSV cells.
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const neutralized = /^[\t\r ]*[=+\-@]/.test(str) || str.startsWith("\t") || str.startsWith("\r")
    ? `'${str}`
    : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function formatErrorReportCsv(errors: ImportErrorEntry[]): string {
  const header = "rowNumber,rollNumber,admissionNumber,error\n";
  const body = errors
    .map((e) =>
      [
        Number(e.rowNumber) || 0,
        sanitizeCsvCell(e.rollNumber),
        sanitizeCsvCell(e.admissionNumber),
        sanitizeCsvCell(e.error),
      ].join(",")
    )
    .join("\n");
  return header + body;
}
