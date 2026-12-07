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
  parseAmountInPaise,
  searchFeeCollectionStudents,
} from "@/lib/services/fee-collection.service";
import { recordFeePayment } from "@/lib/services/institution-admin.service";

const paymentMethods = new Set([
  "CASH",
  "UPI",
  "CARD_POS",
  "CHEQUE",
  "BANK_TRANSFER",
]);

function readText(value: unknown, maxLength = 160) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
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
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();
    const studentId = readText(body.studentId, 64);
    const invoiceId = readText(body.invoiceId, 64);
    const paymentMethod = readText(body.paymentMethod, 24).toUpperCase();
    const amountPaise = parseAmountInPaise(body.amount);
    const idempotencyKey = readText(body.idempotencyKey, 120);
    const remarks = readText(body.remarks, 500);
    const details =
      body.methodDetails && typeof body.methodDetails === "object"
        ? body.methodDetails
        : {};

    if (!studentId || !invoiceId || !paymentMethods.has(paymentMethod)) {
      throw new FeeCollectionError("Student, invoice, and a valid payment method are required.", 400);
    }
    if (!isValidUuid(studentId) || !isValidUuid(invoiceId)) {
      throw new FeeCollectionError("Invalid student or invoice ID.", 400);
    }
    if (!amountPaise) {
      throw new FeeCollectionError("Enter a valid payment amount greater than zero with up to two decimals.", 400);
    }

    const methodDetails: Record<string, string> = {};
    let transactionRef = "";
    if (paymentMethod === "CASH") {
      methodDetails.counterReference = readText(details.counterReference, 120);
      transactionRef =
        methodDetails.counterReference ||
        (idempotencyKey ? `CASH-${idempotencyKey}` : "");
    } else if (paymentMethod === "UPI" || paymentMethod === "CARD_POS" || paymentMethod === "BANK_TRANSFER") {
      methodDetails.reference = readText(details.reference, 120);
      if (!methodDetails.reference) {
        throw new FeeCollectionError("A transaction or bank reference is required for this payment method.", 400);
      }
      if (paymentMethod === "BANK_TRANSFER") {
        methodDetails.transferDate = readText(details.transferDate, 10);
        methodDetails.bankName = readText(details.bankName, 100);
        if (!validDate(methodDetails.transferDate)) {
          throw new FeeCollectionError("Enter a valid bank transfer date.", 400);
        }
      }
      transactionRef = `${paymentMethod}-${methodDetails.reference}`;
    } else {
      methodDetails.chequeNumber = readText(details.chequeNumber, 64);
      methodDetails.bankName = readText(details.bankName, 100);
      methodDetails.chequeDate = readText(details.chequeDate, 10);
      if (
        !methodDetails.chequeNumber ||
        !methodDetails.bankName ||
        !validDate(methodDetails.chequeDate)
      ) {
        throw new FeeCollectionError("Cheque number, bank name, and a valid cheque date are required.", 400);
      }
      transactionRef = `CHEQUE-${methodDetails.chequeNumber}`;
    }

    if (!transactionRef || transactionRef.length > 200) {
      throw new FeeCollectionError("A valid payment reference is required.", 400);
    }

    const result = await recordFeePayment(institutionId, {
      invoiceId,
      studentId,
      amount: amountPaise / 100,
      paymentMethod,
      transactionRef,
      actorUserId: userId,
      remarks,
      idempotencyKey: idempotencyKey || undefined,
      pendingVerification: paymentMethod !== "CASH",
      methodDetails,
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
