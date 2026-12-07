/**
 * API Route: /api/admin/expenses/export
 * GET - CSV export of expenses (institution-scoped, respects filters)
 */

import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { exportExpensesCsv } from "@/lib/services/expense.service";
import { parseExpenseListOptions } from "@/lib/services/expense-query";
import { recordAudit } from "@/lib/services/audit.service";

export async function GET(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_REPORT);
    const options = parseExpenseListOptions(new URL(req.url).searchParams);
    const csv = await exportExpensesCsv(context.institutionId, options);

    await recordAudit({
      institutionId: context.institutionId,
      actorUserId: context.userId,
      action: "DATA_EXPORT",
      entityType: "EXPENSE",
      entityId: crypto.randomUUID(),
      newValues: { format: "csv", filters: options },
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="expenses_export_${Date.now()}.csv"`,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}