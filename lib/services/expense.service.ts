/**
 * ============================================================================
 * Expense Service (institution-scoped, reusable)
 * ----------------------------------------------------------------------------
 * Business rules:
 *  - Every operation is strictly scoped to the authenticated institutionId.
 *  - Approval (ExpenseStatus) and payment (ExpensePaymentStatus) are separate.
 *  - An expense can only be PAID after it is APPROVED.
 *  - Monetary values use Prisma.Decimal for precision.
 *  - Soft archiving only; archived rows are immutable until explicitly restored.
 * ============================================================================
 */

import { Prisma, ExpenseStatus, ExpensePaymentStatus, ExpensePaymentMode } from "@prisma/client";
import crypto from "crypto";
import db from "@/lib/db";
import { recordAudit } from "@/lib/services/audit.service";
import * as XLSX from "xlsx";

const AUDIT_ENTITY = "EXPENSE";

function httpError(status: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = status;
  return err;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function parsePositiveAmount(value: unknown): Prisma.Decimal {
  if (value === undefined || value === null || value === "") {
    throw httpError(400, "Amount is required and must be a positive number.");
  }
  let dec: Prisma.Decimal;
  try {
    dec = new Prisma.Decimal(value as any);
  } catch {
    throw httpError(400, "Amount must be a valid number.");
  }
  if (!dec.isFinite() || dec.lessThanOrEqualTo(0)) {
    throw httpError(400, "Amount must be greater than zero.");
  }
  // Enforce 2 decimal places, max 12 total digits (schema Decimal(12,2)).
  if (dec.decimalPlaces() > 2) {
    throw httpError(400, "Amount cannot have more than 2 decimal places.");
  }
  if (dec.abs().greaterThan(new Prisma.Decimal("9999999999.99"))) {
    throw httpError(400, "Amount exceeds the maximum allowed value.");
  }
  return dec;
}

function parseDate(value: unknown, field = "expenseDate"): Date {
  if (value === undefined || value === null || value === "") {
    throw httpError(400, `${field} is required.`);
  }
  const d = new Date(value as string);
  if (Number.isNaN(d.getTime())) {
    throw httpError(400, `${field} must be a valid date.`);
  }
  return d;
}

function parseEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
  fallback?: T
): T {
  if (value === undefined || value === null || value === "") {
    if (fallback) return fallback;
    throw httpError(400, `${field} is required.`);
  }
  const upper = String(value).toUpperCase() as T;
  if (!allowed.includes(upper)) {
    throw httpError(400, `${field} must be one of: ${allowed.join(", ")}.`);
  }
  return upper;
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw httpError(400, `${field} is required.`);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value).trim();
  return s === "" ? undefined : s;
}

function optionalEmail(value: unknown): string | undefined {
  const s = optionalString(value);
  if (!s) return undefined;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    throw httpError(400, "email must be a valid email address.");
  }
  return s;
}

async function assertCategoryInInstitution(institutionId: string, categoryId?: string | null) {
  if (!categoryId) return;
  const found = await db.expenseCategory.findFirst({
    where: { id: categoryId, institutionId },
    select: { id: true },
  });
  if (!found) {
    throw httpError(400, "categoryId does not belong to this institution.");
  }
}

async function assertVendorInInstitution(institutionId: string, vendorId?: string | null) {
  if (!vendorId) return;
  const found = await db.expenseVendor.findFirst({
    where: { id: vendorId, institutionId },
    select: { id: true },
  });
  if (!found) {
    throw httpError(400, "vendorId does not belong to this institution.");
  }
}

function buildExpenseWhere(institutionId: string, options: ListExpensesOptions): any {
  const where: any = { institutionId };
  if (!options.includeArchived) where.isArchived = false;
  if (options.status) where.status = options.status;
  if (options.paymentStatus) where.paymentStatus = options.paymentStatus;
  if (options.categoryId) where.categoryId = options.categoryId;
  if (options.vendorId) where.vendorId = options.vendorId;
  if (options.dateFrom || options.dateTo) {
    where.expenseDate = {};
    if (options.dateFrom) where.expenseDate.gte = options.dateFrom;
    if (options.dateTo) where.expenseDate.lte = options.dateTo;
  }
  if (options.search) {
    const q = options.search.trim();
    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { referenceNumber: { contains: q, mode: "insensitive" } },
        { notes: { contains: q, mode: "insensitive" } },
      ];
    }
  }
  return where;
}

const SORTABLE: Record<string, string> = {
  expenseDate: "expenseDate",
  amount: "amount",
  createdAt: "createdAt",
  title: "title",
  status: "status",
  paymentStatus: "paymentStatus",
};

export interface ListExpensesOptions {
  page?: number;
  limit?: number;
  search?: string;
  status?: ExpenseStatus;
  paymentStatus?: ExpensePaymentStatus;
  categoryId?: string;
  vendorId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  includeArchived?: boolean;
  sortBy?: string;
  sortDir?: "asc" | "desc";
}

