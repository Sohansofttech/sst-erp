/**
 * API Route: /api/admin/expenses/[id]
 * GET    - expense detail
 * PATCH  - update editable fields (status/paymentStatus cannot be changed here)
 * DELETE - soft archive
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getExpenseById, updateExpense, archiveExpense } from "@/lib/services/expense.service";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_READ);
    const { id } = await params;
    const expense = await getExpenseById(context.institutionId, id);
    return NextResponse.json({ success: true, data: expense });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_WRITE);
    const { id } = await params;
    const body = await req.json();
    const updated = await updateExpense(context.institutionId, context.userId, id, body);
    return NextResponse.json({ success: true, message: "Expense updated.", data: updated });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_ARCHIVE);
    const { id } = await params;
    const archived = await archiveExpense(context.institutionId, context.userId, id);
    return NextResponse.json({ success: true, message: "Expense archived.", data: archived });
  } catch (error) {
    return handleAdminApiError(error);
  }
}