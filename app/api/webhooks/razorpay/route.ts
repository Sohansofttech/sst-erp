import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import db from "@/lib/db";
import {
  BillingIntegrationError,
  fetchRazorpayPayment,
  getRazorpayProvider,
  verifyWebhookSignature,
} from "@/lib/billing/razorpay";
import { PaymentGatewayService } from "@/lib/services/payment-gateway.service";
import {
  markSubscriptionPaymentFailed,
  settleCapturedSubscriptionPayment,
} from "@/lib/billing/subscription-settlement";
import { markFeePaymentFailed, settleCapturedFeePayment } from "@/lib/services/fee-payment.service";
import { attachKnownSubscriptionOrder } from "@/lib/billing/subscription-order-recovery";
import { billingJson } from "@/lib/billing/api-response";

const SUBSCRIPTION_WEBHOOK_PROVIDER = "RAZORPAY_SUBSCRIPTION";

const paymentEntitySchema = z.object({
  id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string().optional(),
  captured: z.boolean().optional(),
  error_description: z.string().nullish(),
  notes: z.record(z.string(), z.unknown()).optional(),
});

const webhookHeaderSchema = z.object({
  event: z.string(),
  event_id: z.string().optional(),
  payload: z.unknown(),
});
const paymentPayloadSchema = z.object({
  payment: z.object({ entity: paymentEntitySchema }),
  order: z.object({
    entity: z.object({
      id: z.string().regex(/^order_[A-Za-z0-9]+$/),
      amount: z.number().int().positive(),
      amount_paid: z.number().int().nonnegative(),
      amount_due: z.number().int().nonnegative(),
      currency: z.string().length(3),
      status: z.string(),
    }),
  }).optional(),
});