export async function listExpenses(institutionId: string, options: ListExpensesOptions = {}) {
  const page = Math.max(1, Math.floor(options.page || 1));
  const limit = Math.min(200, Math.max(1, Math.floor(options.limit || 20)));
  const where = buildExpenseWhere(institutionId, options);
  const sortField = SORTABLE[options.sortBy || ""] || "expenseDate";
  const sortDir = options.sortDir === "asc" ? "asc" : "desc";

  const [total, data] = await Promise.all([
    db.expense.count({ where }),
    db.expense.findMany({
      where,
      orderBy: [{ [sortField]: sortDir }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: { category: true, vendor: true },
    }),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getExpenseById(institutionId: string, id: string) {
  const expense = await db.expense.findFirst({
    where: { id, institutionId },
    include: { category: true, vendor: true },
  });
  if (!expense) throw httpError(404, "Expense not found in this institution.");
  return expense;
}

export interface ExpenseWorkbookPreviewRow {
  sourceRow: number;
  vendorName: string;
  referenceNumber: string;
  title: string;
  amount: string;
  expenseDate: string;
  categoryName?: string;
  paymentMode?: string;
  notes?: string;
  status: "VALID" | "DUPLICATE" | "INVALID";
  reason: string;
}

const FORMULA_LEADING_RE = /^[=+\-@\t\r]+/;

function sanitizeSpreadsheetText(value: unknown, maxLen = 300): string {
  const collapsed = String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .trim();
  const stripped = collapsed.replace(FORMULA_LEADING_RE, "").trim();
  return stripped.slice(0, maxLen);
}

function normalizeWorkbookHeader(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function parseWorkbookAmount(value: unknown): string | null {
  const cleaned = String(value ?? "")
    .replace(/[₹$€£,\s]/g, "")
    .replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (amount > 9999999999.99) return null;
  const rounded = Math.round(amount * 100) / 100;
  if (Math.abs(amount - rounded) > 1e-6) return null;
  return amount.toFixed(2);
}

function parseWorkbookDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    if (year < 1970 || year > 2100) return null;
    return value.toISOString().slice(0, 10);
  }
  const text = String(value ?? "").trim();
  if (!text) return null;
  const ddmmyyyy = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (ddmmyyyy) {
    const [, dd, mm, yyyy] = ddmmyyyy;
    const yNum = Number(yyyy);
    if (yNum < 1970 || yNum > 2100) return null;
    const date = new Date(Date.UTC(yNum, Number(mm) - 1, Number(dd)));
    if (
      date.getUTCFullYear() === yNum &&
      date.getUTCMonth() === Number(mm) - 1 &&
      date.getUTCDate() === Number(dd)
    ) {
      return date.toISOString().slice(0, 10);
    }
    return null;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getUTCFullYear();
  if (y < 1970 || y > 2100) return null;
  return parsed.toISOString().slice(0, 10);
}

function normalizeImportPaymentMode(value: unknown): ExpensePaymentMode | null {
  const cleaned = sanitizeSpreadsheetText(value, 40).toUpperCase().replace(/[\s-]+/g, "_");
  if (!cleaned) return ExpensePaymentMode.UNKNOWN;
  if ((Object.values(ExpensePaymentMode) as string[]).includes(cleaned)) {
    return cleaned as ExpensePaymentMode;
  }
  if (cleaned === "BANK_TRANSFER" || cleaned === "NEFT" || cleaned === "RTGS" || cleaned === "IMPS") {
    return ExpensePaymentMode.NET_BANKING;
  }
  if (cleaned === "CREDIT_CARD" || cleaned === "DEBIT_CARD") {
    return ExpensePaymentMode.CARD;
  }
  if (cleaned === "CHECK") return ExpensePaymentMode.CHEQUE;
  return null;
}

function buildExpenseDuplicateKey(params: {
  vendorName: string;
  referenceNumber: string;
  amount: string | number;
  expenseDate: string;
  title?: string;
}): string {
  const v = params.vendorName.trim().toLowerCase();
  const ref = params.referenceNumber.trim().toLowerCase();
  const amt = Number(params.amount).toFixed(2);
  const dt = params.expenseDate.slice(0, 10);
  const titleKey = ref ? "" : (params.title || "").trim().toLowerCase();
  return [v, ref, amt, dt, titleKey].join("|");
}

export function buildExpenseImportTemplateWorkbook(): Buffer {
  const wb = XLSX.utils.book_new();
  const rows = [
    ["Vendor Name", "Title", "Category", "Amount", "Expense Date", "Payment Mode", "Reference Number", "Notes"],
    ["Acme Stationers", "Exam Answer Booklets", "Academic Supplies", "4500.00", "2026-07-01", "UPI", "INV-2026-101", "First batch delivery"],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Expenses");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export async function previewExpenseWorkbook(institutionId: string, buffer: Buffer) {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, raw: false });
  } catch {
    throw httpError(400, "Could not read the uploaded Excel workbook.");
  }

  let worksheetName = "Expenses";
  let sheet = workbook.Sheets["Expenses"];
  if (!sheet) {
    if (workbook.SheetNames.length === 1) {
      worksheetName = workbook.SheetNames[0];
      sheet = workbook.Sheets[worksheetName];
    } else if (workbook.SheetNames.length > 1) {
      throw httpError(
        400,
        `Workbook has multiple sheets (${workbook.SheetNames.join(", ")}) without an "Expenses" worksheet. Rename your target sheet to "Expenses" or upload a single-sheet workbook.`
      );
    }
  }
  if (!sheet) {
    throw httpError(400, 'Workbook does not contain an "Expenses" or usable worksheet.');
  }

  const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(
    sheet,
    { header: 1, defval: "", raw: false, blankrows: false }
  );
  if (matrix.length === 0) {
    throw httpError(400, `The ${worksheetName} worksheet is empty.`);
  }

  let headerRowIndex = -1;
  let columnMap: Record<
    "vendor" | "reference" | "amount" | "date" | "category" | "paymentMode" | "title" | "notes",
    number
  > | null = null;

  for (let r = 0; r < Math.min(matrix.length, 25); r++) {
    const normalized = matrix[r].map(normalizeWorkbookHeader);
    const vendor = normalized.findIndex((h) => h.includes("vendor") || h === "name" || h.includes("payee"));
    const reference = normalized.findIndex((h) => h.includes("reference") || h === "ref" || h.includes("refno") || h.includes("invoiceno"));
    const amount = normalized.findIndex((h) => h.includes("amount") || h.includes("fee") || h === "total");
    const date = normalized.findIndex((h) => h === "date" || h.includes("expensedate") || h.includes("billdate"));
    const category = normalized.findIndex((h) => h.includes("category"));
    const paymentMode = normalized.findIndex((h) => h.includes("paymentmode") || h === "mode" || h === "paymentmethod");
    const title = normalized.findIndex((h) => h === "title" || h === "description" || h.includes("particular"));
    const notes = normalized.findIndex((h) => h === "notes" || h === "remarks" || h === "remark");

    if (vendor >= 0 && amount >= 0 && date >= 0) {
      headerRowIndex = r;
      columnMap = {
        vendor,
        reference: reference >= 0 ? reference : -1,
        amount,
        date,
        category: category >= 0 ? category : -1,
        paymentMode: paymentMode >= 0 ? paymentMode : -1,
        title: title >= 0 ? title : -1,
        notes: notes >= 0 ? notes : -1,
      };
      break;
    }
  }
  if (headerRowIndex < 0 || !columnMap) {
    throw httpError(
      400,
      `Could not identify Vendor Name, Amount, and Date columns in the "${worksheetName}" worksheet.`
    );
  }

  const existing = await db.expense.findMany({
    where: { institutionId, isArchived: false },
    include: { vendor: true },
  });

  const duplicateKeys = new Set(
    existing.map((expense) =>
      buildExpenseDuplicateKey({
        vendorName: expense.vendor?.name || "",
        referenceNumber: expense.referenceNumber || "",
        amount: expense.amount.toString(),
        expenseDate: expense.expenseDate.toISOString(),
        title: expense.title,
      })
    )
  );

  const rows: ExpenseWorkbookPreviewRow[] = [];
  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const values = matrix[r];
    const vendorName = sanitizeSpreadsheetText(values[columnMap.vendor], 160);
    const referenceNumber = columnMap.reference >= 0 ? sanitizeSpreadsheetText(values[columnMap.reference], 120) : "";
    const explicitTitle = columnMap.title >= 0 ? sanitizeSpreadsheetText(values[columnMap.title], 200) : "";
    const categoryName = columnMap.category >= 0 ? sanitizeSpreadsheetText(values[columnMap.category], 120) : "";
    const rawPaymentMode = columnMap.paymentMode >= 0 ? sanitizeSpreadsheetText(values[columnMap.paymentMode], 40) : "";
    const notes = columnMap.notes >= 0 ? sanitizeSpreadsheetText(values[columnMap.notes], 500) : "";
    const amount = parseWorkbookAmount(values[columnMap.amount]);
    const expenseDate = parseWorkbookDate(values[columnMap.date]);
    const resolvedPaymentMode = normalizeImportPaymentMode(rawPaymentMode);

    if (!vendorName && !referenceNumber && !explicitTitle && !amount && !expenseDate) continue;
    if (/^(total|subtotal|grand total)/i.test(vendorName) || /^(total|subtotal|grand total)/i.test(referenceNumber)) continue;

    const title = explicitTitle || referenceNumber || vendorName;

    if (!vendorName) {
      rows.push({
        sourceRow: r + 1,
        vendorName: "",
        referenceNumber,
        title,
        categoryName,
        paymentMode: rawPaymentMode || "UNKNOWN",
        notes,
        amount: amount || "",
        expenseDate: expenseDate || "",
        status: "INVALID",
        reason: "Vendor Name is required.",
      });
      continue;
    }
    if (!amount) {
      rows.push({
        sourceRow: r + 1,
        vendorName,
        referenceNumber,
        title,
        categoryName,
        paymentMode: rawPaymentMode || "UNKNOWN",
        notes,
        amount: "",
        expenseDate: expenseDate || "",
        status: "INVALID",
        reason: "Amount is missing, non-positive, or exceeds 2 decimal places.",
      });
      continue;
    }
    if (!expenseDate) {
      rows.push({
        sourceRow: r + 1,
        vendorName,
        referenceNumber,
        title,
        categoryName,
        paymentMode: rawPaymentMode || "UNKNOWN",
        notes,
        amount,
        expenseDate: "",
        status: "INVALID",
        reason: "Expense date is missing or invalid.",
      });
      continue;
    }
    if (resolvedPaymentMode === null) {
      rows.push({
        sourceRow: r + 1,
        vendorName,
        referenceNumber,
        title,
        categoryName,
        paymentMode: rawPaymentMode,
        notes,
        amount,
        expenseDate,
        status: "INVALID",
        reason: `Unsupported payment mode "${rawPaymentMode}". Use CASH, UPI, CARD, NET_BANKING, CHEQUE, or leave blank.`,
      });
      continue;
    }

    const key = buildExpenseDuplicateKey({
      vendorName,
      referenceNumber,
      amount,
      expenseDate,
      title,
    });
    if (duplicateKeys.has(key)) {
      rows.push({
        sourceRow: r + 1,
        vendorName,
        referenceNumber,
        title,
        categoryName,
        paymentMode: resolvedPaymentMode,
        notes,
        amount,
        expenseDate,
        status: "DUPLICATE",
        reason: "A matching expense already exists or is duplicated in this file.",
      });
    } else {
      duplicateKeys.add(key);
      rows.push({
        sourceRow: r + 1,
        vendorName,
        referenceNumber,
        title,
        categoryName,
        paymentMode: resolvedPaymentMode,
        notes,
        amount,
        expenseDate,
        status: "VALID",
        reason: "",
      });
    }
  }

  return {
    fileName: "",
    worksheetName,
    headerRow: headerRowIndex + 1,
    rows,
  };
}

export async function importExpenseWorkbook(
  institutionId: string,
  actorUserId: string | undefined,
  rows: ExpenseWorkbookPreviewRow[]
) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw httpError(400, "No expense rows were provided.");
  }
  if (rows.length > 10000) {
    throw httpError(400, "A maximum of 10,000 expense rows can be imported at once.");
  }

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  const failures: Array<{ sourceRow: number; reason: string }> = [];

  await db.$transaction(async (tx) => {
    const seenKeys = new Set<string>();
    const categories = await tx.expenseCategory.findMany({
      where: { institutionId, isActive: true },
      select: { id: true, name: true },
    });
    const categoryByName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));

    for (const row of rows) {
      try {
        // Server never trusts client row.status for skipping validation: invalid/duplicate preview rows
        // still get skipped cleanly, while anything claiming VALID is strictly re-validated below.
        if (row?.status === "DUPLICATE" || row?.status === "INVALID") {
          skipped++;
          continue;
        }
        if (!row || typeof row !== "object") {
          failed++;
          failures.push({ sourceRow: 0, reason: "Malformed expense row payload." });
          continue;
        }

        const vendorName = sanitizeSpreadsheetText(row.vendorName, 160);
        const referenceNumber = sanitizeSpreadsheetText(row.referenceNumber, 120);
        const rawTitle = sanitizeSpreadsheetText(row.title, 200);
        const categoryName = sanitizeSpreadsheetText(row.categoryName, 120);
        const notes = sanitizeSpreadsheetText(row.notes, 500);
        const normalizedAmount = parseWorkbookAmount(row.amount);
        const normalizedDate = parseWorkbookDate(row.expenseDate);
        const paymentMode = normalizeImportPaymentMode(row.paymentMode);

        if (!vendorName) {
          failed++;
          failures.push({ sourceRow: Number(row.sourceRow) || 0, reason: "Vendor Name is required." });
          continue;
        }
        if (!normalizedAmount) {
          failed++;
          failures.push({ sourceRow: Number(row.sourceRow) || 0, reason: "Amount is invalid or non-positive." });
          continue;
        }
        if (!normalizedDate) {
          failed++;
          failures.push({ sourceRow: Number(row.sourceRow) || 0, reason: "Expense date is invalid." });
          continue;
        }
        if (paymentMode === null) {
          failed++;
          failures.push({ sourceRow: Number(row.sourceRow) || 0, reason: "Invalid payment mode." });
          continue;
        }

        const amount = parsePositiveAmount(normalizedAmount);
        const expenseDate = parseDate(normalizedDate);
        const resolvedTitle = rawTitle || referenceNumber || vendorName;

        const batchKey = buildExpenseDuplicateKey({
          vendorName,
          referenceNumber,
          amount: normalizedAmount,
          expenseDate: normalizedDate,
          title: resolvedTitle,
        });
        if (seenKeys.has(batchKey)) {
          skipped++;
          continue;
        }

        let vendor = await tx.expenseVendor.findFirst({
          where: { institutionId, name: { equals: vendorName, mode: "insensitive" } },
        });
        if (!vendor) {
          vendor = await tx.expenseVendor.create({
            data: { institutionId, name: vendorName, isActive: true },
          });
        }

        const existing = await tx.expense.findFirst({
          where: {
            institutionId,
            vendorId: vendor.id,
            expenseDate,
            amount,
            ...(referenceNumber
              ? { referenceNumber }
              : { referenceNumber: null, title: resolvedTitle }),
            isArchived: false,
          },
        });
        if (existing) {
          seenKeys.add(batchKey);
          skipped++;
          continue;
        }

        let resolvedCategoryId: string | null = null;
        if (categoryName) {
          const existingCatId = categoryByName.get(categoryName.toLowerCase());
          if (existingCatId) {
            resolvedCategoryId = existingCatId;
          } else {
            const codeBase =
              categoryName
                .toUpperCase()
                .replace(/[^A-Z0-9]+/g, "_")
                .replace(/^_|_$/g, "")
                .slice(0, 20) || "IMPORTED";
            const createdCat = await tx.expenseCategory.create({
              data: {
                institutionId,
                name: categoryName,
                code: `${codeBase}_${Date.now().toString().slice(-4)}`,
                isActive: true,
              },
            });
            resolvedCategoryId = createdCat.id;
            categoryByName.set(categoryName.toLowerCase(), createdCat.id);
          }
        }

        await tx.expense.create({
          data: {
            institutionId,
            vendorId: vendor.id,
            categoryId: resolvedCategoryId,
            title: resolvedTitle,
            amount,
            currency: "INR",
            expenseDate,
            referenceNumber: referenceNumber || null,
            notes: notes || "Imported from Excel worksheet.",
            status: ExpenseStatus.PENDING,
            paymentStatus: ExpensePaymentStatus.UNPAID,
            paymentMode,
            createdBy: actorUserId || null,
          },
        });
        seenKeys.add(batchKey);
        imported++;
      } catch (error) {
        failed++;
        failures.push({
          sourceRow: Number(row?.sourceRow) || 0,
          reason: error instanceof Error ? error.message : "Expense row could not be imported.",
        });
      }
    }
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "IMPORT",
    entityType: AUDIT_ENTITY,
    entityId: crypto.randomUUID(),
    newValues: { imported, skipped, failed, source: "Excel worksheet" },
  }).catch(() => {});

  return { imported, skipped, failed, failures };
}

