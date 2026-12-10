import { NextRequest, NextResponse } from "next/server";
import {
  handleAdminApiError,
  requireActiveSubscription,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { isValidUuid } from "@/lib/utils/credential-helpers";
import {
  FeeCollectionError,
  getFeeCollectionStudentDetails,
  parseOfflineCollectionRequest,
  searchFeeCollectionStudents,
} from "@/lib/services/fee-collection.service";
import { recordFeePayment } from "@/lib/services/institution-admin.service";

function readText(value: unknown, maxLength = 160) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);
    const params = req.nextUrl.searchParams;
    const studentId = readText(params.get("studentId"), 64);

    if (studentId) {
      if (!isValidUuid(studentId)) {
        throw new FeeCollectionError("Invalid student ID.", 400);
      }
      const student = await getFeeCollectionStudentDetails(institutionId, studentId);
      if (!student) {
        return NextResponse.json(
          { success: false, error: "Student not found in this institution." },
          { status: 404 },
        );
      }
      return NextResponse.json({ success: true, data: student });
    }

    const feeStatus = readText(params.get("feeStatus"), 24).toUpperCase();
    const allowedStatuses = new Set(["ALL", "OUTSTANDING", "PARTIAL", "PAID", "OVERDUE"]);
    if (feeStatus && !allowedStatuses.has(feeStatus)) {
      throw new FeeCollectionError("Invalid fee status filter.", 400);
    }

    const academicYearId = readText(params.get("academicYearId"), 64);
    const classId = readText(params.get("classId"), 64);
    const sectionId = readText(params.get("sectionId"), 64);
    if (
      [academicYearId, classId, sectionId].some(
        (id) => id && !isValidUuid(id),
      )
    ) {
      throw new FeeCollectionError("Invalid academic year, class, or section filter.", 400);
    }

    const result = await searchFeeCollectionStudents(institutionId, {
      search: readText(params.get("search"), 120),
      academicYearId: academicYearId || undefined,
      classId: classId || undefined,
      sectionId: sectionId || undefined,
      feeStatus: (feeStatus || "ALL") as
        | "ALL"
        | "OUTSTANDING"
        | "PARTIAL"
        | "PAID"
        | "OVERDUE",
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, actorDisplayName } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();
    // Canonical validation shared with the legacy `/api/admin/fees` PAYMENT
    // action. Never trust client amounts, payment status, or generator names.
    const request = parseOfflineCollectionRequest(body);

    const result = await recordFeePayment(institutionId, {
      invoiceId: request.invoiceId,
      studentId: request.studentId,
      amount: request.amount,
      paymentMethod: request.paymentMethod,
      transactionRef: request.transactionRef,
      actorUserId: userId,
      actorDisplayName: actorDisplayName ?? undefined,
      remarks: request.remarks,
      confirmed: request.confirmed,
      idempotencyKey: request.idempotencyKey,
      // UPI/card/cheque/bank transfer stay PENDING until an authorised
      // verification step; cash settles immediately.
      pendingVerification: request.paymentMethod !== "CASH",
      methodDetails: request.methodDetails,
    });

    return NextResponse.json({
      success: true,
      message:
        result.status === "SUCCESS"
          ? "Cash payment recorded and receipt generated."
          : "Payment recorded as pending verification. No receipt has been issued.",
      data: result,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
