/**
 * API Route: /api/admin/expenses/categories
 * GET  - list categories
 * POST - create category
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { listCategories, createCategory } from "@/lib/services/expense.service";

export async function GET(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_READ);
    const includeInactive = new URL(req.url).searchParams.get("includeInactive") === "true";
    const data = await listCategories(context.institutionId, includeInactive);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_WRITE);
    const body = await req.json();
    const created = await createCategory(context.institutionId, context.userId, body);
    return NextResponse.json({ success: true, message: "Category created.", data: created }, { status: 201 });
  } catch (error) {
    return handleAdminApiError(error);
  }
}