export interface CreateExpenseInput {
  title?: unknown;
  description?: unknown;
  amount?: unknown;
  currency?: unknown;
  expenseDate?: unknown;
  paymentMode?: unknown;
  categoryId?: unknown;
  vendorId?: unknown;
  referenceNumber?: unknown;
  attachmentUrl?: unknown;
  notes?: unknown;
}

export async function createExpense(
  institutionId: string,
  actorUserId: string | undefined,
  input: CreateExpenseInput
) {
  const title = requireNonEmptyString(input.title, "title");
  const amount = parsePositiveAmount(input.amount);
  const expenseDate = parseDate(input.expenseDate);
  const currency = (optionalString(input.currency) || "INR").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw httpError(400, "currency must be a 3-letter ISO code.");
  }
  const paymentMode = parseEnum<ExpensePaymentMode>(
    input.paymentMode,
    Object.values(ExpensePaymentMode),
    "paymentMode",
    ExpensePaymentMode.UNKNOWN
  );
  const categoryId = optionalString(input.categoryId);
  const vendorId = optionalString(input.vendorId);
  await assertCategoryInInstitution(institutionId, categoryId);
  await assertVendorInInstitution(institutionId, vendorId);

  const created = await db.$transaction(async (tx) => {
    return tx.expense.create({
      data: {
        institutionId,
        title,
        description: optionalString(input.description),
        amount,
        currency,
        expenseDate,
        paymentMode,
        categoryId: categoryId || null,
        vendorId: vendorId || null,
        referenceNumber: optionalString(input.referenceNumber),
        attachmentUrl: optionalString(input.attachmentUrl),
        notes: optionalString(input.notes),
        status: ExpenseStatus.PENDING,
        paymentStatus: ExpensePaymentStatus.UNPAID,
        createdBy: actorUserId || null,
      },
      include: { category: true, vendor: true },
    });
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "CREATE",
    entityType: AUDIT_ENTITY,
    entityId: created.id,
    newValues: { title, amount: amount.toString(), status: created.status, paymentStatus: created.paymentStatus },
  });

  return created;
}

