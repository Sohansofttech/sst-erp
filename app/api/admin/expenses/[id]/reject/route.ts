/**
 * API Route: /api/admin/expenses/[id]/reject
 * POST - PENDING -> REJECTED
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { rejectExpense } from "@/lib/services/expense.service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_APPROVE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const updated = await rejectExpense(context.institutionId, context.userId, id, body?.reason);
    return NextResponse.json({ success: true, message: "Expense rejected.", data: updated });
  } catch (error) {
    return handleAdminApiError(error);
  }
}