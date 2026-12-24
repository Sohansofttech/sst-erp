import db from "../db";
import { recordAudit } from "./audit.service";
import { notifyStudentAndParents } from "./notification.service";
import crypto from "crypto";
import { PaymentGatewayService } from "./payment-gateway.service";
import { RazorpayAdapter } from "./payments/razorpay.adapter";
import { lockFeeInvoiceForUpdate } from "@/lib/db/concurrency";
import {
  detectFeeSchemaCapabilities,
  LEGACY_FEE_PAYMENT_SELECT,
} from "@/lib/fees/schema-capabilities";
import { issueReceiptForPayment } from "./fee-receipt.service";

export interface VerifyPaymentInput {
  institutionId: string;
  studentId: string;
  invoiceId: string;
  amount: number;
  paymentMethod: "UPI" | "NET_BANKING" | "CREDIT_CARD" | "DEBIT_CARD";
  gatewayOrderId: string;
  gatewayTransactionId: string;
  gatewaySignature?: string;
  actorUserId?: string;
}

/**
 * Backend Payment Verification Service
 * Rule 5: Payment status must be confirmed by the backend. Never trust only frontend payment-success.
 */
export async function verifyAndProcessPayment(input: VerifyPaymentInput) {
  const {
    institutionId,
    studentId,
    invoiceId,
    amount,
    paymentMethod,
    gatewayOrderId,
    gatewayTransactionId,
    gatewaySignature,
    actorUserId,
  } = input;

  if (amount <= 0) {
    throw new Error("Invalid payment amount.");
  }

  const isProduction = process.env.NODE_ENV === "production";
  const allowMockSignatures =
    !isProduction && process.env.ENABLE_MOCK_PAYMENT_SIGNATURES === "true";
  const isMockSignature =
    Boolean(gatewaySignature?.startsWith("sig_mock_")) || gatewaySignature === "VALID_DEMO_SIG";

  // In production, mock signatures are unconditionally rejected before database lookups
  if (isProduction && isMockSignature) {
    throw new Error("Payment signature verification failed. Mock payment signatures are strictly forbidden in production environments.");
  }

  // 1. Fetch invoice and verify tenant & ownership
  const invoice = await db.feeInvoice.findUnique({
    where: { id: invoiceId },
    // Explicit legacy-safe select (an `include` would request Stage-1 columns).
    select: {
      id: true,
      institutionId: true,
      studentId: true,
      invoiceNumber: true,
      title: true,
      totalAmount: true,
      paidAmount: true,
      outstandingAmount: true,
      status: true,
      student: { select: { userId: true } },
    },
  });

  if (!invoice) {
    throw new Error("Fee invoice not found.");
  }

  if (invoice.institutionId !== institutionId) {
    throw new Error("Tenant mismatch on fee invoice.");
  }

  if (invoice.studentId !== studentId) {
    throw new Error("Unauthorized: Invoice does not belong to specified student.");
  }

  if (invoice.outstandingAmount <= 0) {
    throw new Error("This invoice is already fully settled.");
  }

  if (amount > invoice.outstandingAmount) {
    throw new Error(`Payment amount (₹${amount}) exceeds remaining balance of ₹${invoice.outstandingAmount}`);
  }

  // 2. Cryptographic/Backend validation
  // Ensure transactionRef is unique within the institution and not previously used
  const existingTxn = await db.feePayment.findFirst({
    where: { institutionId, transactionRef: gatewayTransactionId },
    select: { id: true },
  });

  if (existingTxn) {
    throw new Error("Double payment detected: Transaction reference has already been processed.");
  }

  // Retrieve institution's active default payment gateway to verify merchant signature
  const defaultGateway = await PaymentGatewayService.getDecryptedDefaultGateway(institutionId).catch(() => null);
  const merchantSecret = defaultGateway
    ? (defaultGateway.credentials as any)?.keySecret || (defaultGateway.credentials as any)?.secretKey
    : null;

  let isSignatureValid = false;

  if (merchantSecret && gatewaySignature && !isMockSignature) {
    // Verify using institution's specific merchant secret
    isSignatureValid = RazorpayAdapter.verifyPaymentSignature(
      gatewayOrderId,
      gatewayTransactionId,
      gatewaySignature,
      merchantSecret
    );
  }

  if (!isSignatureValid) {
    // Fallback: system-level HMAC verification (only when PAYMENT_GATEWAY_SECRET is explicitly configured)
    const gatewaySecret = process.env.PAYMENT_GATEWAY_SECRET;
    if (gatewaySecret && gatewaySignature && !isMockSignature) {
      try {
        const expectedSignature = crypto
          .createHmac("sha256", gatewaySecret.trim())
          .update(`${gatewayOrderId}|${gatewayTransactionId}|${amount}`)
          .digest("hex");

        const sigBuffer = Buffer.from(gatewaySignature, "hex");
        const expectedBuffer = Buffer.from(expectedSignature, "hex");

        if (sigBuffer.length > 0 && sigBuffer.length === expectedBuffer.length) {
          isSignatureValid = crypto.timingSafeEqual(sigBuffer, expectedBuffer);
        }
      } catch {
        isSignatureValid = false;
      }
    }

    if (!isSignatureValid && allowMockSignatures && isMockSignature) {
      isSignatureValid = true;
    }
  }

  if (!isSignatureValid) {
    throw new Error("Payment signature verification failed. Untrusted payment attempt rejected.");
  }

  // 3. Process payment and generate receipt inside a row-locked transaction
  const result = await db.$transaction(async (tx) => {
    const caps = await detectFeeSchemaCapabilities(tx);
    await lockFeeInvoiceForUpdate(tx, invoiceId, institutionId);

    const lockedInvoice = await tx.feeInvoice.findFirst({
      where: { id: invoiceId, institutionId, studentId },
      select: {
        id: true,
        institutionId: true,
        studentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        status: true,
      },
    });
    if (!lockedInvoice) {
      throw new Error("Fee invoice not found.");
    }
    if (lockedInvoice.outstandingAmount <= 0) {
      throw new Error("This invoice is already fully settled.");
    }
    if (amount > lockedInvoice.outstandingAmount) {
      throw new Error(`Payment amount (₹${amount}) exceeds remaining balance of ₹${lockedInvoice.outstandingAmount}`);
    }

    const dupTxn = await tx.feePayment.findFirst({
      where: { institutionId, transactionRef: gatewayTransactionId },
      select: { id: true },
    });
    if (dupTxn) {
      throw new Error("Double payment detected: Transaction reference has already been processed.");
    }

    // Record payment
    const payment = await tx.feePayment.create({
      data: {
        institutionId,
        invoiceId,
        studentId,
        amount,
        paymentMethod,
        transactionRef: gatewayTransactionId,
        gatewayOrderId,
        gatewaySignature: gatewaySignature || "VERIFIED_BY_BACKEND",
        status: "SUCCESS",
        backendVerified: true,
        verifiedAt: new Date(),
        ...(caps.feePaymentExtended
          ? { paymentDate: new Date(), paymentSource: "ONLINE" }
          : {}),
      },
      select: LEGACY_FEE_PAYMENT_SELECT,
    });

    // Update invoice balance from locked row
    const newPaidAmount = Math.min(lockedInvoice.totalAmount, lockedInvoice.paidAmount + amount);
    const newOutstanding = Math.max(0, lockedInvoice.totalAmount - newPaidAmount);
    const newStatus = newOutstanding <= 0 ? "PAID" : "PARTIAL";

    const updatedInvoice = await tx.feeInvoice.update({
      where: { id: invoiceId },
      data: {
        paidAmount: newPaidAmount,
        outstandingAmount: newOutstanding,
        status: newStatus,
      },
      select: { id: true },
    });

    // Generate receipt through the shared institution-scoped receipt engine.
    const receipt = await issueReceiptForPayment(tx, {
      institutionId,
      feePaymentId: payment.id,
      amountPaid: amount,
      paymentMode: paymentMethod,
      issuedAt: new Date(),
      generatedByName: "Online Payment",
    });

    return { payment, updatedInvoice, receipt };
  });

  // 4. Record audit log
  await recordAudit({
    institutionId,
    actorUserId: actorUserId || invoice.student.userId,
    action: "PAYMENT_VERIFIED",
    entityType: "FEE_PAYMENT",
    entityId: result.payment.id,
    newValues: {
      amount,
      receiptNumber: result.receipt.receiptNumber,
      invoiceNumber: invoice.invoiceNumber,
      transactionRef: gatewayTransactionId,
    },
  });

  // 5. Send notification to student and linked parents
  await notifyStudentAndParents({
    institutionId,
    studentIds: [studentId],
    title: `Fee Payment Confirmed: ${result.receipt.receiptNumber}`,
    message: `Payment of ₹${amount.toLocaleString("en-IN")} for ${invoice.title} was successfully verified. Receipt ${result.receipt.receiptNumber} generated.`,
    category: "FEE",
  });

  return result;
}