export interface UpdateExpenseInput {
  title?: unknown;
  description?: unknown;
  amount?: unknown;
  currency?: unknown;
  expenseDate?: unknown;
  paymentMode?: unknown;
  categoryId?: unknown;
  vendorId?: unknown;
  referenceNumber?: unknown;
  attachmentUrl?: unknown;
  notes?: unknown;
  restore?: unknown;
}

export async function updateExpense(
  institutionId: string,
  actorUserId: string | undefined,
  id: string,
  input: UpdateExpenseInput
) {
  const existing = await db.expense.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Expense not found in this institution.");

  const restore = input.restore === true;
  if (existing.isArchived && !restore) {
    throw httpError(400, "Archived expenses cannot be updated. Restore it first through an authorized workflow.");
  }

  const data: any = {};
  if (input.title !== undefined) data.title = requireNonEmptyString(input.title, "title");
  if (input.amount !== undefined) data.amount = parsePositiveAmount(input.amount);
  if (input.expenseDate !== undefined) data.expenseDate = parseDate(input.expenseDate);
  if (input.currency !== undefined) {
    const currency = String(input.currency).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw httpError(400, "currency must be a 3-letter ISO code.");
    data.currency = currency;
  }
  if (input.paymentMode !== undefined) {
    data.paymentMode = parseEnum<ExpensePaymentMode>(
      input.paymentMode,
      Object.values(ExpensePaymentMode),
      "paymentMode"
    );
  }
  if (input.categoryId !== undefined) {
    data.categoryId = optionalString(input.categoryId) || null;
    await assertCategoryInInstitution(institutionId, data.categoryId);
  }
  if (input.vendorId !== undefined) {
    data.vendorId = optionalString(input.vendorId) || null;
    await assertVendorInInstitution(institutionId, data.vendorId);
  }
  if (input.description !== undefined) data.description = optionalString(input.description);
  if (input.referenceNumber !== undefined) data.referenceNumber = optionalString(input.referenceNumber);
  if (input.attachmentUrl !== undefined) data.attachmentUrl = optionalString(input.attachmentUrl);
  if (input.notes !== undefined) data.notes = optionalString(input.notes);
  if (restore) data.isArchived = false;

  // Status / paymentStatus are intentionally NOT updatable through generic PATCH.
  if (Object.keys(data).length === 0) {
    throw httpError(400, "No updatable fields provided.");
  }

  const updated = await db.$transaction(async (tx) => {
    return tx.expense.update({ where: { id }, data, include: { category: true, vendor: true } });
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "UPDATE",
    entityType: AUDIT_ENTITY,
    entityId: id,
    oldValues: { title: existing.title, amount: existing.amount.toString(), status: existing.status },
    newValues: { ...data, amount: data.amount ? data.amount.toString() : existing.amount.toString() },
  });

  return updated;
}

