import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";
import { isValidUuid } from "@/lib/utils/credential-helpers";

function readText(value: unknown, maxLength = 64) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function toPaise(value: unknown): number {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

function normalizeIsoDate(raw: unknown, fallback: Date): string {
  if (typeof raw === "string" || raw instanceof Date) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return fallback.toISOString();
}

interface RawRefundEntry {
  id?: unknown;
  paymentId?: unknown;
  invoiceId?: unknown;
  invoiceNumber?: unknown;
  studentId?: unknown;
  amount?: unknown;
  reason?: unknown;
  refundMode?: unknown;
  createdAt?: unknown;
}

/**
 * Student Ledger Accounting & Reconciliation Formula (all amounts in integer paise):
 *
 * For each active (non-CANCELLED, non-VOID) invoice:
 *   billedPaise             = round(invoice.totalAmount * 100)
 *   invoicePaidPaise        = round(invoice.paidAmount * 100)            // net paid stored on invoice
 *   invoiceOutstandingPaise = invoice.status === "PAID" ? 0 : round(invoice.outstandingAmount * 100)
 *   paymentCreditsPaise     = sum(SUCCESS FeePayment.amount * 100 for invoice)
 *   refundDebitsPaise       = sum(valid deduplicated PlatformSetting fee_refunds amount * 100 for invoice)
 *   netTransactionPaise     = paymentCreditsPaise - refundDebitsPaise
 *   historicalCreditPaise   = max(0, invoicePaidPaise - netTransactionPaise)
 *
 * Totals across all active student invoices:
 *   totalInvoiced    = sum(billedPaise) / 100
 *   totalRefunded    = sum(refundDebitsPaise) / 100
 *   totalGrossPaid   = sum(paymentCreditsPaise + historicalCreditPaise) / 100
 *   totalPaid (net)  = (sum(paymentCreditsPaise + historicalCreditPaise) - sum(refundDebitsPaise)) / 100
 *   totalOutstanding = sum(invoiceOutstandingPaise) / 100                // authoritative invoice due
 *   currentBalance   = (sum(DEBIT entries) - sum(CREDIT entries)) / 100
 *                    = totalInvoiced + totalRefunded - totalGrossPaid
 *                    = totalInvoiced - totalPaid
 */
export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);

    const params = req.nextUrl.searchParams;
    const studentId = readText(params.get("studentId"), 64);

    if (!studentId || !isValidUuid(studentId)) {
      return NextResponse.json(
        { success: false, error: "A valid student ID is required." },
        { status: 400 },
      );
    }

    // Fetch the student to verify institution membership
    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: {
        id: true,
        fullName: true,
        firstName: true,
        lastName: true,
        studentUniqueId: true,
        rollNumber: true,
        admissionNumber: true,
      },
    });

    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 },
      );
    }

    const refundSettingKey = `fee_refunds:${institutionId}`;

    // Fetch active invoices, payments on active invoices, and institution refund records in parallel
    const [invoices, payments, refundSetting] = await Promise.all([
      db.feeInvoice.findMany({
        where: {
          institutionId,
          studentId,
          status: { notIn: ["CANCELLED", "VOID"] },
        },
        select: {
          id: true,
          invoiceNumber: true,
          title: true,
          totalAmount: true,
          paidAmount: true,
          outstandingAmount: true,
          dueDate: true,
          status: true,
          createdAt: true,
        },
        orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
      }),
      db.feePayment.findMany({
        where: {
          institutionId,
          studentId,
          invoice: {
            institutionId,
            status: { notIn: ["CANCELLED", "VOID"] },
          },
        },
        select: {
          id: true,
          amount: true,
          paymentMethod: true,
          transactionRef: true,
          status: true,
          createdAt: true,
          invoiceId: true,
          receipt: {
            select: { receiptNumber: true },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      typeof (db as { platformSetting?: { findUnique?: unknown } }).platformSetting?.findUnique === "function"
        ? db.platformSetting
            .findUnique({
              where: { key: refundSettingKey },
              select: { value: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const invoiceById = new Map(invoices.map((inv) => [inv.id, inv]));
    const paymentById = new Map(payments.map((pay) => [pay.id, pay]));

    const paymentCreditsByInvoice = new Map<string, number>();
    for (const pay of payments) {
      if (pay.status === "SUCCESS") {
        const payPaise = toPaise(pay.amount);
        if (payPaise > 0) {
          paymentCreditsByInvoice.set(
            pay.invoiceId,
            (paymentCreditsByInvoice.get(pay.invoiceId) || 0) + payPaise,
          );
        }
      }
    }

    // Safely filter and deduplicate refund records for this institution & student's active invoices
    const rawRefunds: unknown[] = Array.isArray(refundSetting?.value)
      ? refundSetting.value
      : [];
    const seenRefundIds = new Set<string>();
    const seenPaymentIds = new Set<string>();
    const refundDebitsByInvoice = new Map<string, number>();
    const studentRefunds: Array<{
      id: string;
      invoiceId: string;
      invoiceNumber: string;
      amountPaise: number;
      reason: string;
      refundMode: string;
      dateIso: string;
    }> = [];

    for (let idx = 0; idx < rawRefunds.length; idx++) {
      const raw = rawRefunds[idx];
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as RawRefundEntry;

      if (typeof entry.studentId === "string" && entry.studentId && entry.studentId !== studentId) {
        continue;
      }

      const matchedPayment =
        typeof entry.paymentId === "string" ? paymentById.get(entry.paymentId) : undefined;
      const resolvedInvoiceId =
        typeof entry.invoiceId === "string" && entry.invoiceId
          ? entry.invoiceId
          : matchedPayment?.invoiceId;

      if (!resolvedInvoiceId) continue;
      const targetInvoice = invoiceById.get(resolvedInvoiceId);
      if (!targetInvoice) continue;

      if (typeof entry.paymentId === "string" && entry.paymentId && !matchedPayment && typeof entry.studentId !== "string") {
        continue;
      }

      const refundPaise = toPaise(entry.amount);
      if (refundPaise <= 0) continue;

      const refundId =
        typeof entry.id === "string" && entry.id.trim()
          ? entry.id.trim()
          : `LEGACY-${resolvedInvoiceId}-${idx}`;
      if (seenRefundIds.has(refundId)) continue;
      seenRefundIds.add(refundId);

      refundDebitsByInvoice.set(
        resolvedInvoiceId,
        (refundDebitsByInvoice.get(resolvedInvoiceId) || 0) + refundPaise,
      );
      studentRefunds.push({
        id: refundId,
        invoiceId: resolvedInvoiceId,
        invoiceNumber:
          typeof entry.invoiceNumber === "string" && entry.invoiceNumber.trim()
            ? entry.invoiceNumber.trim()
            : targetInvoice.invoiceNumber,
        amountPaise: refundPaise,
        reason:
          typeof entry.reason === "string" && entry.reason.trim()
            ? entry.reason.trim()
            : "Fee refund",
        refundMode:
          typeof entry.refundMode === "string" && entry.refundMode.trim()
            ? entry.refundMode.trim()
            : matchedPayment?.paymentMethod || "REFUND",
        dateIso: normalizeIsoDate(entry.createdAt, targetInvoice.createdAt),
      });
    }

    // Build ledger entries in integer paise:
    // - Invoice charge = DEBIT
    // - Historical paid adjustment (only where invoice.paidAmount exceeds net tracked payment credits) = CREDIT
    // - Recorded SUCCESS FeePayment (deduplicated by id) = CREDIT
    // - Refund = DEBIT (reverses credit and increases running due balance)
    const ledgerEntries: Array<{
      id: string;
      date: string;
      type: "DEBIT" | "CREDIT";
      reference: string;
      description: string;
      amountPaise: number;
      amount: number;
      balance: number;
      status: string;
      receiptNumber?: string | null;
      sortRank: number;
    }> = [];

    let totalInvoicedPaise = 0;
    let totalOutstandingPaise = 0;
    let totalGrossCreditsPaise = 0;
    let totalRefundedPaise = 0;

    for (const inv of invoices) {
      const billedPaise = toPaise(inv.totalAmount);
      const invoicePaidPaise = toPaise(inv.paidAmount);
      const invoiceOutstandingPaise =
        inv.status === "PAID" ? 0 : toPaise(inv.outstandingAmount);
      const paymentCreditsPaise = paymentCreditsByInvoice.get(inv.id) || 0;
      const refundDebitsPaise = refundDebitsByInvoice.get(inv.id) || 0;

      totalInvoicedPaise += billedPaise;
      totalOutstandingPaise += invoiceOutstandingPaise;

      ledgerEntries.push({
        id: `INV-${inv.id}`,
        date: inv.createdAt.toISOString(),
        type: "DEBIT",
        reference: inv.invoiceNumber,
        description: inv.title,
        amountPaise: billedPaise,
        amount: fromPaise(billedPaise),
        balance: 0,
        status: inv.status,
        sortRank: 0,
      });

      const netTrackedPaise = paymentCreditsPaise - refundDebitsPaise;
      const historicalCreditPaise = Math.max(0, invoicePaidPaise - netTrackedPaise);
      if (historicalCreditPaise > 0) {
        totalGrossCreditsPaise += historicalCreditPaise;
        ledgerEntries.push({
          id: `HIST-${inv.id}`,
          date: inv.createdAt.toISOString(),
          type: "CREDIT",
          reference: inv.invoiceNumber,
          description: `Prior / historical paid balance (${inv.title})`,
          amountPaise: historicalCreditPaise,
          amount: fromPaise(historicalCreditPaise),
          balance: 0,
          status: "HISTORICAL",
          sortRank: 1,
        });
      }
    }

    for (const pay of payments) {
      if (pay.status !== "SUCCESS") continue;
      if (seenPaymentIds.has(pay.id)) continue;
      seenPaymentIds.add(pay.id);

      const payPaise = toPaise(pay.amount);
      if (payPaise <= 0) continue;
      totalGrossCreditsPaise += payPaise;

      ledgerEntries.push({
        id: `PAY-${pay.id}`,
        date: pay.createdAt.toISOString(),
        type: "CREDIT",
        reference: pay.transactionRef,
        description: `Payment via ${pay.paymentMethod}`,
        amountPaise: payPaise,
        amount: fromPaise(payPaise),
        balance: 0,
        status: pay.status,
        receiptNumber: pay.receipt?.receiptNumber || null,
        sortRank: 2,
      });
    }

    for (const refund of studentRefunds) {
      totalRefundedPaise += refund.amountPaise;
      ledgerEntries.push({
        id: `REF-${refund.id}`,
        date: refund.dateIso,
        type: "DEBIT",
        reference: refund.invoiceNumber,
        description: `Refund (${refund.refundMode}) - ${refund.reason}`,
        amountPaise: refund.amountPaise,
        amount: fromPaise(refund.amountPaise),
        balance: 0,
        status: "REFUNDED",
        sortRank: 3,
      });
    }

    // Sort all entries chronologically (debits before credits on identical timestamps)
    ledgerEntries.sort((a, b) => {
      const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (diff !== 0) return diff;
      if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
      return a.id.localeCompare(b.id);
    });

    let runningBalancePaise = 0;
    const publicEntries = ledgerEntries.map((entry) => {
      runningBalancePaise =
        entry.type === "DEBIT"
          ? runningBalancePaise + entry.amountPaise
          : runningBalancePaise - entry.amountPaise;
      return {
        id: entry.id,
        date: entry.date,
        type: entry.type,
        reference: entry.reference,
        description: entry.description,
        amount: entry.amount,
        balance: fromPaise(runningBalancePaise),
        status: entry.status,
        ...(entry.receiptNumber !== undefined ? { receiptNumber: entry.receiptNumber } : {}),
      };
    });

    const totalPaidPaise = totalGrossCreditsPaise - totalRefundedPaise;

    return NextResponse.json({
      success: true,
      data: {
        student: {
          id: student.id,
          fullName:
            student.fullName ||
            [student.firstName, student.lastName].filter(Boolean).join(" "),
          studentId: student.studentUniqueId || student.rollNumber,
          admissionNumber: student.admissionNumber,
        },
        entries: publicEntries,
        summary: {
          totalInvoiced: fromPaise(totalInvoicedPaise),
          totalBilled: fromPaise(totalInvoicedPaise),
          totalPaid: fromPaise(totalPaidPaise),
          totalRefunded: fromPaise(totalRefundedPaise),
          totalOutstanding: fromPaise(totalOutstandingPaise),
          currentBalance: fromPaise(runningBalancePaise),
        },
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
