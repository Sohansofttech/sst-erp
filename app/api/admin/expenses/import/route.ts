import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireExpensePermission } from "@/lib/security/expense-guard";
import { PERMISSIONS } from "@/lib/security/rbac";
import { importExpenseWorkbook, previewExpenseWorkbook } from "@/lib/services/expense.service";

export async function POST(req: NextRequest) {
  try {
    const context = await requireExpensePermission(req, PERMISSIONS.EXPENSE_WRITE);
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ success: false, error: "Choose an Excel workbook containing an Expenses worksheet." }, { status: 400 });
      }
      const name = file.name.toLowerCase();
      if (!name.endsWith(".xlsx") && !name.endsWith(".xls")) {
        return NextResponse.json({ success: false, error: "Only Excel .xlsx or .xls files are supported." }, { status: 400 });
      }
      if (file.size === 0 || file.size > 4 * 1024 * 1024) {
        return NextResponse.json({ success: false, error: "Excel file must be between 1 byte and 4 MB." }, { status: 400 });
      }
      const preview = await previewExpenseWorkbook(context.institutionId, Buffer.from(await file.arrayBuffer()));
      return NextResponse.json({
        success: true,
        data: { ...preview, fileName: file.name },
      });
    }

    const body = await req.json();
    if (!Array.isArray(body.rows)) {
      return NextResponse.json({ success: false, error: "Validated expense rows are required." }, { status: 400 });
    }
    const result = await importExpenseWorkbook(context.institutionId, context.userId, body.rows);
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