export async function approveExpense(institutionId: string, actorUserId: string | undefined, id: string) {
  const existing = await db.expense.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Expense not found in this institution.");
  if (existing.isArchived) throw httpError(400, "Archived expenses cannot be approved.");
  if (existing.status !== ExpenseStatus.PENDING) {
    throw httpError(409, `Only PENDING expenses can be approved. Current status: ${existing.status}.`);
  }

  const updated = await db.$transaction(async (tx) => {
    return tx.expense.update({
      where: { id },
      data: {
        status: ExpenseStatus.APPROVED,
        approvedBy: actorUserId || null,
        approvedAt: new Date(),
      },
      include: { category: true, vendor: true },
    });
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "APPROVE",
    entityType: AUDIT_ENTITY,
    entityId: id,
    oldValues: { status: existing.status },
    newValues: { status: updated.status, approvedBy: actorUserId || null },
  });

  return updated;
}

export async function rejectExpense(institutionId: string, actorUserId: string | undefined, id: string, reason?: unknown) {
  const existing = await db.expense.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Expense not found in this institution.");
  if (existing.isArchived) throw httpError(400, "Archived expenses cannot be rejected.");
  if (existing.status !== ExpenseStatus.PENDING) {
    throw httpError(409, `Only PENDING expenses can be rejected. Current status: ${existing.status}.`);
  }

  const updated = await db.$transaction(async (tx) => {
    return tx.expense.update({
      where: { id },
      data: {
        status: ExpenseStatus.REJECTED,
        approvedBy: actorUserId || null,
        approvedAt: new Date(),
        notes: optionalString(reason) || existing.notes,
      },
      include: { category: true, vendor: true },
    });
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "REJECT",
    entityType: AUDIT_ENTITY,
    entityId: id,
    oldValues: { status: existing.status },
    newValues: { status: updated.status, reason: optionalString(reason) || null },
  });

  return updated;
}

