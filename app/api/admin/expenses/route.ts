/**
 * API Route: /api/admin/expenses
 * GET  - list expenses (institution-scoped, paginated/filterable)
 * POST - create an expense (PENDING / UNPAID)
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { listExpenses, createExpense } from "@/lib/services/expense.service";
import { parseExpenseListOptions } from "@/lib/services/expense-query";

export async function GET(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_READ);
    const options = parseExpenseListOptions(new URL(req.url).searchParams);
    const result = await listExpenses(context.institutionId, options);
    return NextResponse.json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_WRITE);
    const body = await req.json();
    const created = await createExpense(context.institutionId, context.userId, body);
    return NextResponse.json(
      { success: true, message: "Expense created.", data: created },
      { status: 201 }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}