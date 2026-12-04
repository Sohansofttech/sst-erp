/**
 * Historical Expense import PREVIEW (read-only).
 *
 * Prepares a preview for PR101 historical expense rows. This module NEVER
 * writes to the database and NEVER assumes approval or payment. Every row is
 * emitted as PENDING / UNPAID with unknown category, vendor, payment mode,
 * approver and supporting documents left optional/null. Import remains a
 * separately authorized operation.
 */

import { ExpenseStatus, ExpensePaymentStatus, ExpensePaymentMode } from "@prisma/client";

export interface HistoricalExpensePreviewRow {
  source: string;
  title: string;
  amount: string;
  currency: string;
  expenseDate: string;
  vendorName: string | null;
  status: ExpenseStatus;
  paymentStatus: ExpensePaymentStatus;
  paymentMode: ExpensePaymentMode;
  categoryId: null;
  vendorId: null;
  approvedBy: null;
  paidBy: null;
  attachmentUrl: null;
  referenceNumber: null;
  notes: string;
}

export interface HistoricalExpensePreview {
  institutionSlug: string;
  generatedAt: string;
  applied: false;
  requiresAuthorization: true;
  rows: HistoricalExpensePreviewRow[];
}

const PR101_ROWS: { source: string; title: string; amount: string; date: string; vendorName: string }[] = [
  {
    source: "PR101-historical-1",
    title: "Auditor (12-A & 80-G) Advance",
    amount: "9750.00",
    date: "2026-06-13",
    vendorName: "Beereshwara & Co",
  },
  {
    source: "PR101-historical-2",
    title: "Wifi Recharge",
    amount: "3000.00",
    date: "2026-06-15",
    vendorName: "Darshan",
  },
];

export function buildHistoricalExpensePreview(institutionSlug = "pra-gathi"): HistoricalExpensePreview {
  return {
    institutionSlug,
    generatedAt: new Date().toISOString(),
    applied: false,
    requiresAuthorization: true,
    rows: PR101_ROWS.map((r) => ({
      source: r.source,
      title: r.title,
      amount: r.amount,
      currency: "INR",
      expenseDate: r.date,
      vendorName: r.vendorName,
      status: ExpenseStatus.PENDING,
      paymentStatus: ExpensePaymentStatus.UNPAID,
      paymentMode: ExpensePaymentMode.UNKNOWN,
      categoryId: null,
      vendorId: null,
      approvedBy: null,
      paidBy: null,
      attachmentUrl: null,
      referenceNumber: null,
      notes: "Historical import preview only. Not imported. Awaiting authorized administrator confirmation.",
    })),
  };
}