export async function markExpensePaid(
  institutionId: string,
  actorUserId: string | undefined,
  id: string,
  input: { paymentMode?: unknown; referenceNumber?: unknown } = {}
) {
  const existing = await db.expense.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Expense not found in this institution.");
  if (existing.isArchived) throw httpError(400, "Archived expenses cannot be marked paid.");
  if (existing.status !== ExpenseStatus.APPROVED) {
    throw httpError(409, "Only APPROVED expenses can be marked paid.");
  }
  if (existing.paymentStatus === ExpensePaymentStatus.PAID) {
    throw httpError(409, "Expense is already marked paid.");
  }

  const data: any = {
    paymentStatus: ExpensePaymentStatus.PAID,
    paidBy: actorUserId || null,
    paidAt: new Date(),
  };
  if (input.paymentMode !== undefined) {
    data.paymentMode = parseEnum<ExpensePaymentMode>(
      input.paymentMode,
      Object.values(ExpensePaymentMode),
      "paymentMode"
    );
  }
  if (input.referenceNumber !== undefined) {
    data.referenceNumber = optionalString(input.referenceNumber);
  }

  const updated = await db.$transaction(async (tx) => {
    return tx.expense.update({ where: { id }, data, include: { category: true, vendor: true } });
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "MARK_PAID",
    entityType: AUDIT_ENTITY,
    entityId: id,
    oldValues: { paymentStatus: existing.paymentStatus },
    newValues: { paymentStatus: updated.paymentStatus, paidBy: actorUserId || null },
  });

  return updated;
}

