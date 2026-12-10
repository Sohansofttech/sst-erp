import { NextRequest, NextResponse } from "next/server";
import { requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import { parseWorkbookBuffer, loadWorkbook, detectColumnMapping, applyColumnMapping, normalizeImportCellValue } from "@/lib/services/fee-import/parse";
import { validateRows, buildStudentMatchIndex, buildPlan, emptyExistingKeyIndex, type StudentMatchIndex } from "@/lib/services/fee-import/validate";
import { applyFeeImport } from "@/lib/services/fee-import/apply";
import { getSheetConfigs, getSheetConfig, PR101_SHEET_CONFIGS } from "@/lib/services/fee-import/config";
import { parseImportFileBuffer } from "@/lib/services/student-import.service";
import db from "@/lib/db";
import { PrismaClient } from "@prisma/client";

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_IMPORT,
    });
    await requireWriteReq(req, institutionId);
    const actorUserId = userId || "system";

    const contentType = req.headers.get("content-type") || "";
    let fileBuffer: Buffer;
    let fileName: string;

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
    const configs = getSheetConfigs();

    // Fetch existing students for matching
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

    const studentIndex = buildStudentMatchIndex(existingStudents);
    const existingKeys = emptyExistingKeyIndex();

    // Get existing invoice/receipt keys for idempotency
    const [existingInvoices, existingReceipts, existingPayments] = await Promise.all([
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

    for (const inv of existingInvoices) existingKeys.invoiceNumbers.add(inv.invoiceNumber.toLowerCase());
    for (const rec of existingReceipts) existingKeys.receiptNumbers.add(rec.receiptNumber.toLowerCase());
    for (const pay of existingPayments) existingKeys.transactionRefs.add((pay.transactionRef || "").toLowerCase());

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

    // Process each configured sheet
    for (const config of configs) {
      if (config.target === "IGNORED") continue;

      const sheet = workbook.getWorksheet(config.sheetName);
      if (!sheet) continue;

      const parsed = await import("@/lib/services/fee-import/parse").then((m) =>
        m.parseSheet(workbook, config)
      );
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
          academicYearId: null, // Will be determined from config or student data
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
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}