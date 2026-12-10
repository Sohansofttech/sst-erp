import { NextRequest, NextResponse } from "next/server";
import { requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";
import { generateFeeImportPreview } from "@/lib/services/fee-import/preview";
import db from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_IMPORT,
    });
    await requireReadReq(req, institutionId);

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { success: false, error: "Multipart form data with file upload required." },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Please upload a .xlsx or .xls fee workbook." },
        { status: 400 }
      );
    }

    const fileName = file.name || "upload.xlsx";
    const lowerName = fileName.toLowerCase();
    if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls")) {
      return NextResponse.json(
        { success: false, error: "Only .xlsx and .xls files are supported for fee import preview." },
        { status: 400 }
      );
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    // Fetch existing students for duplicate detection
    const existingStudents = await db.student.findMany({
      where: { institutionId },
      select: {
        id: true,
        admissionNumber: true,
        rollNumber: true,
        studentUniqueId: true,
        fullName: true,
        phone: true,
      },
    });

    const preview = await generateFeeImportPreview(institutionId, buffer, fileName, existingStudents);

    return NextResponse.json({
      success: true,
      data: preview,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}