export async function archiveExpense(institutionId: string, actorUserId: string | undefined, id: string) {
  const existing = await db.expense.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Expense not found in this institution.");
  if (existing.isArchived) throw httpError(409, "Expense is already archived.");

  const updated = await db.$transaction(async (tx) => {
    return tx.expense.update({ where: { id }, data: { isArchived: true } });
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "ARCHIVE",
    entityType: AUDIT_ENTITY,
    entityId: id,
    oldValues: { isArchived: existing.isArchived },
    newValues: { isArchived: true },
  });

  return updated;
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listCategories(institutionId: string, includeInactive = false) {
  return db.expenseCategory.findMany({
    where: { institutionId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { name: "asc" },
  });
}

export interface CategoryInput {
  name?: unknown;
  code?: unknown;
  description?: unknown;
}

export async function createCategory(institutionId: string, actorUserId: string | undefined, input: CategoryInput) {
  const name = requireNonEmptyString(input.name, "name");
  const code = requireNonEmptyString(input.code, "code").toUpperCase();
  const dup = await db.expenseCategory.findFirst({ where: { institutionId, code } });
  if (dup) throw httpError(409, "A category with this code already exists.");

  const created = await db.expenseCategory.create({
    data: { institutionId, name, code, description: optionalString(input.description) },
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "CREATE",
    entityType: "EXPENSE_CATEGORY",
    entityId: created.id,
    newValues: { name, code },
  });
  return created;
}

export async function updateCategory(
  institutionId: string,
  actorUserId: string | undefined,
  id: string,
  input: CategoryInput & { isActive?: unknown }
) {
  const existing = await db.expenseCategory.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Category not found in this institution.");

  const data: any = {};
  if (input.name !== undefined) data.name = requireNonEmptyString(input.name, "name");
  if (input.code !== undefined) {
    const code = requireNonEmptyString(input.code, "code").toUpperCase();
    if (code !== existing.code) {
      const dup = await db.expenseCategory.findFirst({ where: { institutionId, code, id: { not: id } } });
      if (dup) throw httpError(409, "A category with this code already exists.");
    }
    data.code = code;
  }
  if (input.description !== undefined) data.description = optionalString(input.description);
  if (input.isActive !== undefined) data.isActive = input.isActive === true;
  if (Object.keys(data).length === 0) throw httpError(400, "No updatable fields provided.");

  const updated = await db.expenseCategory.update({ where: { id }, data });
  await recordAudit({
    institutionId,
    actorUserId,
    action: "UPDATE",
    entityType: "EXPENSE_CATEGORY",
    entityId: id,
    oldValues: { name: existing.name, code: existing.code, isActive: existing.isActive },
    newValues: data,
  });
  return updated;
}

export async function archiveCategory(institutionId: string, actorUserId: string | undefined, id: string) {
  const existing = await db.expenseCategory.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Category not found in this institution.");
  const updated = await db.expenseCategory.update({ where: { id }, data: { isActive: false } });
  await recordAudit({
    institutionId,
    actorUserId,
    action: "ARCHIVE",
    entityType: "EXPENSE_CATEGORY",
    entityId: id,
    oldValues: { isActive: existing.isActive },
    newValues: { isActive: false },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------

export async function listVendors(institutionId: string, includeInactive = false) {
  return db.expenseVendor.findMany({
    where: { institutionId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { name: "asc" },
  });
}

export interface VendorInput {
  name?: unknown;
  contactPerson?: unknown;
  phone?: unknown;
  email?: unknown;
}

export async function createVendor(institutionId: string, actorUserId: string | undefined, input: VendorInput) {
  const name = requireNonEmptyString(input.name, "name");
  const dup = await db.expenseVendor.findFirst({ where: { institutionId, name } });
  if (dup) throw httpError(409, "A vendor with this name already exists.");

  const created = await db.expenseVendor.create({
    data: {
      institutionId,
      name,
      contactPerson: optionalString(input.contactPerson),
      phone: optionalString(input.phone),
      email: optionalEmail(input.email),
    },
  });

  await recordAudit({
    institutionId,
    actorUserId,
    action: "CREATE",
    entityType: "EXPENSE_VENDOR",
    entityId: created.id,
    newValues: { name },
  });
  return created;
}

export async function updateVendor(
  institutionId: string,
  actorUserId: string | undefined,
  id: string,
  input: VendorInput & { isActive?: unknown }
) {
  const existing = await db.expenseVendor.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Vendor not found in this institution.");

  const data: any = {};
  if (input.name !== undefined) {
    const name = requireNonEmptyString(input.name, "name");
    if (name !== existing.name) {
      const dup = await db.expenseVendor.findFirst({ where: { institutionId, name, id: { not: id } } });
      if (dup) throw httpError(409, "A vendor with this name already exists.");
    }
    data.name = name;
  }
  if (input.contactPerson !== undefined) data.contactPerson = optionalString(input.contactPerson);
  if (input.phone !== undefined) data.phone = optionalString(input.phone);
  if (input.email !== undefined) data.email = optionalEmail(input.email);
  if (input.isActive !== undefined) data.isActive = input.isActive === true;
  if (Object.keys(data).length === 0) throw httpError(400, "No updatable fields provided.");

  const updated = await db.expenseVendor.update({ where: { id }, data });
  await recordAudit({
    institutionId,
    actorUserId,
    action: "UPDATE",
    entityType: "EXPENSE_VENDOR",
    entityId: id,
    oldValues: { name: existing.name, isActive: existing.isActive },
    newValues: data,
  });
  return updated;
}

export async function archiveVendor(institutionId: string, actorUserId: string | undefined, id: string) {
  const existing = await db.expenseVendor.findFirst({ where: { id, institutionId } });
  if (!existing) throw httpError(404, "Vendor not found in this institution.");
  const updated = await db.expenseVendor.update({ where: { id }, data: { isActive: false } });
  await recordAudit({
    institutionId,
    actorUserId,
    action: "ARCHIVE",
    entityType: "EXPENSE_VENDOR",
    entityId: id,
    oldValues: { isActive: existing.isActive },
    newValues: { isActive: false },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface ExpenseReport {
  summary: {
    total: string;
    pendingApproval: string;
    approvedUnpaid: string;
    paid: string;
    count: number;
  };
  monthly: { month: string; total: string }[];
  byCategory: { categoryId: string | null; name: string; total: string }[];
  byVendor: { vendorId: string | null; name: string; total: string }[];
}

export async function getExpenseReport(institutionId: string, options: ListExpensesOptions = {}): Promise<ExpenseReport> {
  const baseWhere = buildExpenseWhere(institutionId, { ...options, includeArchived: false });

  const rows = await db.expense.findMany({
    where: baseWhere,
    select: {
      amount: true,
      status: true,
      paymentStatus: true,
      expenseDate: true,
      categoryId: true,
      vendorId: true,
      category: { select: { name: true } },
      vendor: { select: { name: true } },
    },
  });

  let total = new Prisma.Decimal(0);
  let pendingApproval = new Prisma.Decimal(0);
  let approvedUnpaid = new Prisma.Decimal(0);
  let paid = new Prisma.Decimal(0);
  const monthlyMap = new Map<string, Prisma.Decimal>();
  const categoryMap = new Map<string, Prisma.Decimal>();
  const vendorMap = new Map<string, Prisma.Decimal>();

  for (const r of rows) {
    const amt = new Prisma.Decimal(r.amount);
    total = total.add(amt);
    if (r.status === ExpenseStatus.PENDING) pendingApproval = pendingApproval.add(amt);
    if (r.status === ExpenseStatus.APPROVED && r.paymentStatus === ExpensePaymentStatus.UNPAID) approvedUnpaid = approvedUnpaid.add(amt);
    if (r.paymentStatus === ExpensePaymentStatus.PAID) paid = paid.add(amt);

    const month = `${r.expenseDate.getUTCFullYear()}-${String(r.expenseDate.getUTCMonth() + 1).padStart(2, "0")}`;
    monthlyMap.set(month, (monthlyMap.get(month) || new Prisma.Decimal(0)).add(amt));

    const catKey = r.categoryId || "__none__";
    categoryMap.set(catKey, (categoryMap.get(catKey) || new Prisma.Decimal(0)).add(amt));

    const venKey = r.vendorId || "__none__";
    vendorMap.set(venKey, (vendorMap.get(venKey) || new Prisma.Decimal(0)).add(amt));
  }

  const byCategory = Array.from(categoryMap.entries()).map(([k, v]) => ({
    categoryId: k === "__none__" ? null : k,
    name: rows.find((r) => (r.categoryId || "__none__") === k)?.category?.name || "Uncategorized",
    total: v.toFixed(2),
  }));
  const byVendor = Array.from(vendorMap.entries()).map(([k, v]) => ({
    vendorId: k === "__none__" ? null : k,
    name: rows.find((r) => (r.vendorId || "__none__") === k)?.vendor?.name || "Unknown Vendor",
    total: v.toFixed(2),
  }));

  return {
    summary: {
      total: total.toFixed(2),
      pendingApproval: pendingApproval.toFixed(2),
      approvedUnpaid: approvedUnpaid.toFixed(2),
      paid: paid.toFixed(2),
      count: rows.length,
    },
    monthly: Array.from(monthlyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, v]) => ({ month, total: v.toFixed(2) })),
    byCategory,
    byVendor,
  };
}

// ---------------------------------------------------------------------------
// Export (CSV) — institution-scoped, respects the same filters as the list
// ---------------------------------------------------------------------------

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  // Prevent CSV formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function exportExpensesCsv(institutionId: string, options: ListExpensesOptions = {}): Promise<string> {
  const where = buildExpenseWhere(institutionId, options);
  const sortField = SORTABLE[options.sortBy || ""] || "expenseDate";
  const sortDir = options.sortDir === "asc" ? "asc" : "desc";

  const rows = await db.expense.findMany({
    where,
    orderBy: [{ [sortField]: sortDir }, { createdAt: "desc" }],
    take: 5000,
    include: { category: true, vendor: true },
  });

  const header = [
    "id",
    "title",
    "amount",
    "currency",
    "expenseDate",
    "status",
    "paymentStatus",
    "paymentMode",
    "category",
    "vendor",
    "referenceNumber",
    "isArchived",
    "createdAt",
  ];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.title,
        new Prisma.Decimal(r.amount).toFixed(2),
        r.currency,
        r.expenseDate.toISOString(),
        r.status,
        r.paymentStatus,
        r.paymentMode,
        r.category?.name,
        r.vendor?.name,
        r.referenceNumber,
        r.isArchived,
        r.createdAt.toISOString(),
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export { asArray };