function buildDeterministicEventId(
  req: NextRequest,
  event: string,
  payloadEventId: string | undefined,
  paymentId: string,
  rawBody: string,
) {
  const headerEventId = req.headers.get("x-razorpay-event-id")?.trim();
  if (headerEventId) {
    return `sub_razorpay:${headerEventId}`;
  }
  const normalizedPayloadEventId = payloadEventId?.trim();
  if (normalizedPayloadEventId) {
    return `sub_razorpay:${normalizedPayloadEventId}`;
  }
  if (paymentId) {
    return `sub_razorpay:${event}:${paymentId}`;
  }
  return `sub_razorpay:sha256:${createHash("sha256").update(rawBody).digest("hex")}`;
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  let claimedEventId: string | null = null;
  let claimedToken: string | null = null;

  try {
    if (!verifyWebhookSignature(rawBody, req.headers.get("x-razorpay-signature"))) {
      return billingJson({ success: false, error: "Invalid webhook signature." }, { status: 401 });
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(rawBody);
    } catch {
      return billingJson({ success: false, error: "Invalid webhook payload." }, { status: 400 });
    }
    const header = webhookHeaderSchema.safeParse(decoded);
    if (!header.success) {
      return billingJson({ success: false, error: "Invalid webhook payload." }, { status: 400 });
    }
    if (!["payment.captured", "payment.failed", "order.paid"].includes(header.data.event)) {
      return billingJson({ success: true, ignored: true });
    }
    const parsed = paymentPayloadSchema.safeParse(header.data.payload);
    if (!parsed.success) {
      return billingJson({ success: false, error: "Invalid payment webhook payload." }, { status: 400 });
    }
    const payment = parsed.data.payment.entity;
    const order = parsed.data.order?.entity;
    const isCaptureEvent = header.data.event === "payment.captured" || header.data.event === "order.paid";
    if (header.data.event === "order.paid" && (
      !order ||
      order.id !== payment.order_id ||
      order.status !== "paid" ||
      order.amount !== payment.amount ||
      order.amount_paid !== payment.amount ||
      order.amount_due !== 0 ||
      order.currency.toUpperCase() !== payment.currency.toUpperCase()
    )) {
      return billingJson({ success: false, error: "Paid order details do not match the captured payment." }, { status: 409 });
    }
    if (isCaptureEvent && (payment.status !== "captured" || payment.captured !== true)) {
      return billingJson({ success: false, error: "Payment is not captured." }, { status: 409 });
    }

    if (isCaptureEvent) {
      const feePayment = await db.feePayment.findFirst({
        where: { gatewayOrderId: payment.order_id },
        include: { invoice: true },
      });
      if (feePayment) {
        const providerPayment = await fetchRazorpayPayment(payment.id);
        if (
          providerPayment.id !== payment.id ||
          providerPayment.order_id !== payment.order_id ||
          Number(providerPayment.amount) !== payment.amount ||
          String(providerPayment.currency) !== payment.currency ||
          providerPayment.status !== "captured" ||
          providerPayment.captured !== true
        ) {
          return billingJson(
            { success: false, error: "Captured fee payment does not match the server-created order." },
            { status: 409 },
          );
        }
        await settleCapturedFeePayment({
          orderId: payment.order_id,
          paymentId: payment.id,
          amountInPaise: payment.amount,
          currency: payment.currency,
          paymentMethod: providerPayment.method,
        });
        return billingJson({ success: true, alreadyProcessed: feePayment.status === "SUCCESS" });
      }
    } else {
      const feePayment = await db.feePayment.findFirst({
        where: { gatewayOrderId: payment.order_id },
        select: { id: true },
      });
      if (feePayment) {
        await markFeePaymentFailed(payment.order_id);
        return billingJson({ success: true });
      }
    }

    let orderPayment = await db.payment.findUnique({
      where: { providerOrderId: payment.order_id },
      include: { invoice: { select: { id: true, institutionId: true } } },
    });
    if (!orderPayment) {
      const recoveryNotes = payment.notes;
      const invoiceId = typeof recoveryNotes?.invoice_id === "string" ? recoveryNotes.invoice_id.trim() : "";
      const institutionId = typeof recoveryNotes?.institution_id === "string" ? recoveryNotes.institution_id.trim() : "";
      const attached = invoiceId && institutionId
        ? await attachKnownSubscriptionOrder({
            orderId: payment.order_id,
            invoiceId,
            institutionId,
            amount: payment.amount,
            currency: payment.currency,
            notes: recoveryNotes,
          })
        : false;
      if (attached) {
        orderPayment = await db.payment.findUnique({
          where: { providerOrderId: payment.order_id },
          include: { invoice: { select: { id: true, institutionId: true } } },
        });
      }
    }
    if (!orderPayment || orderPayment.provider !== getRazorpayProvider()) {
      return billingJson({ success: false, error: "The payment order was not found." }, { status: 404 });
    }

    const institutionId = orderPayment.invoice.institutionId;
    if (!institutionId) {
      return billingJson({ success: false, error: "This invoice is retained as historical billing data and cannot be settled." }, { status: 409 });
    }
    const notes = payment.notes;
    const noteInstitutionId = typeof notes?.institution_id === "string" && notes.institution_id.trim()
      ? notes.institution_id.trim()
      : null;
    const noteInvoiceId = typeof notes?.invoice_id === "string" && notes.invoice_id.trim()
      ? notes.invoice_id.trim()
      : null;

    if (
      (noteInstitutionId && noteInstitutionId !== institutionId) ||
      (noteInvoiceId && noteInvoiceId !== orderPayment.invoice.id)
    ) {
      return billingJson({ success: false, error: "Webhook payment notes do not match this order." }, { status: 409 });
    }

    const eventId = buildDeterministicEventId(
      req,
      header.data.event,
      header.data.event_id,
      payment.id,
      rawBody,
    );
    const claim = await PaymentGatewayService.beginWebhookEvent(
      eventId,
      institutionId,
      SUBSCRIPTION_WEBHOOK_PROVIDER,
      { requirePersistence: true },
    );

    if (claim.status === "DUPLICATE") {
      return billingJson({ success: true, duplicate: true });
    }
    if (claim.status === "IN_PROGRESS") {
      return billingJson(
        { success: false, retryable: true, error: "Webhook event is currently being processed." },
        { status: 409 },
      );
    }

    claimedEventId = eventId;
    claimedToken = claim.claimToken;

    if (isCaptureEvent) {
      await settleCapturedSubscriptionPayment({
        orderId: payment.order_id,
        paymentId: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        expectedInstitutionId: noteInstitutionId,
        expectedInvoiceId: noteInvoiceId,
        allowFailedOrderRetry: true,
      });
    } else {
      await markSubscriptionPaymentFailed(payment.order_id, payment.error_description ?? null, {
        failedPaymentId: payment.id,
        expectedInstitutionId: noteInstitutionId,
      });
    }

    const completion = await PaymentGatewayService.completeWebhookEvent(
      eventId,
      institutionId,
      SUBSCRIPTION_WEBHOOK_PROVIDER,
      claim.claimToken,
      { requirePersistence: true },
    );
    claimedEventId = null;
    claimedToken = null;

    if (!completion.completed) {
      console.warn("[RazorpayWebhook] Event claim lost before completion", {
        event: header.data.event,
      });
    }

    return billingJson({ success: true });
  } catch (error) {
    if (claimedEventId && claimedToken) {
      const release = await PaymentGatewayService.releaseWebhookEvent(claimedEventId, claimedToken, {
        failureCode: error instanceof BillingIntegrationError ? error.code : "PROCESSING_FAILED",
      });
      if (!release.released) {
        console.warn("[RazorpayWebhook] Processing claim could not be released after failure", {
          eventId: claimedEventId,
        });
      }
    }
    if (error instanceof BillingIntegrationError) {
      return billingJson({ success: false, error: error.message }, { status: error.statusCode });
    }
    console.error("[RazorpayWebhook] Processing failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return billingJson({ success: false, error: "Could not process Razorpay webhook." }, { status: 500 });
  }
}
