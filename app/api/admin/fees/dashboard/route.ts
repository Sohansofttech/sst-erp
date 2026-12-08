import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStart = new Date(today);
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);

    const [
      todayPayments,
      totalTransactions,
      outstandingDues,
      paymentsToday,
    ] = await Promise.all([
      // Today's collection amount (successful payments today)
      db.feePayment.aggregate({
        where: {
          institutionId,
          status: "SUCCESS",
          createdAt: { gte: todayStart, lte: todayEnd },
        },
        _sum: { amount: true },
      }),
      // Total successful payment transactions
      db.feePayment.count({
        where: { institutionId, status: "SUCCESS" },
      }),
      // Total outstanding dues across all collectable (non-paid, non-cancelled, non-void) invoices
      db.feeInvoice.aggregate({
        where: {
          institutionId,
          status: { notIn: ["PAID", "CANCELLED", "VOID"] },
          outstandingAmount: { gt: 0 },
        },
        _sum: { outstandingAmount: true },
      }),
      // Count of payments today
      db.feePayment.count({
        where: {
          institutionId,
          status: "SUCCESS",
          createdAt: { gte: todayStart, lte: todayEnd },
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        todayCollection: Number(todayPayments._sum.amount || 0),
        paymentsToday: paymentsToday,
        totalTransactions: totalTransactions,
        outstandingDues: Number(outstandingDues._sum.outstandingAmount || 0),
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
