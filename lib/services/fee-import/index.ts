import type { Workbook } from "exceljs";
import type {
  ExistingKeyIndex,
  ImportPlan,
  ParsedSheet,
  SheetImportConfig,
} from "./types";
import { applyColumnMapping, parseSheet } from "./parse";
import { buildPlan, buildStudentMatchIndex, emptyExistingKeyIndex, validateRows } from "./validate";
import { applyFeeImport, type AcademicContext } from "./apply";

export async function loadExistingKeyIndex(client: any, institutionId: string): Promise<ExistingKeyIndex> {
  const index = emptyExistingKeyIndex();
  const [students, receipts, invoices, payments] = await Promise.all([
    client.student.findMany({
      where: { institutionId },
      select: { admissionNumber: true, rollNumber: true, studentUniqueId: true },
    }),
    client.feeReceipt.findMany({ where: { institutionId }, select: { receiptNumber: true } }),
    client.feeInvoice.findMany({ where: { institutionId }, select: { invoiceNumber: true } }),
    client.feePayment.findMany({ where: { institutionId }, select: { transactionRef: true } }),
  ]);
  for (const s of students) {
    if (s.admissionNumber) index.admissionNumbers.add(String(s.admissionNumber).trim().toLowerCase());
    if (s.rollNumber) index.rollNumbers.add(String(s.rollNumber).trim().toLowerCase());
    if (s.studentUniqueId) index.studentUniqueIds.add(String(s.studentUniqueId).trim().toLowerCase());
  }
  for (const r of receipts) if (r.receiptNumber) index.receiptNumbers.add(String(r.receiptNumber).trim().toLowerCase());
  for (const i of invoices) if (i.invoiceNumber) index.invoiceNumbers.add(String(i.invoiceNumber).trim().toLowerCase());
  for (const p of payments) if (p.transactionRef) index.transactionRefs.add(String(p.transactionRef).trim().toLowerCase());
  return index;
}

export interface PreviewResult {
  plan: ImportPlan;
  parsed: ParsedSheet;
}

export function previewSheet(
  workbook: Workbook,
  config: SheetImportConfig,
  existing: ExistingKeyIndex,
  students: Array<{ id: string; admissionNumber?: string | null; rollNumber?: string | null; studentUniqueId?: string | null }>,
  institutionId: string
): PreviewResult {
  const parsed = parseSheet(workbook, config);
  const mapped = applyColumnMapping(parsed.rows, config.mapping);
  const validated = validateRows(config, mapped);
  const index = buildStudentMatchIndex(students);
  const plan = buildPlan(config, validated, existing, index, institutionId);
  return { plan, parsed };
}

export interface RunSheetParams {
  institutionId: string;
  actorUserId: string;
  config: SheetImportConfig;
  plan: ImportPlan;
  academicContext?: AcademicContext;
  mode?: "INVOICE_ONLY" | "INVOICE_WITH_PAYMENTS";
}

export async function runSheet(client: any, params: RunSheetParams) {
  return applyFeeImport(client, params);
}

export * from "./types";
export * from "./parse";
export * from "./validate";
export * from "./keys";
export * from "./errors";
export * from "./reconcile";
export * from "./config";
export * from "./apply";
export * from "./receipt-import";
export * from "./preview";