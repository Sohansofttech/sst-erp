/**
 * API Route: /api/admin/expenses/[id]/approve
 * POST - PENDING -> APPROVED
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { approveExpense } from "@/lib/services/expense.service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_APPROVE);
    const { id } = await params;
    const updated = await approveExpense(context.institutionId, context.userId, id);
    return NextResponse.json({ success: true, message: "Expense approved.", data: updated });
  } catch (error) {
    return handleAdminApiError(error);
  }
}