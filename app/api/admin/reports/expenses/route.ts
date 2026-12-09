/**
 * API Route: /api/admin/reports/expenses
 * GET - institution-scoped expense report (totals, monthly, category, vendor)
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getExpenseReport } from "@/lib/services/expense.service";
import { parseExpenseListOptions } from "@/lib/services/expense-query";

export async function GET(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_REPORT);
    const options = parseExpenseListOptions(new URL(req.url).searchParams);
    const report = await getExpenseReport(context.institutionId, options);
    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    return handleAdminApiError(error);
  }
}