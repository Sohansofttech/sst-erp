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

    // Fetch all active (non-cancelled, non-void) invoices for the student
    const invoices = await db.feeInvoice.findMany({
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
    });

    // Fetch all payments for the student's active invoices (ordered by creation)
    const payments = await db.feePayment.findMany({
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
    });

    // Build ledger entries: each invoice creates a debit entry, each successful payment creates a credit entry
    const ledgerEntries: Array<{
      id: string;
      date: string;
      type: "DEBIT" | "CREDIT";
      reference: string;
      description: string;
      amount: number;
      balance: number;
      status: string;
      receiptNumber?: string | null;
    }> = [];

    for (const inv of invoices) {
      ledgerEntries.push({
        id: `INV-${inv.id}`,
        date: inv.createdAt.toISOString(),
        type: "DEBIT",
        reference: inv.invoiceNumber,
        description: inv.title,
        amount: Number(inv.totalAmount || 0),
        balance: 0,
        status: inv.status,
      });
    }

    for (const pay of payments) {
      if (pay.status === "SUCCESS") {
        ledgerEntries.push({
          id: `PAY-${pay.id}`,
          date: pay.createdAt.toISOString(),
          type: "CREDIT",
          reference: pay.transactionRef,
          description: `Payment via ${pay.paymentMethod}`,
          amount: Number(pay.amount || 0),
          balance: 0,
          status: pay.status,
          receiptNumber: pay.receipt?.receiptNumber || null,
        });
      }
    }

    // Sort all entries chronologically (debits before credits on identical timestamps)
    ledgerEntries.sort((a, b) => {
      const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (diff !== 0) return diff;
      if (a.type === b.type) return 0;
      return a.type === "DEBIT" ? -1 : 1;
    });

    let runningBalance = 0;
    for (const entry of ledgerEntries) {
      if (entry.type === "DEBIT") {
        runningBalance = Number(runningBalance) + entry.amount;
      } else {
        runningBalance = Number(runningBalance) - entry.amount;
      }
      entry.balance = runningBalance;
    }

    const totalInvoiced = invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0);
    const totalPaid = payments
      .filter((p) => p.status === "SUCCESS")
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const totalOutstanding = invoices
      .filter((inv) => inv.status !== "PAID")
      .reduce((sum, inv) => sum + Number(inv.outstandingAmount || 0), 0);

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
        entries: ledgerEntries,
        summary: {
          totalInvoiced: Number(totalInvoiced),
          totalPaid: Number(totalPaid),
          totalOutstanding: Number(totalOutstanding),
          currentBalance: runningBalance,
        },
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
