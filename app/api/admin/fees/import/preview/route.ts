import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError, requireActiveSubscription } from "@/lib/security/admin-auth";
import { isInternalDatabaseError } from "@/lib/api/response";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";
import { generateFeeImportPreview } from "@/lib/services/fee-import/preview";
import { loadReceiptCandidateFeeStats } from "@/lib/services/fee-import/receipt-import";
import db from "@/lib/db";

export async function POST(req: NextRequest) {
  let phase = "authorization";
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_IMPORT,
    });
    await requireReadReq(req, institutionId);

    phase = "request validation";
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

    // Fetch existing students, receipts, and current academic year for matching & idempotency
    phase = "student and receipt lookup";
    const [existingStudents, existingReceipts, academicYears] = await Promise.all([
      db.student.findMany({
        where: { institutionId },
        select: {
          id: true,
          admissionNumber: true,
          rollNumber: true,
          studentUniqueId: true,
          fullName: true,
          firstName: true,
          lastName: true,
          phone: true,
          status: true,
          createdAt: true,
          currentDivisionId: true,
          currentDivision: { select: { name: true } },
          currentClass: { select: { name: true, code: true } },
          currentSectionRel: { select: { name: true } },
          currentCourse: { select: { name: true, code: true } },
          currentAcademicYear: { select: { name: true } },
        },
      }),
      db.feeReceipt.findMany({
        where: { institutionId },
        select: { receiptNumber: true },
      }),
      db.academicYear.findMany({
        where: { institutionId },
        select: { name: true, isCurrent: true },
      }),
    ]);

    phase = "grouped candidate fee-history query";
    const candidateFeeStats = await loadReceiptCandidateFeeStats(db, institutionId);
    const studentsWithFeeStats = existingStudents.map((student) => ({
      ...student,
      feeInvoiceCount: candidateFeeStats.get(student.id)?.invoiceCount ?? 0,
      feePaymentCount: candidateFeeStats.get(student.id)?.paymentCount ?? 0,
      totalPaid: candidateFeeStats.get(student.id)?.totalPaid ?? 0,
    }));

    const existingReceiptNumbers = new Set(
      existingReceipts
        .map((r) => (r.receiptNumber || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const currentAcademicYearName =
      academicYears.find((a) => a.isCurrent)?.name || academicYears[0]?.name || null;

    phase = "workbook preview calculation";
    const preview = await generateFeeImportPreview(
      institutionId,
      buffer,
      fileName,
      studentsWithFeeStats,
      undefined,
      {
        existingReceiptNumbers,
        currentAcademicYearName,
      }
    );

    return NextResponse.json({
      success: true,
      data: preview,
    });
  } catch (error) {
    const errorInfo = error as { message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown; name?: unknown };
    console.error(`Receipt import preview failed during ${phase}:`, error);
    const requestedStatus = Number(errorInfo?.statusCode ?? errorInfo?.status ?? 500);
    if (
      isInternalDatabaseError(error) ||
      requestedStatus >= 500 ||
      requestedStatus === 401 ||
      requestedStatus === 402 ||
      requestedStatus === 403 ||
      errorInfo?.name === "SubscriptionExpiredError" ||
      errorInfo?.name === "UnauthorizedError" ||
      errorInfo?.name === "ForbiddenError"
    ) {
      return handleAdminApiError(error);
    }
    const reason = typeof errorInfo?.message === "string" && errorInfo.message.trim()
      ? errorInfo.message.trim()
      : "Invalid fee import workbook.";
    return NextResponse.json(
      { success: false, error: `Receipt preview failed during ${phase}: ${reason}` },
      { status: requestedStatus >= 400 && requestedStatus < 500 ? requestedStatus : 400 }
    );
  }
}
