import crypto from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  MappedFeeRow,
  ReceiptImportSummary,
  SheetImportConfig,
  UnmatchedReceiptRow,
} from "./types";
import { applyColumnMapping, extractExcelCellValue, mergeColumnMapping, parseSheet } from "./parse";
import { resolveSheetConfig } from "./config";
import { detectFeeSchemaCapabilities } from "@/lib/fees/schema-capabilities";
import { recordAuditLog, recordFeePayment } from "@/lib/services/institution-admin.service";
import type ExcelJS from "exceljs";

export interface ReceiptMatchStudent {
  id: string;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  rollNumber?: string | null;
  admissionNumber?: string | null;
  status?: string | null;
  createdAt?: Date | string | null;
  feeInvoiceCount?: number;
  feePaymentCount?: number;
  totalPaid?: number;
  currentDivisionId?: string | null;
  currentDivision?: { name?: string | null } | null;
  currentClass?: { name?: string | null; code?: string | null } | null;
  currentSectionRel?: { name?: string | null } | null;
  currentCourse?: { name?: string | null; code?: string | null } | null;
  currentAcademicYear?: { name?: string | null } | null;
}

export interface ReceiptMatchCandidate {
  studentId: string;
  rollNumber: string | null;
  admissionNumber: string | null;
  createdAt: string | null;
  status: string;
  className: string | null;
  section: string | null;
  division: string | null;
  academicYear: string | null;
  invoiceCount: number;
  paymentCount: number;
}

export interface NormalizedReceiptRow {
  rowNumber: number;
  sheetName: string;
  studentName: string;
  normalizedStudentName: string;
  yearRaw: string;
  academicYear: string | null;
  className: string | null;
  programRaw: string;
  feeHeads: string[];
  amount: number;
  amountPaise: number;
  paymentMode: string;
  refDateRaw: string;
  paymentDateIso: string;
  paymentDate: Date;
  receiptNumber: string;
  amountInWords: string;
  referenceNo: string;
  gatewaySource: string;
  createdBy: string;
  smsSent: string;
  receiptLink2: string;
  receiptLinks: string[];
  gatewayPaymentId: string;
}

export type PlannedReceiptRowAction =
  | "CREATE"
  | "SKIP_VOIDED"
  | "SKIP_BLANK"
  | "SKIP_ALREADY_IMPORTED"
  | "SKIP_DUPLICATE_IN_FILE"
  | "UNMATCHED"
  | "INVALID";

export interface PlannedReceiptRow {
  rowNumber: number;
  sheetName: string;
  action: PlannedReceiptRowAction;
  reason: string;
  matchedStudentId?: string;
  normalized?: NormalizedReceiptRow;
  raw: MappedFeeRow;
}

export interface ReceiptSheetPlan {
  sheetName: string;
  rows: PlannedReceiptRow[];
  summary: ReceiptImportSummary;
}

export interface ReceiptImportExecuteResult {
  importedCount: number;
  skippedAlreadyImported: number;
  voidedSkipped: number;
  blankSkipped: number;
  invalidRows: number;
  duplicateInFileCount: number;
  unmatchedCount: number;
  totalImportedAmount: number;
  paymentIds: string[];
  receiptIds: string[];
  invoiceIds: string[];
  unmatchedRows: UnmatchedReceiptRow[];
  summary: ReceiptImportSummary;
}

export const RECEIPT_IMPORT_BATCH_SIZE = 10;

