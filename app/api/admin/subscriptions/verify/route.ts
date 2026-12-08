import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import db from "@/lib/db";
import { UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import {
  BillingIntegrationError,
  fetchRazorpayPayment,
  getRazorpayProvider,
  verifyCheckoutSignature,
} from "@/lib/billing/razorpay";
import {
  markSubscriptionPaymentFailed,
  settleCapturedSubscriptionPayment,
} from "@/lib/billing/subscription-settlement";
import { attachKnownSubscriptionOrder } from "@/lib/billing/subscription-order-recovery";

const requestSchema = z.object({
  orderId: z.string().regex(/^order_[A-Za-z0-9]+$/),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  signature: z.string().regex(/^[\da-f]{64}$/i),
});

function errorResponse(error: unknown) {
  if (error instanceof BillingIntegrationError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
  }
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 401 });
  }
  if (error instanceof ForbiddenError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 403 });
  }
  console.error("[SubscriptionBilling] Payment verification failed", {
    name: error instanceof Error ? error.name : "UnknownError",
  });
  return NextResponse.json({ success: false, error: "Could not verify the subscription payment." }, { status: 500 });
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireInstitutionAdminSession(req);
    const institutionId = z.uuid().safeParse(session.institutionId);
    if (!institutionId.success) {
      return NextResponse.json({ success: false, error: "Your institution account is not linked to billing." }, { status: 403 });
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 });
    }
    const input = requestSchema.safeParse(rawBody);
    if (!input.success) {
      return NextResponse.json({ success: false, error: "Invalid payment verification details." }, { status: 400 });
    }

    if (!verifyCheckoutSignature(input.data.orderId, input.data.paymentId, input.data.signature)) {
      return NextResponse.json({ success: false, error: "Razorpay payment signature is invalid." }, { status: 400 });
    }

    let payment = await db.payment.findUnique({
      where: { providerOrderId: input.data.orderId },
      include: { invoice: { select: { institutionId: true, total: true, currency: true } } },
    });
    let providerPayment: Awaited<ReturnType<typeof fetchRazorpayPayment>> | null = null;
    if (!payment) {
      providerPayment = await fetchRazorpayPayment(input.data.paymentId);
      const notes = providerPayment.notes && typeof providerPayment.notes === "object" && !Array.isArray(providerPayment.notes)
        ? providerPayment.notes as Record<string, unknown>
        : null;
      const noteInstitutionId = typeof notes?.institution_id === "string" ? notes.institution_id.trim() : "";
      const noteInvoiceId = typeof notes?.invoice_id === "string" ? notes.invoice_id.trim() : "";
      const attached =
        providerPayment.id === input.data.paymentId &&
        providerPayment.order_id === input.data.orderId &&
        noteInstitutionId === institutionId.data &&
        noteInvoiceId &&
        typeof providerPayment.amount === "number" &&
        typeof providerPayment.currency === "string"
          ? await attachKnownSubscriptionOrder({
              orderId: input.data.orderId,
              invoiceId: noteInvoiceId,
              institutionId: noteInstitutionId,
              amount: providerPayment.amount,
              currency: providerPayment.currency,
              notes,
            })
          : false;
      if (attached) {
        payment = await db.payment.findUnique({
          where: { providerOrderId: input.data.orderId },
          include: { invoice: { select: { institutionId: true, total: true, currency: true } } },
        });
      }
    }
    if (!payment || payment.provider !== getRazorpayProvider() || payment.invoice.institutionId !== institutionId.data) {
      return NextResponse.json({ success: false, error: "The payment order was not found." }, { status: 404 });
    }

    providerPayment ??= await fetchRazorpayPayment(input.data.paymentId);
    const amount = Math.round(Number(payment.amount) * 100);
    const providerCurrency = String(providerPayment.currency || "").trim().toUpperCase();
    const notes = providerPayment.notes && typeof providerPayment.notes === "object" && !Array.isArray(providerPayment.notes)
      ? (providerPayment.notes as Record<string, unknown>)
      : null;
    const noteInstitutionId = typeof notes?.institution_id === "string" ? notes.institution_id.trim() : null;
    const noteInvoiceId = typeof notes?.invoice_id === "string" ? notes.invoice_id.trim() : null;

    if (
      providerPayment.id !== input.data.paymentId ||
      providerPayment.order_id !== input.data.orderId ||
      Number(providerPayment.amount) !== amount ||
      providerCurrency !== payment.currency.toUpperCase() ||
      payment.currency.toUpperCase() !== payment.invoice.currency.toUpperCase() ||
      (noteInstitutionId && noteInstitutionId !== institutionId.data) ||
      (noteInvoiceId && noteInvoiceId !== payment.invoiceId)
    ) {
      return NextResponse.json({ success: false, error: "The payment details do not match this invoice." }, { status: 409 });
    }
    if (providerPayment.status === "failed") {
      await markSubscriptionPaymentFailed(
        input.data.orderId,
        typeof providerPayment.error_description === "string" ? providerPayment.error_description : null,
        {
          failedPaymentId: input.data.paymentId,
          expectedInstitutionId: institutionId.data,
        },
      );
      return NextResponse.json(
        { success: false, error: "This payment attempt failed. Please retry checkout with another payment method." },
        { status: 409 },
      );
    }
    if (providerPayment.status !== "captured" || providerPayment.captured !== true) {
      return NextResponse.json(
        { success: false, error: "Payment is not captured yet. It will be confirmed by Razorpay after capture." },
        { status: 409 },
      );
    }

    const result = await settleCapturedSubscriptionPayment({
      orderId: input.data.orderId,
      paymentId: input.data.paymentId,
      amount: Number(providerPayment.amount),
      currency: providerCurrency,
      expectedInstitutionId: institutionId.data,
      expectedInvoiceId: payment.invoiceId,
      allowFailedOrderRetry: true,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return errorResponse(error);
  }
}
