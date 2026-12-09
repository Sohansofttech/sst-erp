import db from "@/lib/db";
import { BillingIntegrationError } from "@/lib/billing/razorpay";
import { lockFeeInvoiceForUpdate } from "@/lib/db/concurrency";
import {
  detectFeeSchemaCapabilities,
  LEGACY_FEE_PAYMENT_SELECT,
} from "@/lib/fees/schema-capabilities";
import { issueReceiptForPayment } from "./fee-receipt.service";

function paymentMethodLabel(method: unknown) {
  if (typeof method !== "string") return "RAZORPAY";
  const normalized = method.trim().toUpperCase();
  if (normalized === "UPI") return "UPI";
  if (normalized === "CARD") return "CREDIT_CARD";
  if (normalized === "NETBANKING") return "NET_BANKING";
  return "RAZORPAY";
}

export async function settleCapturedFeePayment(input: {
  orderId: string;
  paymentId: string;
  amountInPaise: number;
  currency: string;
  paymentMethod?: unknown;
  gatewaySignature?: string;
}) {
  return db.$transaction(async (tx) => {
    const caps = await detectFeeSchemaCapabilities(tx);
    const payment = await tx.feePayment.findFirst({
      where: {
        gatewayOrderId: input.orderId,
      },
      // Legacy-safe: `include`/no-select would request Stage-1 columns.
      select: LEGACY_FEE_PAYMENT_SELECT,
    });

    if (!payment) {
      throw new BillingIntegrationError("The fee payment order was not found.", 404, "FEE_PAYMENT_ORDER_NOT_FOUND");
    }

    await lockFeeInvoiceForUpdate(tx, payment.invoiceId, payment.institutionId);
    const [lockedInvoice, lockedPayment] = await Promise.all([
      tx.feeInvoice.findFirst({
        where: { id: payment.invoiceId, institutionId: payment.institutionId },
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
      }),
      tx.feePayment.findFirst({
        where: { id: payment.id, institutionId: payment.institutionId },
        select: LEGACY_FEE_PAYMENT_SELECT,
      }),
    ]);
    if (!lockedInvoice) {
      throw new BillingIntegrationError("The fee invoice was not found.", 404, "FEE_INVOICE_NOT_FOUND");
    }
    const activePayment = lockedPayment ?? payment;

    if (activePayment.status === "SUCCESS" && activePayment.backendVerified) {
      if (activePayment.transactionRef !== input.paymentId) {
        throw new BillingIntegrationError("This fee order was already settled with another payment.", 409, "FEE_ORDER_ALREADY_SETTLED");
      }
      return { alreadyProcessed: true, receiptNumber: (await tx.feeReceipt.findUnique({ where: { feePaymentId: activePayment.id }, select: { receiptNumber: true } }))?.receiptNumber ?? null };
    }

    const amount = Number(activePayment.amount);
    if (
      input.currency !== "INR" ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      Math.round(amount * 100) !== input.amountInPaise
    ) {
      throw new BillingIntegrationError("The fee payment amount or currency does not match the server invoice.", 409, "FEE_PAYMENT_AMOUNT_MISMATCH");
    }

    if (lockedInvoice.institutionId !== payment.institutionId || lockedInvoice.studentId !== payment.studentId) {
      throw new BillingIntegrationError("The fee payment belongs to a mismatched invoice or institution.", 409, "FEE_PAYMENT_TENANT_MISMATCH");
    }

    if (lockedInvoice.outstandingAmount <= 0) {
      throw new BillingIntegrationError("This invoice is already fully settled.", 409, "FEE_INVOICE_ALREADY_PAID");
    }
    if (amount > lockedInvoice.outstandingAmount) {
      throw new BillingIntegrationError("The payment amount exceeds the invoice's remaining balance.", 409, "FEE_PAYMENT_AMOUNT_EXCEEDS_OUTSTANDING");
    }

    const paidAmount = Math.min(
      lockedInvoice.totalAmount,
      lockedInvoice.paidAmount + amount,
    );
    const outstandingAmount = Math.max(0, lockedInvoice.totalAmount - paidAmount);

    const updatedPayment = await tx.feePayment.update({
      where: { id: payment.id },
      data: {
        amount,
        transactionRef: input.paymentId,
        paymentMethod: paymentMethodLabel(input.paymentMethod),
        gatewaySignature: input.gatewaySignature ?? "VERIFIED_BY_WEBHOOK",
        status: "SUCCESS",
        backendVerified: true,
        verifiedAt: new Date(),
        ...(caps.feePaymentExtended
          ? { paymentDate: new Date(), paymentSource: "ONLINE" }
          : {}),
      },
      select: LEGACY_FEE_PAYMENT_SELECT,
    });

    await tx.feeInvoice.update({
      where: { id: payment.invoiceId },
      data: {
        paidAmount,
        outstandingAmount,
        status: outstandingAmount <= 0 ? "PAID" : "PARTIAL",
      },
      select: { id: true },
    });

    const receipt = await issueReceiptForPayment(tx, {
      institutionId: payment.institutionId,
      feePaymentId: updatedPayment.id,
      amountPaid: amount,
      paymentMode: updatedPayment.paymentMethod,
      issuedAt: new Date(),
      generatedByName: "Online Payment",
    });

    return {
      alreadyProcessed: false,
      receiptNumber: receipt.receiptNumber,
      paidAmount,
      outstandingAmount,
    };
  });
}

export async function markFeePaymentFailed(orderId: string) {
  const payment = await db.feePayment.findFirst({
    where: { gatewayOrderId: orderId },
    select: { id: true, status: true },
  });
  if (!payment) return { alreadyProcessed: true };
  if (payment.status === "SUCCESS") return { alreadyProcessed: true };
  await db.feePayment.update({
    where: { id: payment.id },
    data: {
      status: "FAILED",
      backendVerified: false,
    },
    select: { id: true },
  });
  return { alreadyProcessed: false };
}
