/**
 * API Route: /api/admin/expenses/categories/[id]
 * PATCH  - update category
 * DELETE - soft archive (isActive=false)
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { updateCategory, archiveCategory } from "@/lib/services/expense.service";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_WRITE);
    const { id } = await params;
    const body = await req.json();
    const updated = await updateCategory(context.institutionId, context.userId, id, body);
    return NextResponse.json({ success: true, message: "Category updated.", data: updated });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_ARCHIVE);
    const { id } = await params;
    const archived = await archiveCategory(context.institutionId, context.userId, id);
    return NextResponse.json({ success: true, message: "Category archived.", data: archived });
  } catch (error) {
    return handleAdminApiError(error);
  }
}