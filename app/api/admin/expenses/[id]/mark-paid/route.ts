/**
 * API Route: /api/admin/expenses/[id]/mark-paid
 * POST - APPROVED + UNPAID -> PAID
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { markExpensePaid } from "@/lib/services/expense.service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_PAY);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const updated = await markExpensePaid(context.institutionId, context.userId, id, {
      paymentMode: body?.paymentMode,
      referenceNumber: body?.referenceNumber,
    });
    return NextResponse.json({ success: true, message: "Expense marked paid.", data: updated });
  } catch (error) {
    return handleAdminApiError(error);
  }
}