export function normalizePersonName(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeLabel(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Parses `Ref Date` using only its calendar date (e.g. `4/29/2026`, `2026-04-29`,
 * or `2026-04-29 05:30`) and returns UTC midnight on that exact date so timezone
 * offsets never shift the payment day.
 */
export function parseReceiptCalendarDate(
  raw: string | Date | null | undefined
): { isoDate: string; date: Date } | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const yyyy = raw.getUTCFullYear();
    const mm = raw.getUTCMonth() + 1;
    const dd = raw.getUTCDate();
    if (yyyy < 1950 || yyyy > 2100) return null;
    const isoDate = `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    return { isoDate, date: new Date(Date.UTC(yyyy, mm - 1, dd)) };
  }

  let text = String(raw).trim();
  if (!text) return null;

  // Strip time suffixes such as " 05:30", " 05:30:00 AM", or "T05:30:00.000Z"
  text = text
    .replace(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i, "")
    .replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?$/i, "")
    .trim();

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const slashOrDash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
    if (!slashOrDash) return null;
    const first = Number(slashOrDash[1]);
    const second = Number(slashOrDash[2]);
    year = Number(slashOrDash[3]);
    // Excel formats dates in this workbook as M/D/YYYY; only treat as D/M/YYYY when first > 12.
    if (first > 12) {
      day = first;
      month = second;
    } else {
      month = first;
      day = second;
    }
  }

  if (year < 1950 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { isoDate, date: utc };
}

/**
 * Normalizes `"1st PUC (2026-27)"` -> `{ academicYear: "2026-27", className: "1st PUC" }`.
 * When `Year` omits the academic year (e.g. `"1st PUC"`), falls back to the receipt number
 * series (e.g. `CSA26-27/...` -> `2026-27`, `CSA26/...` -> current academic year or `2026-27`).
 */
export function normalizeReceiptAcademicYearAndClass(
  yearText: string | null | undefined,
  receiptNumber: string | null | undefined,
  currentAcademicYearName?: string | null
): { academicYear: string | null; className: string | null } {
  const rawYear = String(yearText ?? "").trim();
  const ayInYear = /\b(20\d{2})\s*[-/]\s*(\d{2,4})\b/.exec(rawYear);
  let academicYear: string | null = null;
  let classText = rawYear;

  if (ayInYear) {
    const startYear = ayInYear[1];
    const endPart = ayInYear[2].length === 4 ? ayInYear[2].slice(-2) : ayInYear[2].padStart(2, "0");
    academicYear = `${startYear}-${endPart}`;
    classText = rawYear
      .replace(/\(\s*20\d{2}\s*[-/]\s*\d{2,4}\s*\)/g, "")
      .replace(/\b20\d{2}\s*[-/]\s*\d{2,4}\b/g, "")
      .trim();
  } else {
    const rnPrefix = String(receiptNumber ?? "").split("/")[0]?.trim() || "";
    const fullSeries = /(20\d{2})\s*[-/]\s*(\d{2,4})/.exec(rnPrefix);
    const shortRangeSeries = /(\d{2})-(\d{2})$/.exec(rnPrefix);
    const shortSingleSeries = /(\d{2})$/.exec(rnPrefix);

    if (fullSeries) {
      const endPart =
        fullSeries[2].length === 4
          ? fullSeries[2].slice(-2)
          : fullSeries[2].padStart(2, "0");
      academicYear = `${fullSeries[1]}-${endPart}`;
    } else if (shortRangeSeries) {
      academicYear = `20${shortRangeSeries[1]}-${shortRangeSeries[2]}`;
    } else if (currentAcademicYearName && currentAcademicYearName.trim()) {
      academicYear = currentAcademicYearName.trim();
    } else if (shortSingleSeries) {
      const yy = Number(shortSingleSeries[1]);
      academicYear = `20${String(yy).padStart(2, "0")}-${String((yy + 1) % 100).padStart(2, "0")}`;
    }
  }

  classText = classText.replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim();
  return {
    academicYear,
    className: classText || null,
  };
}

/**
 * Extracts normalized fee heads from the misaligned `Program` column.
 * Fixes common typo `"Tution"` -> `"Tuition"` and preserves combined fee heads
 * as a single payment without inventing an arbitrary split.
 */
export function normalizeReceiptFeeHeads(programText: string | null | undefined): string[] {
  const raw = String(programText ?? "").trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) =>
      part
        .trim()
        .replace(/\s+/g, " ")
        .replace(/\btution\b/gi, "Tuition")
    )
    .filter(Boolean);
}

function isUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

function isVoidedReceiptRow(row: MappedFeeRow): boolean {
  const rn = (row.receiptNumber || "").trim();
  const sms = (row.smsSent || "").trim().toLowerCase();
  const name = (row.fullName || "").trim().toLowerCase();
  return /\[void\]/i.test(rn) || sms === "voided" || name === "test";
}

function isBlankReceiptRow(row: MappedFeeRow): boolean {
  return !normalizePersonName(row.fullName);
}

function matchCandidateClass(candidate: ReceiptMatchStudent, className: string | null): boolean {
  if (!className) return false;
  const target = normalizeLabel(className);
  const fields = [
    candidate.currentClass?.name,
    candidate.currentClass?.code,
    candidate.currentCourse?.name,
    candidate.currentCourse?.code,
  ]
    .map(normalizeLabel)
    .filter(Boolean);
  return fields.some((f) => f === target || f.startsWith(`${target} `) || f.includes(target));
}

function matchCandidateYear(candidate: ReceiptMatchStudent, academicYear: string | null): boolean {
  if (!academicYear) return false;
  return normalizeLabel(candidate.currentAcademicYear?.name) === normalizeLabel(academicYear);
}

function matchCandidateClassAndYear(
  candidate: ReceiptMatchStudent,
  className: string | null,
  academicYear: string | null
): boolean {
  if (!className || !academicYear) return false;
  return matchCandidateClass(candidate, className) && matchCandidateYear(candidate, academicYear);
}

export function matchStudentByNameAndContext(
  studentName: string,
  className: string | null,
  academicYear: string | null,
  studentsByNormalizedName: Map<string, ReceiptMatchStudent[]>
): { studentId?: string; reason?: string } {
  const key = normalizePersonName(studentName);
  const candidates = studentsByNormalizedName.get(key) || [];

  if (candidates.length === 0) {
    return {
      reason: `No existing student matched name "${studentName.trim()}" in this institution.`,
    };
  }
  if (candidates.length === 1) {
    return { studentId: candidates[0].id };
  }

  const withFeeData = candidates.filter((candidate) =>
    (candidate.feeInvoiceCount ?? 0) > 0 || (candidate.feePaymentCount ?? 0) > 0
  );
  if (withFeeData.length === 1) {
    return { studentId: withFeeData[0].id, reason: "Resolved duplicate name by existing fee data." };
  }

  if (className && academicYear) {
    const contextMatches = candidates.filter((candidate) =>
      matchCandidateClassAndYear(candidate, className, academicYear)
    );
    if (contextMatches.length === 1) {
      return { studentId: contextMatches[0].id, reason: "Resolved duplicate name by class and academic year." };
    }
  }

  return {
    reason: `Multiple existing students (${candidates.length}) matched name "${studentName.trim()}"; could not uniquely resolve by class/academic year.`,
  };
}

function candidateDiagnostic(candidate: ReceiptMatchStudent): ReceiptMatchCandidate {
  const createdAt = candidate.createdAt instanceof Date
    ? candidate.createdAt.toISOString()
    : candidate.createdAt ?? null;
  return {
    studentId: candidate.id,
    rollNumber: candidate.rollNumber ?? null,
    admissionNumber: candidate.admissionNumber ?? null,
    createdAt,
    status: candidate.status || "ACTIVE",
    className: candidate.currentClass?.name ?? candidate.currentCourse?.name ?? null,
    section: candidate.currentSectionRel?.name ?? null,
    division: candidate.currentDivision?.name ?? null,
    academicYear: candidate.currentAcademicYear?.name ?? null,
    invoiceCount: candidate.feeInvoiceCount ?? 0,
    paymentCount: candidate.feePaymentCount ?? 0,
  };
}

export async function loadReceiptCandidateFeeStats(
  client: PrismaClient,
  institutionId: string
): Promise<Map<string, { invoiceCount: number; paymentCount: number; totalPaid: number }>> {
  const capabilities = await detectFeeSchemaCapabilities(client);
  const successfulPaymentAmount = capabilities.feePaymentVoiding
    ? `COALESCE(SUM(CASE WHEN status = 'SUCCESS' AND "voidedAt" IS NULL THEN amount ELSE 0 END), 0)`
    : `COALESCE(SUM(CASE WHEN status = 'SUCCESS' THEN amount ELSE 0 END), 0)`;
  const query = `
    WITH per_student AS (
      SELECT "studentId", COUNT(*)::int AS invoice_count, 0::int AS payment_count, 0::numeric AS total_paid
      FROM fee_invoices
      WHERE "institutionId" = $1
      GROUP BY "studentId"
      UNION ALL
      SELECT "studentId", 0::int AS invoice_count, COUNT(*)::int AS payment_count,
        ${successfulPaymentAmount}::numeric AS total_paid
      FROM fee_payments
      WHERE "institutionId" = $1
      GROUP BY "studentId"
    )
    SELECT "studentId", SUM(invoice_count)::int AS "invoiceCount",
      SUM(payment_count)::int AS "paymentCount", SUM(total_paid)::numeric AS "totalPaid"
    FROM per_student
    GROUP BY "studentId"
  `;
  const rows = await client.$queryRawUnsafe<Array<{
    studentId: string;
    invoiceCount: number;
    paymentCount: number;
    totalPaid: number | string;
  }>>(query, institutionId);
  return new Map(rows.map((row) => [row.studentId, {
    invoiceCount: Number(row.invoiceCount),
    paymentCount: Number(row.paymentCount),
    totalPaid: Number(row.totalPaid),
  }]));
}

export function buildStudentsByNameMap(
  students: ReceiptMatchStudent[]
): Map<string, ReceiptMatchStudent[]> {
  const map = new Map<string, ReceiptMatchStudent[]>();
  for (const s of students) {
    const displayName =
      s.fullName?.trim() || [s.firstName, s.lastName].filter(Boolean).join(" ").trim();
    const key = normalizePersonName(displayName);
    if (!key) continue;
    const list = map.get(key) || [];
    list.push(s);
    map.set(key, list);
  }
  return map;
}

function buildReceiptNameSelections(
  mappedRows: MappedFeeRow[],
  studentsByName: Map<string, ReceiptMatchStudent[]>,
  existingReceiptNumbers: Set<string>,
  currentAcademicYearName?: string | null
): Map<string, { studentId?: string; reason?: string }> {
  const receiptContextsByName = new Map<string, Array<{ className: string | null; academicYear: string | null }>>();
  const contextReceiptNumbers = new Set<string>();
  for (const row of mappedRows) {
    if (isVoidedReceiptRow(row) || isBlankReceiptRow(row)) continue;
    const receiptNumber = (row.receiptNumber || "").trim();
    if (!receiptNumber || row.paidAmount === null || !Number.isFinite(row.paidAmount) || row.paidAmount <= 0) continue;
    if (row.refDate && !parseReceiptCalendarDate(row.refDate)) continue;
    const normalizedReceiptNumber = receiptNumber.toLowerCase();
    if (contextReceiptNumbers.has(normalizedReceiptNumber) || existingReceiptNumbers.has(normalizedReceiptNumber)) continue;
    contextReceiptNumbers.add(normalizedReceiptNumber);
    const { academicYear, className } = normalizeReceiptAcademicYearAndClass(
      row.year,
      receiptNumber,
      currentAcademicYearName
    );
    const name = normalizePersonName(row.fullName);
    const contexts = receiptContextsByName.get(name) || [];
    contexts.push({ className, academicYear });
    receiptContextsByName.set(name, contexts);
  }

  const selectionsByName = new Map<string, { studentId?: string; reason?: string }>();
  for (const [name, contexts] of receiptContextsByName) {
    const candidates = studentsByName.get(name) || [];
    if (candidates.length === 1) {
      selectionsByName.set(name, { studentId: candidates[0].id });
      continue;
    }
    if (candidates.length < 2) continue;
    const withFeeData = candidates.filter((candidate) =>
      (candidate.feeInvoiceCount ?? 0) > 0 || (candidate.feePaymentCount ?? 0) > 0
    );
    if (withFeeData.length === 1) {
      selectionsByName.set(name, {
        studentId: withFeeData[0].id,
        reason: "Resolved duplicate name by existing fee data.",
      });
      continue;
    }

    const fullyMatching = contexts.length > 0 && contexts.every(({ className, academicYear }) => Boolean(className && academicYear))
      ? candidates.filter((candidate) => contexts.every(({ className, academicYear }) =>
        matchCandidateClassAndYear(candidate, className, academicYear)
      ))
      : [];
    if (fullyMatching.length === 1) {
      selectionsByName.set(name, {
        studentId: fullyMatching[0].id,
        reason: "Resolved duplicate name by class and academic year.",
      });
    } else {
      selectionsByName.set(name, {
        reason: `Multiple existing students (${candidates.length}) matched name; fee history and class/academic year did not identify one student.`,
      });
    }
  }
  return selectionsByName;
}

export function planReceiptMappedRows(
  sheetName: string,
  mappedRows: MappedFeeRow[],
  existingStudents: ReceiptMatchStudent[],
  existingReceiptNumbers: Set<string>,
  currentAcademicYearName?: string | null,
  sharedSelections?: Map<string, { studentId?: string; reason?: string }>
): ReceiptSheetPlan {
  const studentsByName = buildStudentsByNameMap(existingStudents);
  const selectionsByName = sharedSelections ?? buildReceiptNameSelections(
    mappedRows,
    studentsByName,
    existingReceiptNumbers,
    currentAcademicYearName
  );

  const seenReceiptNumbers = new Set<string>();
  const matchedUniqueStudentIds = new Set<string>();
  const uniqueStudentsInFile = new Set<string>();

  const plannedRows: PlannedReceiptRow[] = [];
  const unmatchedRows: UnmatchedReceiptRow[] = [];
  let resolvedByDuplicateRuleCount = 0;

  let validPayments = 0;
  let voidedSkipped = 0;
  let blankSkipped = 0;
  let invalidRows = 0;
  let matchedStudents = 0;
  let unmatchedCount = 0;
  let alreadyImportedCount = 0;
  let duplicateInFileCount = 0;
  let readyToImportCount = 0;
  let totalAmountPaise = 0;
  let readyAmountPaise = 0;

  for (const row of mappedRows) {
    if (isVoidedReceiptRow(row)) {
      voidedSkipped++;
      plannedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        action: "SKIP_VOIDED",
        reason: "Voided or test receipt skipped.",
        raw: row,
      });
      continue;
    }

    if (isBlankReceiptRow(row)) {
      blankSkipped++;
      plannedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        action: "SKIP_BLANK",
        reason: "Row with blank Student Name skipped.",
        raw: row,
      });
      continue;
    }

    const receiptNumber = (row.receiptNumber || "").trim();
    const paidAmount = row.paidAmount;
    const errors: string[] = [];
    if (!receiptNumber) errors.push("Missing Receipt No.");
    if (paidAmount === null || !Number.isFinite(paidAmount) || paidAmount <= 0) {
      errors.push("Amount must be greater than zero.");
    }
    const parsedDate = row.refDate ? parseReceiptCalendarDate(row.refDate) : null;
    if (row.refDate && !parsedDate) {
      errors.push("Invalid Ref Date.");
    }

    if (errors.length > 0) {
      invalidRows++;
      plannedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        action: "INVALID",
        reason: errors.join(" "),
        raw: row,
      });
      continue;
    }

    const normReceipt = receiptNumber.toLowerCase();
    if (seenReceiptNumbers.has(normReceipt)) {
      duplicateInFileCount++;
      plannedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        action: "SKIP_DUPLICATE_IN_FILE",
        reason: `Duplicate Receipt No "${receiptNumber}" within workbook.`,
        raw: row,
      });
      continue;
    }
    seenReceiptNumbers.add(normReceipt);

    const amount = Number(paidAmount);
    const amountPaise = Math.round(amount * 100);
    const { academicYear, className } = normalizeReceiptAcademicYearAndClass(
      row.year,
      receiptNumber,
      currentAcademicYearName
    );
    const feeHeads = normalizeReceiptFeeHeads(row.program);
    const effectiveDate = parsedDate ?? {
      isoDate: new Date().toISOString().slice(0, 10),
      date: new Date(
        Date.UTC(
          new Date().getUTCFullYear(),
          new Date().getUTCMonth(),
          new Date().getUTCDate()
        )
      ),
    };
    const receiptLinks = [row.smsSent || "", row.receiptLink2 || ""]
      .map((link) => link.trim())
      .filter((link) => link && isUrl(link));

    const normalized: NormalizedReceiptRow = {
      rowNumber: row.rowNumber,
      sheetName,
      studentName: row.fullName.trim().replace(/\s+/g, " "),
      normalizedStudentName: normalizePersonName(row.fullName),
      yearRaw: (row.year || "").trim(),
      academicYear,
      className,
      programRaw: (row.program || "").trim(),
      feeHeads,
      amount,
      amountPaise,
      paymentMode: (row.paymentMode || "CASH").trim().toUpperCase(),
      refDateRaw: (row.refDate || "").trim(),
      paymentDateIso: effectiveDate.isoDate,
      paymentDate: effectiveDate.date,
      receiptNumber,
      amountInWords: (row.amountInWords || "").trim(),
      referenceNo: (row.referenceNo || "").trim(),
      gatewaySource: (row.gatewaySource || "").trim(),
      createdBy: (row.createdBy || "").trim(),
      smsSent: (row.smsSent || "").trim(),
      receiptLink2: (row.receiptLink2 || "").trim(),
      receiptLinks,
      gatewayPaymentId: (row.gatewayPaymentId || "").trim(),
    };

    validPayments++;
    totalAmountPaise += amountPaise;
    uniqueStudentsInFile.add(normalized.normalizedStudentName);

    if (existingReceiptNumbers.has(normReceipt)) {
      alreadyImportedCount++;
      plannedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        action: "SKIP_ALREADY_IMPORTED",
        reason: `Receipt No "${receiptNumber}" is already imported.`,
        normalized,
        raw: row,
      });
      continue;
    }

    const match = selectionsByName.get(normalized.normalizedStudentName) ?? matchStudentByNameAndContext(
      normalized.studentName,
      normalized.className,
      normalized.academicYear,
      studentsByName
    );

    if (!match.studentId) {
      unmatchedCount++;
      const reason = match.reason || "No matching existing student found.";
      unmatchedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        studentName: normalized.studentName,
        year: normalized.yearRaw,
        program: normalized.programRaw,
        amount: normalized.amount,
        paymentMode: normalized.paymentMode,
        refDate: normalized.paymentDateIso,
        receiptNumber: normalized.receiptNumber,
        reason,
        candidates: (studentsByName.get(normalized.normalizedStudentName) || []).map(candidateDiagnostic),
      });
      plannedRows.push({
        rowNumber: row.rowNumber,
        sheetName,
        action: "UNMATCHED",
        reason,
        normalized,
        raw: row,
      });
      continue;
    }

    if (match.reason) resolvedByDuplicateRuleCount++;

    matchedStudents++;
    matchedUniqueStudentIds.add(match.studentId);
    readyToImportCount++;
    readyAmountPaise += amountPaise;
    plannedRows.push({
      rowNumber: row.rowNumber,
      sheetName,
      action: "CREATE",
      reason: "Matched existing student; ready to import payment.",
      matchedStudentId: match.studentId,
      normalized,
      raw: row,
    });
  }

  return {
    sheetName,
    rows: plannedRows,
    summary: {
      totalRows: mappedRows.length,
      validPayments,
      voidedSkipped,
      blankSkipped,
      invalidRows,
      matchedStudents,
      matchedUniqueStudents: matchedUniqueStudentIds.size,
      resolvedByDuplicateRuleCount,
      unmatchedCount,
      alreadyImportedCount,
      duplicateInFileCount,
      readyToImportCount,
      totalAmount: Math.round(totalAmountPaise) / 100,
      readyAmount: Math.round(readyAmountPaise) / 100,
      uniqueStudentsInFile: uniqueStudentsInFile.size,
      unmatchedRows,
    },
  };
}

export function combineReceiptSummaries(plans: ReceiptSheetPlan[]): ReceiptImportSummary {
  return plans.reduce<ReceiptImportSummary>(
    (acc, plan) => {
      const s = plan.summary;
      return {
        totalRows: acc.totalRows + s.totalRows,
        validPayments: acc.validPayments + s.validPayments,
        voidedSkipped: acc.voidedSkipped + s.voidedSkipped,
        blankSkipped: acc.blankSkipped + s.blankSkipped,
        invalidRows: acc.invalidRows + s.invalidRows,
        matchedStudents: acc.matchedStudents + s.matchedStudents,
        matchedUniqueStudents: acc.matchedUniqueStudents + s.matchedUniqueStudents,
        resolvedByDuplicateRuleCount: acc.resolvedByDuplicateRuleCount + s.resolvedByDuplicateRuleCount,
        unmatchedCount: acc.unmatchedCount + s.unmatchedCount,
        alreadyImportedCount: acc.alreadyImportedCount + s.alreadyImportedCount,
        duplicateInFileCount: acc.duplicateInFileCount + s.duplicateInFileCount,
        readyToImportCount: acc.readyToImportCount + s.readyToImportCount,
        totalAmount: Math.round((acc.totalAmount + s.totalAmount) * 100) / 100,
        readyAmount: Math.round((acc.readyAmount + s.readyAmount) * 100) / 100,
        uniqueStudentsInFile: acc.uniqueStudentsInFile + s.uniqueStudentsInFile,
        unmatchedRows: [...acc.unmatchedRows, ...s.unmatchedRows],
      };
    },
    {
      totalRows: 0,
      validPayments: 0,
      voidedSkipped: 0,
      blankSkipped: 0,
      invalidRows: 0,
      matchedStudents: 0,
      matchedUniqueStudents: 0,
      resolvedByDuplicateRuleCount: 0,
      unmatchedCount: 0,
      alreadyImportedCount: 0,
      duplicateInFileCount: 0,
      readyToImportCount: 0,
      totalAmount: 0,
      readyAmount: 0,
      uniqueStudentsInFile: 0,
      unmatchedRows: [],
    }
  );
}

export function planReceiptWorkbook(
  workbook: ExcelJS.Workbook,
  existingStudents: ReceiptMatchStudent[],
  existingReceiptNumbers: Set<string>,
  currentAcademicYearName?: string | null
): ReceiptSheetPlan[] {
  const receiptSheets: Array<{ sheetName: string; mapped: MappedFeeRow[] }> = [];
  for (const sheet of workbook.worksheets) {
    const headerRow = sheet.getRow(1);
    const maxCol = Math.max(headerRow.cellCount || 0, sheet.columnCount || 0);
    const headers: string[] = [];
    for (let c = 1; c <= maxCol; c++) {
      const text = extractExcelCellValue(headerRow.getCell(c).value);
      headers.push(text || `Column ${c}`);
    }
    const config: SheetImportConfig | null = resolveSheetConfig(sheet.name, headers);
    if (!config || config.target !== "RECEIPT") continue;

    const parsed = parseSheet(workbook, config);
    const mapping = mergeColumnMapping(parsed.headers, config.mapping);
    const mapped = applyColumnMapping(parsed.rows, mapping);
    receiptSheets.push({ sheetName: sheet.name, mapped });
  }
  const studentsByName = buildStudentsByNameMap(existingStudents);
  const sharedSelections = buildReceiptNameSelections(
    receiptSheets.flatMap((sheet) => sheet.mapped),
    studentsByName,
    existingReceiptNumbers,
    currentAcademicYearName
  );
  return receiptSheets.map(({ sheetName, mapped }) => planReceiptMappedRows(
    sheetName,
    mapped,
    existingStudents,
    existingReceiptNumbers,
    currentAcademicYearName,
    sharedSelections
  ));
}

async function resolveUniqueTransactionRef(
  tx: Prisma.TransactionClient,
  institutionId: string,
  preferredRef: string,
  receiptNumber: string
): Promise<string> {
  const candidates = [
    preferredRef.trim(),
    `IMP-${receiptNumber}`,
    `IMP-${institutionId.slice(0, 8)}-${receiptNumber}`,
  ].filter(Boolean);

  for (const candidate of candidates) {
    const exists = await tx.feePayment.findFirst({
      where: { transactionRef: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  return `IMP-${institutionId.slice(0, 8)}-${receiptNumber}-${crypto.randomBytes(3).toString("hex")}`;
}

async function resolveUniqueImportInvoiceNumber(
  tx: Prisma.TransactionClient,
  institutionId: string,
  receiptNumber: string
): Promise<string> {
  const base = `IMP-INV-${receiptNumber}`.slice(0, 80);
  let candidate = base;
  let attempt = 1;
  while (
    await tx.feeInvoice.findFirst({
      where: { institutionId, invoiceNumber: candidate },
      select: { id: true },
    })
  ) {
    attempt++;
    candidate = `${base}-${attempt}`.slice(0, 80);
  }
  return candidate;
}

export async function executeReceiptImport(
  client: PrismaClient,
  params: {
    institutionId: string;
    actorUserId: string;
    actorDisplayName?: string | null;
    plans: ReceiptSheetPlan[];
    academicYears?: Array<{ id: string; name: string; isCurrent?: boolean }>;
    students?: ReceiptMatchStudent[];
    receiptNumbers?: string[];
    offset?: number;
    onPhase?: (phase: string, receiptNumber?: string) => void;
  }
): Promise<ReceiptImportExecuteResult> {
  const summary = combineReceiptSummaries(params.plans);
  const selectedReceiptNumbers = params.receiptNumbers ? new Set(params.receiptNumbers) : null;
  const allCreateRows = params.plans.flatMap((p) => p.rows.filter((r) => r.action === "CREATE" && (!selectedReceiptNumbers || selectedReceiptNumbers.has(r.normalized?.receiptNumber || ""))));
  const createRows = params.offset !== undefined ? allCreateRows.slice(params.offset, params.offset + RECEIPT_IMPORT_BATCH_SIZE) : allCreateRows;
  if (createRows.length > RECEIPT_IMPORT_BATCH_SIZE) throw new Error(`Receipt batch exceeds ${RECEIPT_IMPORT_BATCH_SIZE} payments.`);

  if (createRows.length === 0) {
    return {
      importedCount: 0,
      skippedAlreadyImported: summary.alreadyImportedCount,
      voidedSkipped: summary.voidedSkipped,
      blankSkipped: summary.blankSkipped,
      invalidRows: summary.invalidRows,
      duplicateInFileCount: summary.duplicateInFileCount,
      unmatchedCount: summary.unmatchedCount,
      totalImportedAmount: 0,
      paymentIds: [],
      receiptIds: [],
      invoiceIds: [],
      unmatchedRows: summary.unmatchedRows,
      summary,
    };
  }

  const academicYearMap = new Map<string, string>();
  for (const ay of params.academicYears || []) {
    if (ay.name) academicYearMap.set(normalizeLabel(ay.name), ay.id);
  }
  const studentMap = new Map<string, ReceiptMatchStudent>();
  for (const s of params.students || []) {
    studentMap.set(s.id, s);
  }

  const paymentIds: string[] = [];
  const receiptIds: string[] = [];
  const invoiceIds: string[] = [];
  let totalImportedPaise = 0;
  let skippedAlreadyImported = summary.alreadyImportedCount;

  const validActorUserId =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.actorUserId || "")
      ? params.actorUserId
      : undefined;

  await client.$transaction(
    async (tx) => {
      params.onPhase?.("preload");
      const caps = await detectFeeSchemaCapabilities(tx);
      const receiptNumbers = createRows.map((r) => r.normalized!.receiptNumber);
      const existingReceiptRows = await tx.feeReceipt.findMany({ where: { institutionId: params.institutionId, receiptNumber: { in: receiptNumbers } }, select: { receiptNumber: true } });
      const existingReceiptSet = new Set(existingReceiptRows.map((r: any) => r.receiptNumber));
      const refs = createRows.flatMap((r) => { const n = r.normalized!; return [n.referenceNo.trim(), `IMP-${n.receiptNumber}`, `IMP-${params.institutionId.slice(0, 8)}-${n.receiptNumber}`].filter(Boolean); });
      const existingRefs = await tx.feePayment.findMany({ where: { institutionId: params.institutionId, transactionRef: { in: refs } }, select: { transactionRef: true } });
      const usedRefs = new Set(existingRefs.map((r: any) => r.transactionRef));
      const studentIds = [...new Set(createRows.map(r => r.matchedStudentId!))];
      const invoiceRows = studentIds.length ? await tx.feeInvoice.findMany({ where: { institutionId: params.institutionId, studentId: { in: studentIds }, status: { notIn: ["PAID", "CANCELLED", "VOID"] }, outstandingAmount: { gt: 0 } }, select: { id: true, institutionId: true, studentId: true, invoiceNumber: true, title: true, status: true, totalAmount: true, paidAmount: true, outstandingAmount: true, dueDate: true, ...(caps.feeInvoiceAcademicYear ? { academicYearId: true } : {}) }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] }) : [];
      const lockedInvoices = new Set<string>();
      if (invoiceRows.length) {
        const ids = invoiceRows.map((invoice: any) => invoice.id);
        await tx.$queryRaw`SELECT id FROM fee_invoices WHERE id::text = ANY(${ids}::text[]) AND "institutionId"::text = ${params.institutionId} FOR UPDATE`;
        for (const invoice of invoiceRows) lockedInvoices.add(invoice.id);
      }
      if (validActorUserId && (tx as any).user?.findUnique) await (tx as any).user.findUnique({ where: { id: validActorUserId }, select: { id: true } });
      const invoiceNumbers = new Set((await tx.feeInvoice.findMany({ where: { institutionId: params.institutionId }, select: { invoiceNumber: true } })).map((i: any) => i.invoiceNumber));

      for (const row of createRows) {
       const norm = row.normalized!;
       try {
        const studentId = row.matchedStudentId!;
        params.onPhase?.("payment", norm.receiptNumber);

        // Re-check idempotency inside transaction using Receipt No
        if (existingReceiptSet.has(norm.receiptNumber)) {
          skippedAlreadyImported++;
          continue;
        }

        const academicYearId = norm.academicYear
          ? academicYearMap.get(normalizeLabel(norm.academicYear)) || null
          : null;

        // Prefer an existing open invoice with sufficient remaining balance
        const openInvoices = invoiceRows.filter((inv: any) => inv.studentId === studentId && Number(inv.outstandingAmount) >= norm.amount);

        let invoiceId: string | undefined;
        if (openInvoices.length > 0) {
          const ayMatched =
            caps.feeInvoiceAcademicYear && academicYearId
              ? openInvoices.find((inv: any) => inv.academicYearId === academicYearId)
              : undefined;
          const chosen = ayMatched || openInvoices[0]; invoiceId = chosen.id;
        }

        if (!invoiceId) {
          const base = `IMP-INV-${norm.receiptNumber}`.slice(0, 80); let invoiceNumber = base; let suffix = 1; while (invoiceNumbers.has(invoiceNumber)) invoiceNumber = `${base}-${++suffix}`.slice(0, 80); invoiceNumbers.add(invoiceNumber);
          const feeHeadTitle =
            norm.feeHeads.length > 0 ? norm.feeHeads.join(", ") : "Imported Fee Receipt";
          const title = `${feeHeadTitle}${norm.academicYear ? ` (${norm.academicYear})` : ""}`;
          const matchedStudent = studentMap.get(studentId);
          const createdInvoice = await tx.feeInvoice.create({
            data: {
              institutionId: params.institutionId,
              studentId,
              divisionId: matchedStudent?.currentDivisionId || null,
              ...(caps.feeInvoiceAcademicYear && academicYearId ? { academicYearId } : {}),
              invoiceNumber,
              title,
              totalAmount: norm.amount,
              paidAmount: 0,
              outstandingAmount: norm.amount,
              dueDate: norm.paymentDate,
              status: "UNPAID",
              items: {
                create: [
                  {
                    description: feeHeadTitle,
                    amount: norm.amount,
                  },
                ],
              },
            },
            select: { id: true },
          });
          invoiceId = createdInvoice.id;
          invoiceIds.push(invoiceId);
          const createdRow = await tx.feeInvoice.findFirst({ where: { id: invoiceId }, select: { id: true, institutionId: true, studentId: true, invoiceNumber: true, title: true, status: true, totalAmount: true, paidAmount: true, outstandingAmount: true, dueDate: true, ...(caps.feeInvoiceAcademicYear ? { academicYearId: true } : {}) } });
          if (createdRow) invoiceRows.push(createdRow);
        }

        const preferredRef = norm.referenceNo || `IMP-${norm.receiptNumber}`;
        const candidates = [preferredRef.trim(), `IMP-${norm.receiptNumber}`, `IMP-${params.institutionId.slice(0, 8)}-${norm.receiptNumber}`].filter(Boolean); let transactionRef = candidates.find(ref => !usedRefs.has(ref)); if (!transactionRef) transactionRef = `IMP-${params.institutionId.slice(0, 8)}-${norm.receiptNumber}-${crypto.randomBytes(3).toString("hex")}`; usedRefs.add(transactionRef);

        const remarksParts = [`Imported receipt ${norm.receiptNumber}`];
        if (norm.feeHeads.length > 0) remarksParts.push(norm.feeHeads.join(", "));
        if (norm.academicYear) remarksParts.push(`AY ${norm.academicYear}`);

        const paymentResult = await recordFeePayment(
          params.institutionId,
          {
            invoiceId,
            studentId,
            amount: norm.amount,
            paymentMethod: norm.paymentMode || "CASH",
            transactionRef,
            actorUserId: validActorUserId,
            actorDisplayName: norm.createdBy || params.actorDisplayName || undefined,
            collectedByNameOverride: norm.createdBy || params.actorDisplayName || null,
            confirmed: true,
            pendingVerification: false,
            paymentDate: norm.paymentDate,
            referenceDate: norm.paymentDate,
            verifiedAt: norm.paymentDate,
            referenceBank: norm.gatewaySource || undefined,
            paymentSource: "IMPORT",
            receiptNumberOverride: norm.receiptNumber,
            pdfUrlOverride: norm.receiptLinks[0] || null,
            gatewayOrderIdOverride: norm.gatewayPaymentId || null,
            remarks: remarksParts.join(" | "),
            particularsJson: {
              source: "IMPORT",
              receiptNumber: norm.receiptNumber,
              feeHeads: norm.feeHeads,
              academicYear: norm.academicYear,
              className: norm.className,
              gatewaySource: norm.gatewaySource || null,
              gatewayPaymentId: norm.gatewayPaymentId || null,
              referenceNo: norm.referenceNo || null,
              amountInWords: norm.amountInWords || null,
              collectedBy: norm.createdBy || null,
              receiptLinks: norm.receiptLinks,
            },
            suppressNotifications: true,
          },
          { tx, preloadedInvoice: invoiceRows.find((inv: any) => inv.id === invoiceId), invoiceLocked: lockedInvoices.has(invoiceId), transactionRefPrevalidated: true, auditActorAlreadyValidated: true }
        );
        const paidInvoice = invoiceRows.find((inv: any) => inv.id === invoiceId);
        if (paidInvoice) { paidInvoice.paidAmount = paymentResult.previousPaid + norm.amount; paidInvoice.outstandingAmount = paymentResult.remainingBalance; paidInvoice.status = paymentResult.remainingBalance <= 0 ? "PAID" : "PARTIAL"; }

        if (paymentResult.payment?.id) paymentIds.push(paymentResult.payment.id);
        if (paymentResult.receipt?.id) receiptIds.push(paymentResult.receipt.id);
        totalImportedPaise += norm.amountPaise;
       } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`Receipt ${norm.receiptNumber}: ${reason}`);
       }
      }

      if (typeof (tx as any).$executeRaw === "function") {
        try {
          await recordAuditLog(tx, {
            institutionId: params.institutionId,
            userId: validActorUserId || null,
            actorUserId: validActorUserId || null,
            action: "FEE_RECEIPT_IMPORT",
            entityType: "FEE_PAYMENT",
            entityId: paymentIds[0] || params.institutionId,
            newValuesJson: JSON.stringify({
              importedCount: paymentIds.length,
              skippedAlreadyImported,
              voidedSkipped: summary.voidedSkipped,
              blankSkipped: summary.blankSkipped,
              unmatchedCount: summary.unmatchedCount,
              totalImportedAmount: Math.round(totalImportedPaise) / 100,
            }),
          });
        } catch {
          // Ignore audit log failure in minimal test schemas without audit_logs
        }
      }
    },
    { timeout: 60000 }
  );

  return {
    importedCount: paymentIds.length,
    skippedAlreadyImported,
    voidedSkipped: summary.voidedSkipped,
    blankSkipped: summary.blankSkipped,
    invalidRows: summary.invalidRows,
    duplicateInFileCount: summary.duplicateInFileCount,
    unmatchedCount: summary.unmatchedCount,
    totalImportedAmount: Math.round(totalImportedPaise) / 100,
    paymentIds,
    receiptIds,
    invoiceIds,
    unmatchedRows: summary.unmatchedRows,
    summary,
  };
}
