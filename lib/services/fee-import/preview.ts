import type { MappedFeeRow, ParsedSheet, ReceiptImportSummary, SheetImportConfig, ValidatedFeeRow, PlannedFeeRow, ImportPlan } from "./types";
import { parseSheet, applyColumnMapping, parseWorkbookBuffer, loadWorkbook, detectColumnMapping, normalizeImportCellValue } from "./parse";
import { validateRows, buildStudentMatchIndex, buildPlan, emptyExistingKeyIndex, type StudentMatchIndex } from "./validate";
import { reconcileImportedFee, parseImportedFeeAmount } from "./reconcile";
import { getSheetConfigs, getSheetConfig, PR101_SHEET_CONFIGS } from "./config";
import { combineReceiptSummaries, planReceiptWorkbook, type ReceiptMatchStudent } from "./receipt-import";
import ExcelJS from "exceljs";

export interface FeeImportPreviewSheet {
  sheetName: string;
  target: "STUDENT_FEE" | "RECEIPT" | "EXPENSE" | "IGNORED";
  totalRows: number;
  validRows: number;
  errorRows: number;
  duplicateRows: number;
  existingStudentRows: number;
  newStudentRows: number;
  totalFeeDemand: number;
  totalHistoricalPaid: number;
  totalOutstanding: number;
  studentBreakdown: {
    "1st PUC": { count: number; feeDemand: number; historicalPaid: number; outstanding: number };
    "2nd PUC": { count: number; feeDemand: number; historicalPaid: number; outstanding: number };
    Unknown: { count: number; feeDemand: number; historicalPaid: number; outstanding: number };
  };
  sampleRows: Array<{
    rowNumber: number;
    fullName: string;
    admissionNumber: string;
    rollNumber: string;
    academicFee: number | null;
    paidAmount: number | null;
    outstandingAmount: number | null;
    status: "VALID" | "ERROR" | "DUPLICATE_IN_FILE" | "EXISTING_STUDENT";
    errors: string[];
    pucClassification: "1st PUC" | "2nd PUC" | "Unknown";
  }>;
}

export interface FeeImportPreview {
  institutionId: string;
  fileName: string;
  generatedAt: string;
  sheets: FeeImportPreviewSheet[];
  summary: {
    totalSheets: number;
    processedSheets: number;
    totalStudents: number;
    totalFeeDemand: number;
    totalHistoricalPaid: number;
    totalOutstanding: number;
    byPuc: {
      "1st PUC": { students: number; feeDemand: number; historicalPaid: number; outstanding: number };
      "2nd PUC": { students: number; feeDemand: number; historicalPaid: number; outstanding: number };
      Unknown: { students: number; feeDemand: number; historicalPaid: number; outstanding: number };
    };
    receipts: {
      totalReceipts: number;
      totalReceiptAmount: number;
      byPuc: {
        "1st PUC": { count: number; amount: number };
        "2nd PUC": { count: number; amount: number };
      };
    };
    expenses: {
      totalExpenses: number;
      totalAmount: number;
    };
  };
  warnings: string[];
  receiptImport?: ReceiptImportSummary;
}

function classifyPuc(sheetName: string, row: MappedFeeRow): "1st PUC" | "2nd PUC" | "Unknown" {
  const name = sheetName.toLowerCase();
  if (name.includes("xi") || name.includes("11") || name.includes("1st") || name.includes("class xi")) {
    return "1st PUC";
  }
  if (name.includes("xii") || name.includes("12") || name.includes("2nd") || name.includes("class xii")) {
    return "2nd PUC";
  }
  // Fallback: check if admission number or roll number has patterns
  const adm = (row.admissionNumber || "").toUpperCase();
  const roll = (row.rollNumber || "").toUpperCase();
  if (adm.includes("XI") || adm.includes("11") || roll.includes("XI") || roll.includes("11")) return "1st PUC";
  if (adm.includes("XII") || adm.includes("12") || roll.includes("XII") || roll.includes("12")) return "2nd PUC";
  return "Unknown";
}

function getConfigForSheet(sheetName: string, configs: SheetImportConfig[]): SheetImportConfig | null {
  return configs.find((c) => c.sheetName.toLowerCase() === sheetName.toLowerCase()) ?? null;
}

