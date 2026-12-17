import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError, requireActiveSubscription } from "@/lib/security/admin-auth";
import { isInternalDatabaseError } from "@/lib/api/response";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import { loadWorkbook, detectColumnMapping, applyColumnMapping, parseSheet } from "@/lib/services/fee-import/parse";
import { validateRows, buildStudentMatchIndex, buildPlan, emptyExistingKeyIndex } from "@/lib/services/fee-import/validate";
import { applyFeeImport } from "@/lib/services/fee-import/apply";
import { getSheetConfigs } from "@/lib/services/fee-import/config";
import {
  executeReceiptImport,
  loadReceiptCandidateFeeStats,
  planReceiptWorkbook,
  type ReceiptImportExecuteResult,
} from "@/lib/services/fee-import/receipt-import";
import db from "@/lib/db";

export async function POST(req: NextRequest) {
  let phase = "authorization";
  try {
    const { institutionId, userId, actorDisplayName } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_IMPORT,
    });
    await requireWriteReq(req, institutionId);
    phase = "request parsing";
    const actorUserId = userId || "system";

    const contentType = req.headers.get("content-type") || "";
    let fileBuffer: Buffer;
    let fileName: string;
    let receiptOffset: number | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!file || !(file instanceof File)) {
        return NextResponse.json(
          { success: false, error: "Please upload a .xlsx or .xls fee workbook." },
          { status: 400 }
        );
      }
      fileName = file.name || "upload.xlsx";
      const offsetValue = Number(formData.get("receiptOffset"));
      receiptOffset = Number.isInteger(offsetValue) && offsetValue >= 0 ? offsetValue : undefined;
      const arrayBuf = await file.arrayBuffer();
      fileBuffer = Buffer.from(arrayBuf);
    } else {
      return NextResponse.json(
        { success: false, error: "Multipart form data with file upload required." },
        { status: 400 }
      );
    }

    // Parse workbook and build plans for each sheet
    const workbook = await loadWorkbook(fileBuffer);
    phase = "preflight lookups and planning";
    const configs = getSheetConfigs();

    // Fetch existing students, academic years, and invoice/receipt keys for matching & idempotency
    const [existingStudents, academicYears, existingInvoices, existingReceipts, existingPayments] =
      await Promise.all([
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
        db.academicYear.findMany({
          where: { institutionId },
          select: { id: true, name: true, isCurrent: true },
        }),
        db.feeInvoice.findMany({
          where: { institutionId },
          select: { invoiceNumber: true },
        }),
        db.feeReceipt.findMany({
          where: { institutionId },
          select: { receiptNumber: true },
        }),
        db.feePayment.findMany({
          where: { institutionId },
          select: { transactionRef: true },
        }),
      ]);

    const candidateFeeStats = await loadReceiptCandidateFeeStats(db, institutionId);
    const studentsWithFeeStats = existingStudents.map((student) => ({
      ...student,
      feeInvoiceCount: candidateFeeStats.get(student.id)?.invoiceCount ?? 0,
      feePaymentCount: candidateFeeStats.get(student.id)?.paymentCount ?? 0,
      totalPaid: candidateFeeStats.get(student.id)?.totalPaid ?? 0,
    }));

    const studentIndex = buildStudentMatchIndex(existingStudents);
    const existingKeys = emptyExistingKeyIndex();

    for (const inv of existingInvoices) existingKeys.invoiceNumbers.add(inv.invoiceNumber.toLowerCase());
    for (const rec of existingReceipts) existingKeys.receiptNumbers.add(rec.receiptNumber.toLowerCase());
    for (const pay of existingPayments) existingKeys.transactionRefs.add((pay.transactionRef || "").toLowerCase());

    const currentAcademicYearName =
      academicYears.find((a) => a.isCurrent)?.name || academicYears[0]?.name || null;

    const allResults: Array<{
      sheetName: string;
      target: string;
      created: number;
      skipped: number;
      rejected: number;
      studentIds: string[];
      invoiceIds: string[];
      paymentIds: string[];
      receiptIds: string[];
    }> = [];

    // 1. Process RECEIPT sheets via the dedicated payment import path (reuses recordFeePayment)
    const receiptPlans = planReceiptWorkbook(
      workbook,
      studentsWithFeeStats,
      existingKeys.receiptNumbers,
      currentAcademicYearName
    );
    let receiptImport: ReceiptImportExecuteResult | undefined;
    if (receiptPlans.length > 0) {
      phase = "receipt batch execution";
      receiptImport = await executeReceiptImport(db, {
        institutionId,
        actorUserId,
        actorDisplayName: actorDisplayName ?? null,
        plans: receiptPlans,
        academicYears,
        students: studentsWithFeeStats,
        offset: receiptOffset,
        onPhase: (nextPhase) => { phase = `receipt ${nextPhase}`; },
      });
      allResults.push({
        sheetName: receiptPlans.map((p) => p.sheetName).join(", "),
        target: "RECEIPT",
        created: receiptImport.importedCount,
        skipped:
          receiptImport.skippedAlreadyImported +
          receiptImport.voidedSkipped +
          receiptImport.blankSkipped +
          receiptImport.duplicateInFileCount,
        rejected: receiptImport.unmatchedCount + receiptImport.invalidRows,
        studentIds: [],
        invoiceIds: receiptImport.invoiceIds,
        paymentIds: receiptImport.paymentIds,
        receiptIds: receiptImport.receiptIds,
      });
    }

    // 2. Process remaining configured non-receipt sheets (STUDENT_FEE, EXPENSE)
    for (const config of configs) {
      if (receiptOffset !== undefined) break;
      if (config.target === "IGNORED" || config.target === "RECEIPT") continue;

      const sheet = workbook.getWorksheet(config.sheetName);
      if (!sheet) continue;

      const parsed = parseSheet(workbook, config);
      const mapping = detectColumnMapping(parsed.headers);
      const mapped = applyColumnMapping(parsed.rows, mapping);
      const validated = validateRows(config, mapped);
      const plan = buildPlan(config, validated, existingKeys, studentIndex, institutionId);

      // Apply import for this sheet
      const result = await applyFeeImport(db, {
        institutionId,
        actorUserId,
        config,
        plan,
        academicContext: {
          academicYearId: null,
          divisionId: null,
          courseId: null,
          classId: null,
          sectionId: null,
        },
      });

      allResults.push({
        sheetName: config.sheetName,
        target: config.target,
        ...result,
      });
    }

    // Aggregate totals
    const totals = allResults.reduce(
      (acc, r) => ({
        created: acc.created + r.created,
        skipped: acc.skipped + r.skipped,
        rejected: acc.rejected + r.rejected,
        studentIds: [...acc.studentIds, ...r.studentIds],
        invoiceIds: [...acc.invoiceIds, ...r.invoiceIds],
        paymentIds: [...acc.paymentIds, ...r.paymentIds],
        receiptIds: [...acc.receiptIds, ...r.receiptIds],
      }),
      { created: 0, skipped: 0, rejected: 0, studentIds: [] as string[], invoiceIds: [] as string[], paymentIds: [] as string[], receiptIds: [] as string[] }
    );

    return NextResponse.json({
      success: true,
      data: {
        fileName,
        sheets: allResults,
        totals,
        ...(receiptImport ? { receiptImport } : {}),
      },
    });
  } catch (error) {
    const info = error as { message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown; name?: unknown };
    console.error(`Receipt import execute failed during ${phase}:`, error);
    const requestedStatus = Number(info?.statusCode ?? info?.status ?? 500);
    if (
      isInternalDatabaseError(error) ||
      requestedStatus >= 500 ||
      requestedStatus === 401 ||
      requestedStatus === 402 ||
      requestedStatus === 403 ||
      info?.name === "SubscriptionExpiredError" ||
      info?.name === "UnauthorizedError" ||
      info?.name === "ForbiddenError"
    ) {
      return handleAdminApiError(error);
    }
    const reason = typeof info?.message === "string" && info.message.trim() ? info.message.trim() : "Invalid fee import payload.";
    return NextResponse.json(
      { success: false, error: `Receipt import failed during ${phase}: ${reason}` },
      { status: requestedStatus >= 400 && requestedStatus < 500 ? requestedStatus : 400 }
    );
  }
}
