import { NextRequest, NextResponse } from "next/server";
import { requireAuth, getAuthErrorStatus } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import { z } from "zod";
import { fetchRazorpayPayment, verifyCheckoutSignature } from "@/lib/billing/razorpay";
import { settleCapturedFeePayment } from "@/lib/services/fee-payment.service";

const verificationSchema = z.object({
  invoiceId: z.uuid(),
  gatewayOrderId: z.string().regex(/^order_[A-Za-z0-9]+$/),
  gatewayTransactionId: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  gatewaySignature: z.string().regex(/^[\da-f]{64}$/i),
  paymentMethod: z.enum(["UPI", "NET_BANKING", "CREDIT_CARD", "DEBIT_CARD"]).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const body = await req.json();
    const { studentId: reqStudentId } = body;

    const targetStudentId = reqStudentId || session.studentId || session.activeChildId;
    if (!targetStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, targetStudentId);

    const parsed = verificationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid payment verification details." },
        { status: 400 }
      );
    }
    const input = parsed.data;

    const pendingPayment = await db.feePayment.findFirst({
      where: {
        institutionId: session.institutionId,
        studentId,
        invoiceId: input.invoiceId,
        gatewayOrderId: input.gatewayOrderId,
      },
      include: { invoice: true },
    });
    if (!pendingPayment) {
      return NextResponse.json({ success: false, error: "The Razorpay fee order was not found." }, { status: 404 });
    }
    if (pendingPayment.status === "SUCCESS" && pendingPayment.backendVerified) {
      const receipt = await db.feeReceipt.findUnique({ where: { feePaymentId: pendingPayment.id } });
      return NextResponse.json({
        success: true,
        message: "Payment was already verified.",
        data: {
          receiptNumber: receipt?.receiptNumber,
          amountPaid: pendingPayment.amount,
          invoiceStatus: pendingPayment.invoice.status,
          updatedOutstanding: pendingPayment.invoice.outstandingAmount,
        },
      });
    }

    if (!verifyCheckoutSignature(input.gatewayOrderId, input.gatewayTransactionId, input.gatewaySignature)) {
      return NextResponse.json({ success: false, error: "Razorpay payment signature is invalid." }, { status: 400 });
    }

    const providerPayment = await fetchRazorpayPayment(input.gatewayTransactionId);
    const expectedAmount = Math.round(pendingPayment.amount * 100);
    if (
      providerPayment.id !== input.gatewayTransactionId ||
      providerPayment.order_id !== input.gatewayOrderId ||
      Number(providerPayment.amount) !== expectedAmount ||
      providerPayment.currency !== "INR"
    ) {
      return NextResponse.json({ success: false, error: "Razorpay payment details do not match this invoice." }, { status: 409 });
    }
    if (providerPayment.status !== "captured" || providerPayment.captured !== true) {
      return NextResponse.json({ success: false, error: "Payment is not captured yet." }, { status: 409 });
    }

    const paymentResult = await settleCapturedFeePayment({
      orderId: input.gatewayOrderId,
      paymentId: input.gatewayTransactionId,
      amountInPaise: expectedAmount,
      currency: "INR",
      paymentMethod: providerPayment.method ?? input.paymentMethod,
      gatewaySignature: input.gatewaySignature,
    });
    const candidateOutstanding =
      "outstandingAmount" in paymentResult
        ? paymentResult.outstandingAmount
        : undefined;
    const outstandingAmount = candidateOutstanding ?? pendingPayment.invoice.outstandingAmount;
    const invoiceStatus =
      "outstandingAmount" in paymentResult
        ? outstandingAmount <= 0 ? "PAID" : "PARTIAL"
        : pendingPayment.invoice.status;

    return NextResponse.json({
      success: true,
      message: "Payment successfully verified by backend and receipt generated.",
      data: {
        receiptNumber: paymentResult.receiptNumber,
        amountPaid: pendingPayment.amount,
        receiptPdfUrl: paymentResult.receiptNumber ? `/api/student/fees/receipt?paymentId=${pendingPayment.id}&format=pdf` : null,
        updatedOutstanding: outstandingAmount,
        invoiceStatus,
      },
    });
  } catch (err: unknown) {
    console.error("Payment verification failed:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Backend payment verification failed." },
      { status: getAuthErrorStatus(err) ?? 400 }
    );
  }
}
