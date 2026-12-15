import "server-only";
import { z } from "zod";
import db from "@/lib/db";
import { fetchRazorpayOrdersByReceipt, getRazorpayProvider, type ProviderOperationContext } from "@/lib/billing/razorpay";

const notesSchema = z.object({
  invoice_id: z.string().uuid(),
  institution_id: z.string().uuid(),
});

export async function attachKnownSubscriptionOrder(input: {
  orderId: string;
  invoiceId: string;
  institutionId: string;
  amount: number;
  currency: string;
  notes: unknown;
  receipt?: string;
}) {
  const provider = getRazorpayProvider();
  const parsedNotes = notesSchema.safeParse(input.notes);
  if (
    !/^order_[A-Za-z0-9]+$/.test(input.orderId) ||
    !parsedNotes.success ||
    parsedNotes.data.invoice_id !== input.invoiceId ||
    parsedNotes.data.institution_id !== input.institutionId
  ) {
    return false;
  }

  return db.$transaction(async (tx) => {
    const request = await tx.subscriptionCheckoutRequest.findFirst({
      where: {
        invoiceId: input.invoiceId,
        institutionId: input.institutionId,
        status: { in: ["ORDER_CREATING", "ORDER_CREATED", "OUTCOME_UNKNOWN"] },
      },
      include: {
        invoice: {
          include: {
            payments: {
              where: { provider },
              take: 2,
            },
          },
        },
      },
    });
    if (!request || request.invoice.status !== "ISSUED") return false;
    if (input.receipt && input.receipt !== request.invoice.invoiceNumber) return false;
    if (
      Math.round(Number(request.invoice.total) * 100) !== input.amount ||
      request.invoice.currency.trim().toUpperCase() !== input.currency.trim().toUpperCase()
    ) {
      return false;
    }

    const payments = request.invoice.payments;
    if (payments.length !== 1) return false;
    const payment = payments[0];
    if (
      !["PENDING", "FAILED"].includes(payment.status) ||
      payment.providerOrderId && payment.providerOrderId !== input.orderId ||
      Math.round(Number(payment.amount) * 100) !== input.amount ||
      payment.currency.trim().toUpperCase() !== input.currency.trim().toUpperCase()
    ) {
      return false;
    }

    if (!payment.providerOrderId) {
      const updated = await tx.payment.updateMany({
        where: {
          id: payment.id,
          provider,
          status: { in: ["PENDING", "FAILED"] },
          providerOrderId: null,
          providerReference: null,
        },
        data: { providerOrderId: input.orderId },
      });
      if (updated.count !== 1) {
        const current = await tx.payment.findUnique({
          where: { id: payment.id },
          select: { providerOrderId: true },
        });
        if (current?.providerOrderId !== input.orderId) return false;
      }
    }

    if (request.status !== "ORDER_CREATED") {
      await tx.subscriptionCheckoutRequest.updateMany({
        where: {
          id: request.id,
          status: { in: ["ORDER_CREATING", "OUTCOME_UNKNOWN"] },
        },
        data: { status: "ORDER_CREATED" },
      });
    }
    return true;
  });
}

export async function reconcileSubscriptionOrderByReceipt(input: {
  invoiceId: string;
  institutionId: string;
  correlationId?: string;
}) {
  const request = await db.subscriptionCheckoutRequest.findFirst({
    where: {
      invoiceId: input.invoiceId,
      institutionId: input.institutionId,
      status: { in: ["ORDER_CREATING", "OUTCOME_UNKNOWN", "ORDER_CREATED"] },
    },
    include: { invoice: { select: { invoiceNumber: true, total: true, currency: true } } },
  });
  if (!request) return null;

  let context: ProviderOperationContext = {
    correlationId: input.correlationId,
    operation: "razorpay.order.reconcile_by_receipt",
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
    const orders = await fetchRazorpayOrdersByReceipt(request.invoice.invoiceNumber, context);
    context = { ...context, startedAt: undefined };
    const matches = orders.filter((candidate) => candidate.receipt === request.invoice.invoiceNumber);
    if (matches.length === 0) {
      console.info("[SubscriptionBilling] Provider order is not visible for receipt yet", {
        correlationId: input.correlationId,
        operation: "razorpay.order.reconcile_by_receipt",
        attempt: attempt + 1,
      });
      continue;
    }
    if (matches.length !== 1) return null;

    const order = matches[0];
    if (
      typeof order.id !== "string" ||
      !/^order_[A-Za-z0-9]+$/.test(order.id) ||
      !["created", "attempted"].includes(String(order.status)) ||
      Number(order.amount) !== Math.round(Number(request.invoice.total) * 100) ||
      typeof order.currency !== "string" ||
      order.currency.trim().toUpperCase() !== request.invoice.currency.trim().toUpperCase()
    ) {
      return null;
    }

    const attached = await attachKnownSubscriptionOrder({
      orderId: order.id,
      invoiceId: input.invoiceId,
      institutionId: input.institutionId,
      amount: Number(order.amount),
      currency: order.currency,
      notes: order.notes,
      receipt: typeof order.receipt === "string" ? order.receipt : undefined,
    });
    return attached ? order.id : null;
  }
  return null;
}