async function buildPreviewForSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  config: SheetImportConfig,
  institutionId: string,
  existingStudents: Array<{ id: string; admissionNumber?: string | null; rollNumber?: string | null; studentUniqueId?: string | null; fullName?: string | null; phone?: string | null }>
): Promise<FeeImportPreviewSheet | null> {
  if (config.target === "IGNORED") return null;

  const parsed = parseSheet(workbook, config);
  const mapping = detectColumnMapping(parsed.headers);
  const mapped = applyColumnMapping(parsed.rows, mapping);
  const validated = validateRows(config, mapped);

  // Build student match index
  const studentIndex = buildStudentMatchIndex(existingStudents);

  // Build plan
  const existingKeys = emptyExistingKeyIndex();
  const plan = buildPlan(config, validated, existingKeys, studentIndex, institutionId);

  // Calculate totals
  let totalFeeDemand = 0;
  let totalHistoricalPaid = 0;
  let totalOutstanding = 0;
  let validRows = 0;
  let errorRows = 0;
  let duplicateRows = 0;
  let existingStudentRows = 0;
  let newStudentRows = 0;

  const studentBreakdown = {
    "1st PUC": { count: 0, feeDemand: 0, historicalPaid: 0, outstanding: 0 },
    "2nd PUC": { count: 0, feeDemand: 0, historicalPaid: 0, outstanding: 0 },
    "Unknown": { count: 0, feeDemand: 0, historicalPaid: 0, outstanding: 0 },
  };

  const sampleRows: FeeImportPreviewSheet["sampleRows"] = [];

  for (const v of validated) {
    const puc = classifyPuc(sheetName, v.data);

    if (v.status === "VALID") {
      validRows++;
      const fee = v.data.academicFee || 0;
      const paid = v.data.paidAmount || 0;
      const outstanding = v.data.outstandingAmount !== null ? v.data.outstandingAmount : (fee - paid);

      totalFeeDemand += fee;
      totalHistoricalPaid += paid;
      totalOutstanding += outstanding;

      studentBreakdown[puc].count++;
      studentBreakdown[puc].feeDemand += fee;
      studentBreakdown[puc].historicalPaid += paid;
      studentBreakdown[puc].outstanding += outstanding;

      // Check if existing student
      const matched = config.matchIdentifiers.some((id) => {
        const val = (v.data as any)[id];
        if (!val) return false;
        const map = id === "admissionNumber" ? studentIndex.byAdmission : id === "rollNumber" ? studentIndex.byRoll : studentIndex.byUniqueId;
        return map.has(val.trim().toLowerCase());
      });
      if (matched) {
        existingStudentRows++;
      } else {
        newStudentRows++;
      }
    } else if (v.status === "ERROR") {
      errorRows++;
    } else if (v.status === "DUPLICATE_IN_FILE") {
      duplicateRows++;
    }

    // Add to sample (first 10)
    if (sampleRows.length < 10) {
      sampleRows.push({
        rowNumber: v.rowNumber,
        fullName: v.data.fullName,
        admissionNumber: v.data.admissionNumber,
        rollNumber: v.data.rollNumber,
        academicFee: v.data.academicFee,
        paidAmount: v.data.paidAmount,
        outstandingAmount: v.data.outstandingAmount,
        status: v.status,
        errors: v.errors,
        pucClassification: puc,
      });
    }
  }

  return {
    sheetName,
    target: config.target,
    totalRows: parsed.rows.length,
    validRows,
    errorRows,
    duplicateRows,
    existingStudentRows,
    newStudentRows,
    totalFeeDemand,
    totalHistoricalPaid,
    totalOutstanding,
    studentBreakdown,
    sampleRows,
  };
}

async function buildReceiptPreview(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  config: SheetImportConfig,
  institutionId: string
): Promise<{ count: number; amount: number; puc: "1st PUC" | "2nd PUC" } | null> {
  if (config.target !== "RECEIPT") return null;

  const parsed = parseSheet(workbook, config);
  const mapping = detectColumnMapping(parsed.headers);
  const mapped = applyColumnMapping(parsed.rows, mapping);

  let count = 0;
  let amount = 0;
  const puc = sheetName.toLowerCase().includes("1st") || sheetName.toLowerCase().includes("xi") ? "1st PUC" : "2nd PUC";

  for (const row of mapped) {
    const paid = row.paidAmount;
    if (paid && paid > 0) {
      count++;
      amount += paid;
    }
  }

  return { count, amount, puc };
}

async function buildExpensePreview(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  config: SheetImportConfig
): Promise<{ count: number; amount: number } | null> {
  if (config.target !== "EXPENSE") return null;

  const parsed = parseSheet(workbook, config);
  const mapping = detectColumnMapping(parsed.headers);
  const mapped = applyColumnMapping(parsed.rows, mapping);

  let count = 0;
  let amount = 0;

  for (const row of mapped) {
    const expAmount = row.expenseAmount;
    if (expAmount && expAmount > 0) {
      count++;
      amount += expAmount;
    }
  }

  return { count, amount };
}

