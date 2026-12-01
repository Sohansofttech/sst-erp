import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BillingIntegrationError, verifyWebhookSignature } from "@/lib/billing/razorpay";
import {
  markSubscriptionPaymentFailed,
  settleCapturedSubscriptionPayment,
} from "@/lib/billing/subscription-settlement";
import { fetchRazorpayPayment } from "@/lib/billing/razorpay";
import db from "@/lib/db";
import { markFeePaymentFailed, settleCapturedFeePayment } from "@/lib/services/fee-payment.service";

const paymentEntitySchema = z.object({
  id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  error_description: z.string().nullish(),
});

const webhookHeaderSchema = z.object({ event: z.string(), payload: z.unknown() });
const paymentPayloadSchema = z.object({
  payment: z.object({ entity: paymentEntitySchema }),
});

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  try {
    if (!verifyWebhookSignature(rawBody, req.headers.get("x-razorpay-signature"))) {
      return NextResponse.json({ success: false, error: "Invalid webhook signature." }, { status: 400 });
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ success: false, error: "Invalid webhook payload." }, { status: 400 });
    }
    const header = webhookHeaderSchema.safeParse(decoded);
    if (!header.success) {
      return NextResponse.json({ success: false, error: "Invalid webhook payload." }, { status: 400 });
    }
    if (header.data.event === "order.paid") {
      return NextResponse.json({ success: true, ignored: true });
    }
    if (!["payment.captured", "payment.failed"].includes(header.data.event)) {
      return NextResponse.json({ success: true, ignored: true });
    }
    const parsed = paymentPayloadSchema.safeParse(header.data.payload);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: "Invalid payment webhook payload." }, { status: 400 });
    }
    const payment = parsed.data.payment.entity;

    if (header.data.event === "payment.captured") {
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
          return NextResponse.json(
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
        return NextResponse.json({ success: true, alreadyProcessed: feePayment.status === "SUCCESS" });
      }
      await settleCapturedSubscriptionPayment({
        orderId: payment.order_id,
        paymentId: payment.id,
        amount: payment.amount,
        currency: payment.currency,
      });
    } else {
      const feePayment = await db.feePayment.findFirst({
        where: { gatewayOrderId: payment.order_id },
        select: { id: true },
      });
      if (feePayment) {
        await markFeePaymentFailed(payment.order_id);
        return NextResponse.json({ success: true });
      }
      await markSubscriptionPaymentFailed(payment.order_id, payment.error_description ?? null);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof BillingIntegrationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    console.error("[RazorpayWebhook] Processing failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ success: false, error: "Could not process Razorpay webhook." }, { status: 500 });
  }
}
