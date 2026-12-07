/**
 * API Route: /api/admin/reports/expenses
 * GET - institution-scoped expense report (totals, monthly, category, vendor)
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getExpenseReport } from "@/lib/services/expense.service";

export async function GET(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_REPORT);
    const sp = new URL(req.url).searchParams;
    const dateFrom = sp.get("dateFrom") ? new Date(sp.get("dateFrom") as string) : undefined;
    const dateTo = sp.get("dateTo") ? new Date(sp.get("dateTo") as string) : undefined;
    const report = await getExpenseReport(context.institutionId, {
      dateFrom: dateFrom && !Number.isNaN(dateFrom.getTime()) ? dateFrom : undefined,
      dateTo: dateTo && !Number.isNaN(dateTo.getTime()) ? dateTo : undefined,
    });
    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    return handleAdminApiError(error);
  }
}