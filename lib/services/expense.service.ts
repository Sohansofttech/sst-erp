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
import db from "@/lib/db";
import { recordAudit } from "@/lib/services/audit.service";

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

export async function getExpenseReport(institutionId: string, options: { dateFrom?: Date; dateTo?: Date } = {}): Promise<ExpenseReport> {
  const baseWhere: any = { institutionId, isArchived: false };
  if (options.dateFrom || options.dateTo) {
    baseWhere.expenseDate = {};
    if (options.dateFrom) baseWhere.expenseDate.gte = options.dateFrom;
    if (options.dateTo) baseWhere.expenseDate.lte = options.dateTo;
  }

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

  const total = new Prisma.Decimal(0);
  const pendingApproval = new Prisma.Decimal(0);
  const approvedUnpaid = new Prisma.Decimal(0);
  const paid = new Prisma.Decimal(0);
  const monthlyMap = new Map<string, Prisma.Decimal>();
  const categoryMap = new Map<string, Prisma.Decimal>();
  const vendorMap = new Map<string, Prisma.Decimal>();

  for (const r of rows) {
    const amt = new Prisma.Decimal(r.amount);
    total.add(amt);
    if (r.status === ExpenseStatus.PENDING) pendingApproval.add(amt);
    if (r.status === ExpenseStatus.APPROVED && r.paymentStatus === ExpensePaymentStatus.UNPAID) approvedUnpaid.add(amt);
    if (r.paymentStatus === ExpensePaymentStatus.PAID) paid.add(amt);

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