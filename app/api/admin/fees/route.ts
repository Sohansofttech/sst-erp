import crypto from "crypto";
import QRCode from "qrcode";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { buildUpiPaymentUri } from "@/lib/fees/offline-collection";
import { PaymentGatewayService } from "@/lib/services/payment-gateway.service";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import {
  getFeeInvoices,
  createFeeInvoice,
  recordFeePayment,
  getDailyFeeCollectionSummary,
  recordAuditLog,
  assignFeeStructure,
  applyFeeConcession,
  getFeeStructures,
  saveFeeStructure,
  getFeeRefunds,
  processFeeRefund,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parseOfflineCollectionRequest, getFeeInvoiceSummary } from "@/lib/services/fee-collection.service";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";


export async function GET(req: NextRequest) {
  try {
    const { context: { institutionId }, divisionId } = await resolveAuthorizedDivisionFilter(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
      allowInstitutionWideAccountant: true,
    });
    await requireReadReq(req, institutionId);
    const studentId = req.nextUrl.searchParams.get("studentId") || undefined;
    const statusFilter = req.nextUrl.searchParams.get("status") || undefined;

    let invoices = await getFeeInvoices(institutionId, studentId, divisionId);

    const now = new Date();

    // Apply status filtering if specified
    if (statusFilter && statusFilter !== "ALL") {
      if (statusFilter === "OVERDUE") {
        invoices = invoices.filter((inv) => inv.outstandingAmount > 0 && new Date(inv.dueDate) < now);
      } else {
        invoices = invoices.filter((inv) => inv.status === statusFilter);
      }
    }

    const dateParam = req.nextUrl.searchParams.get("date") || undefined;
    const [structures, refunds, dailyCollection, upiConfig, invoiceSummary] = await Promise.all([
      getFeeStructures(institutionId),
      getFeeRefunds(institutionId),
      getDailyFeeCollectionSummary(institutionId, dateParam, divisionId),
      PaymentGatewayService.getInstitutionUpiConfig(institutionId),
      getFeeInvoiceSummary(institutionId, studentId, divisionId, now),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        invoices,
        structures,
        refunds,
        dailyCollection,
        upiConfig,
        summary: {
          ...invoiceSummary,
          totalRefunded: refunds.reduce((acc: number, r: any) => acc + Number(r.amount || 0), 0),
        },
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, actorDisplayName, permissions, userRole, institutionType } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    const body = await req.json();

    // 1. Bulk Assign Fee Structure
    if (body.type === "ASSIGN_STRUCTURE" || body.type === "BULK_ASSIGN") {
      if (
        !isSchool &&
        ((Array.isArray(body.instalments) && body.instalments.length > 0) ||
          Boolean(body.includeTransportFee) ||
          Boolean(body.includeHostelFee))
      ) {
        throw new ForbiddenError(
          "Instalment schedules and transport/hostel auto-fee additions are only available for School institutions."
        );
      }
      if (!body.title || !body.totalAmount || !body.dueDate) {
        return NextResponse.json(
          { success: false, error: "Fee structure title, total amount, and due date are required." },
          { status: 400 }
        );
      }

      const result = await assignFeeStructure(institutionId, {
        title: body.title,
        totalAmount: parseFloat(body.totalAmount),
        dueDate: new Date(body.dueDate),
        courseId: body.courseId,
        semester: body.semester !== undefined ? parseInt(body.semester, 10) : undefined,
        sectionId: body.sectionId,
        academicYearId: body.academicYearId,
        studentIds: body.studentIds,
        items: body.items,
        ...(isSchool
          ? {
              instalments: Array.isArray(body.instalments) ? body.instalments : undefined,
              includeTransportFee: Boolean(body.includeTransportFee),
              transportFeeAmount: body.transportFeeAmount !== undefined ? Number(body.transportFeeAmount) : undefined,
              includeHostelFee: Boolean(body.includeHostelFee),
              hostelFeeAmount: body.hostelFeeAmount !== undefined ? Number(body.hostelFeeAmount) : undefined,
            }
          : {}),
        adminUserId: userId,
      });

      return NextResponse.json({
        success: true,
        message: `Successfully assigned fee structure to ${result.assignedCount} students.`,
        data: result,
      });
    }

    // 2. Apply Fee Concession / Waiver
    if (body.type === "CONCESSION" || body.type === "ADJUSTMENT") {
      if (!hasPermission(permissions, PERMISSIONS.FEES_CONCESSION, userRole)) {
        throw new ForbiddenError("Forbidden: Fee concessions require fees:concession permission.");
      }
      if (!body.invoiceId || !body.concessionAmount || !body.reason) {
        return NextResponse.json(
          { success: false, error: "Invoice ID, concession amount, and reason are required." },
          { status: 400 }
        );
      }

      const updated = await applyFeeConcession(institutionId, {
        invoiceId: body.invoiceId,
        concessionAmount: parseFloat(body.concessionAmount),
        reason: body.reason,
        adminUserId: userId,
      });

      return NextResponse.json({
        success: true,
        message: `Concession of ₹${body.concessionAmount} applied to invoice ${updated.invoiceNumber}.`,
        data: updated,
      });
    }

    // 2B. Save Reusable Fee Structure
    if (body.type === "SAVE_STRUCTURE") {
      if (
        !isSchool &&
        ((Array.isArray(body.instalments) && body.instalments.length > 0) ||
          body.lateFeeGraceDays !== undefined ||
          body.lateFeePerDay !== undefined ||
          (body.lateFeeMaxAmount !== undefined && body.lateFeeMaxAmount !== "") ||
          Boolean(body.includeTransportFee) ||
          Boolean(body.includeHostelFee))
      ) {
        throw new ForbiddenError(
          "Instalment plans, late-fee rules, and transport/hostel auto-additions are only available for School institutions."
        );
      }
      const saved = await saveFeeStructure(institutionId, {
        id: body.id,
        name: body.name,
        courseId: body.courseId,
        academicYearId: body.academicYearId,
        semester: body.semester !== undefined ? Number(body.semester) : undefined,
        amount: parseFloat(body.amount),
        items: body.items,
        ...(isSchool
          ? {
              instalments: Array.isArray(body.instalments) ? body.instalments : undefined,
              lateFeeGraceDays: body.lateFeeGraceDays !== undefined ? Number(body.lateFeeGraceDays) : undefined,
              lateFeePerDay: body.lateFeePerDay !== undefined ? Number(body.lateFeePerDay) : undefined,
              lateFeeMaxAmount: body.lateFeeMaxAmount !== undefined && body.lateFeeMaxAmount !== "" ? Number(body.lateFeeMaxAmount) : undefined,
              includeTransportFee: Boolean(body.includeTransportFee),
              transportFeeAmount: body.transportFeeAmount !== undefined ? Number(body.transportFeeAmount) : undefined,
              includeHostelFee: Boolean(body.includeHostelFee),
              hostelFeeAmount: body.hostelFeeAmount !== undefined ? Number(body.hostelFeeAmount) : undefined,
            }
          : {}),
        actorUserId: userId,
      });
      return NextResponse.json({
        success: true,
        message: `Fee structure "${saved.name}" saved.`,
        data: saved,
      });
    }

    // 2C. Process Fee Refund (Requires fees:refund permission)
    if (body.type === "REFUND") {
      if (!hasPermission(permissions, PERMISSIONS.FEES_REFUND, userRole)) {
        throw new ForbiddenError("Forbidden: Processing fee refunds requires fees:refund permission.");
      }
      if (!body.paymentId || !body.amount || !body.reason) {
        return NextResponse.json(
          { success: false, error: "Payment ID, refund amount, and reason are required." },
          { status: 400 }
        );
      }
      const refund = await processFeeRefund(institutionId, {
        paymentId: body.paymentId,
        amount: parseFloat(body.amount),
        reason: body.reason,
        refundMode: body.refundMode,
        actorUserId: userId,
      });
      return NextResponse.json({
        success: true,
        message: `Refund of ₹${refund.amount.toLocaleString()} processed.`,
        data: refund,
      });
    }

    // 2D. Generate Dynamic Invoice-Specific UPI QR (Does NOT mark invoice paid)
    if (body.type === "GENERATE_UPI_QR") {
      if (!body.invoiceId || !body.amount) {
        return NextResponse.json({ success: false, error: "Invoice ID and amount are required." }, { status: 400 });
      }
      const reqAmount = parseFloat(body.amount);
      if (!Number.isFinite(reqAmount) || reqAmount <= 0) {
        return NextResponse.json({ success: false, error: "Amount must be greater than zero." }, { status: 400 });
      }
      const [invoice, upiConfig, institution] = await Promise.all([
        db.feeInvoice.findFirst({
          where: { id: body.invoiceId, institutionId },
          // Explicit legacy-safe select (an `include` would request Stage-1
          // invoice columns such as academicYearId that may not exist yet).
          select: {
            id: true,
            invoiceNumber: true,
            title: true,
            totalAmount: true,
            paidAmount: true,
            outstandingAmount: true,
            status: true,
            dueDate: true,
            student: { select: { id: true, fullName: true, admissionNumber: true } },
          },
        }),
        PaymentGatewayService.getInstitutionUpiConfig(institutionId),
        db.institution.findUnique({ where: { id: institutionId }, select: { name: true } }),
      ]);
      if (!invoice) {
        return NextResponse.json({ success: false, error: "Fee invoice not found for this institution." }, { status: 404 });
      }
      if (invoice.outstandingAmount <= 0 || reqAmount > invoice.outstandingAmount + 0.001) {
        return NextResponse.json({ success: false, error: "Requested UPI QR amount exceeds remaining balance." }, { status: 400 });
      }
      if (!upiConfig.isEnabled || !upiConfig.upiId) {
        return NextResponse.json({ success: false, error: "Institution UPI collection is not configured or is disabled." }, { status: 400 });
      }
      const paymentRef = `UPI-${invoice.invoiceNumber || "INV"}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      const upiUri = buildUpiPaymentUri({
        upiId: upiConfig.upiId,
        displayName: upiConfig.displayName || institution?.name || "Institution Fee Counter",
        amount: reqAmount,
        invoiceNumber: invoice.invoiceNumber,
        paymentRef,
      });
      const qrDataUrl = await QRCode.toDataURL(upiUri, { width: 240, margin: 2 });
      await recordAuditLog(db, {
        institutionId,
        userId,
        action: "OFFLINE_UPI_QR_GENERATED",
        entityType: "FEE_INVOICE",
        entityId: invoice.id,
        newValuesJson: JSON.stringify({ invoiceNumber: invoice.invoiceNumber, amount: reqAmount, paymentRef }),
      });
      return NextResponse.json({
        success: true,
        data: {
          upiUri,
          qrDataUrl,
          paymentRef,
          amount: reqAmount,
          invoiceNumber: invoice.invoiceNumber,
          studentName: invoice.student?.fullName || "Student",
          merchantName: upiConfig.displayName || institution?.name || "Institution Fee Counter",
          upiId: upiConfig.upiId,
        },
      });
    }

    // 3. Record Offline / Authorized Payment
    //
    // Kept for backwards compatibility, but it now delegates to the same
    // parser + `recordFeePayment` write path as the canonical
    // `/api/admin/fees/collection` endpoint. This guarantees identical
    // reference validation, pending-verification behaviour and receipts, and
    // prevents a second, weaker payment write path from drifting.
    if (body.type === "PAYMENT") {
      const request = parseOfflineCollectionRequest(body);
      const paymentResult = await recordFeePayment(institutionId, {
        invoiceId: request.invoiceId,
        studentId: request.studentId,
        amount: request.amount,
        paymentMethod: request.paymentMethod,
        transactionRef: request.transactionRef,
        actorUserId: userId,
        actorDisplayName: actorDisplayName ?? undefined,
        remarks: request.remarks || undefined,
        confirmed: body.confirmed !== undefined ? Boolean(body.confirmed) : true,
        idempotencyKey: request.idempotencyKey,
        pendingVerification: request.paymentMethod !== "CASH",
        methodDetails: request.methodDetails,
      });

      return NextResponse.json({
        success: true,
        message:
          paymentResult.status === "SUCCESS"
            ? "Payment successfully recorded and receipt generated."
            : "Payment recorded as pending verification. No receipt has been issued.",
        data: paymentResult,
      });
    }

    // 4. Create Single Invoice
    if (!body.studentId || !body.title || !body.totalAmount || !body.dueDate) {
      return NextResponse.json(
        { success: false, error: "Student ID, title, total amount, and due date are required." },
        { status: 400 }
      );
    }

    const invoice = await createFeeInvoice(institutionId, {
      studentId: body.studentId,
      title: body.title,
      totalAmount: parseFloat(body.totalAmount),
      dueDate: new Date(body.dueDate),
      items: body.items || [{ description: body.title, amount: parseFloat(body.totalAmount) }],
    });

    return NextResponse.json({
      success: true,
      message: `Fee invoice ${invoice.invoiceNumber} created.`,
      data: invoice,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