export async function generateFeeImportPreview(
  institutionId: string,
  fileBuffer: Buffer,
  fileName: string,
  existingStudents: Array<ReceiptMatchStudent & { admissionNumber?: string | null; rollNumber?: string | null; studentUniqueId?: string | null; phone?: string | null }> = [],
  customConfigs?: SheetImportConfig[],
  options?: {
    existingReceiptNumbers?: Set<string>;
    currentAcademicYearName?: string | null;
  }
): Promise<FeeImportPreview> {
  const workbook = await loadWorkbook(fileBuffer);
  const configs = customConfigs || getSheetConfigs();

  const sheetPreviews: FeeImportPreviewSheet[] = [];
  let totalStudents = 0;
  let totalFeeDemand = 0;
  let totalHistoricalPaid = 0;
  let totalOutstanding = 0;
  const byPuc = {
    "1st PUC": { students: 0, feeDemand: 0, historicalPaid: 0, outstanding: 0 },
    "2nd PUC": { students: 0, feeDemand: 0, historicalPaid: 0, outstanding: 0 },
    "Unknown": { students: 0, feeDemand: 0, historicalPaid: 0, outstanding: 0 },
  };
  let receipts1stPuc = { count: 0, amount: 0 };
  let receipts2ndPuc = { count: 0, amount: 0 };
  let expensesCount = 0;
  let expensesAmount = 0;
  const warnings: string[] = [];

  for (const config of configs) {
    if (config.target === "IGNORED") continue;

    if (config.target === "STUDENT_FEE") {
      if (!workbook.getWorksheet(config.sheetName)) continue;
      const preview = await buildPreviewForSheet(workbook, config.sheetName, config, institutionId, existingStudents);
      if (preview) {
        sheetPreviews.push(preview);
        totalStudents += preview.validRows;
        totalFeeDemand += preview.totalFeeDemand;
        totalHistoricalPaid += preview.totalHistoricalPaid;
        totalOutstanding += preview.totalOutstanding;

        // Aggregate by PUC
        for (const puc of ["1st PUC", "2nd PUC", "Unknown"] as const) {
          byPuc[puc].students += preview.studentBreakdown[puc].count;
          byPuc[puc].feeDemand += preview.studentBreakdown[puc].feeDemand;
          byPuc[puc].historicalPaid += preview.studentBreakdown[puc].historicalPaid;
          byPuc[puc].outstanding += preview.studentBreakdown[puc].outstanding;
        }

        // Warnings for zero-fee rows
        const zeroFeeRows = preview.sampleRows.filter((r) => r.academicFee === 0 || r.academicFee === null);
        if (zeroFeeRows.length > 0) {
          warnings.push(`${preview.sheetName}: ${zeroFeeRows.length} row(s) have zero or missing academic fee - will be quarantined for admin review`);
        }
      }
    } else if (config.target === "EXPENSE") {
      if (!workbook.getWorksheet(config.sheetName)) continue;
      const expensePreview = await buildExpensePreview(workbook, config.sheetName, config);
      if (expensePreview) {
        expensesCount = expensePreview.count;
        expensesAmount = expensePreview.amount;
      }
    }
  }

  const receiptPlans = planReceiptWorkbook(
    workbook,
    existingStudents,
    options?.existingReceiptNumbers ?? new Set<string>(),
    options?.currentAcademicYearName ?? null
  );
  const receiptImport = receiptPlans.length > 0 ? combineReceiptSummaries(receiptPlans) : undefined;
  for (const plan of receiptPlans) {
    const lowerName = plan.sheetName.toLowerCase();
    if (lowerName.includes("2nd") || lowerName.includes("xii")) {
      receipts2ndPuc = {
        count: receipts2ndPuc.count + plan.summary.validPayments,
        amount: Math.round((receipts2ndPuc.amount + plan.summary.totalAmount) * 100) / 100,
      };
    } else {
      receipts1stPuc = {
        count: receipts1stPuc.count + plan.summary.validPayments,
        amount: Math.round((receipts1stPuc.amount + plan.summary.totalAmount) * 100) / 100,
      };
    }
  }

  // Check for sheets not in config or dynamic receipt detection
  const configuredSheets = new Set(configs.map((c) => c.sheetName.toLowerCase()));
  const receiptSheetNames = new Set(receiptPlans.map((p) => p.sheetName.toLowerCase()));
  for (const sheet of workbook.worksheets) {
    const lower = sheet.name.toLowerCase();
    if (!configuredSheets.has(lower) && !receiptSheetNames.has(lower)) {
      warnings.push(`Worksheet "${sheet.name}" not recognized in import configuration - will be ignored`);
    }
  }

  return {
    institutionId,
    fileName,
    generatedAt: new Date().toISOString(),
    sheets: sheetPreviews,
    summary: {
      totalSheets: sheetPreviews.length + receiptPlans.length,
      processedSheets: sheetPreviews.filter((s) => s.target !== "IGNORED").length + receiptPlans.length,
      totalStudents,
      totalFeeDemand,
      totalHistoricalPaid,
      totalOutstanding,
      byPuc,
      receipts: {
        totalReceipts: receiptImport ? receiptImport.validPayments : receipts1stPuc.count + receipts2ndPuc.count,
        totalReceiptAmount: receiptImport ? receiptImport.totalAmount : receipts1stPuc.amount + receipts2ndPuc.amount,
        byPuc: {
          "1st PUC": receipts1stPuc,
          "2nd PUC": receipts2ndPuc,
        },
      },
      expenses: {
        totalExpenses: expensesCount,
        totalAmount: expensesAmount,
      },
    },
    warnings,
    ...(receiptImport ? { receiptImport } : {}),
  };
}

export async function previewFeeImportFromFile(
  institutionId: string,
  file: File,
  existingStudents: Array<{ id: string; admissionNumber?: string | null; rollNumber?: string | null; studentUniqueId?: string | null; fullName?: string | null; phone?: string | null }> = []
): Promise<FeeImportPreview> {
  const buffer = Buffer.from(await file.arrayBuffer());
  return generateFeeImportPreview(institutionId, buffer, file.name, existingStudents);
}