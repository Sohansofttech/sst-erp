import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import {
  BillingIntegrationError,
  createRazorpayOrder,
  getRazorpayPublicKeyId,
} from "@/lib/billing/razorpay";
import { createAndPersistOrder } from "@/lib/billing/order-persistence";
import { FREE_TRIAL_PLAN_CODE } from "@/lib/billing/subscription-period";
import { applySubscriptionPurchase } from "@/lib/billing/subscription-settlement";
import { isPlanCompatible } from "@/lib/institution-type-config";

const requestSchema = z.object({
  planId: z.uuid(),
  renewalSubscriptionId: z.uuid().nullable().optional(),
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
  console.error("[SubscriptionBilling] Order creation failed", {
    name: error instanceof Error ? error.name : "UnknownError",
  });
  return NextResponse.json({ success: false, error: "Could not start the subscription checkout." }, { status: 500 });
}

export async function POST(req: NextRequest) {
  let created: { invoiceId: string; paymentId: string; invoiceNumber: string } | null = null;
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
      return NextResponse.json({ success: false, error: "Select a valid subscription plan." }, { status: 400 });
    }

    const institution = await db.platformInstitution.findFirst({
      where: { id: institutionId.data, archivedAt: null, status: { not: "SUSPENDED" } },
      select: { id: true, type: true },
    });
    if (!institution) {
      return NextResponse.json({ success: false, error: "This institution is unavailable for subscription billing." }, { status: 403 });
    }

    const plan = await db.subscriptionPlan.findFirst({
      where: { id: input.data.planId, isActive: true, archivedAt: null },
      select: {
        id: true,
        code: true,
        name: true,
        billingCycle: true,
        customCycleDays: true,
        price: true,
        currency: true,
        institutionTypes: true,
      },
    });
    if (!plan) {
      return NextResponse.json({ success: false, error: "The selected plan is unavailable." }, { status: 404 });
    }
    if (!isPlanCompatible(plan.institutionTypes, institution.type)) {
      return NextResponse.json({ success: false, error: "The selected plan is not available for your institution type." }, { status: 409 });
    }

    const renewalSubscriptionId = input.data.renewalSubscriptionId ?? null;
    if (plan.code === FREE_TRIAL_PLAN_CODE && renewalSubscriptionId) {
      return NextResponse.json({ success: false, error: "The free trial plan cannot be renewed." }, { status: 409 });
    }

    const price = Number(plan.price);
    const currency = plan.currency.trim().toUpperCase();
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ success: false, error: "This plan has an invalid price." }, { status: 409 });
    }
    if (currency !== "INR") {
      return NextResponse.json({ success: false, error: "Razorpay subscription checkout currently supports INR plans only." }, { status: 400 });
    }

    const now = new Date();
    const invoiceNumber = `SST-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const description = `${plan.name} subscription (${plan.billingCycle.toLowerCase()})`;
    const publicKeyId = price > 0 ? getRazorpayPublicKeyId() : null;

    const assertCheckoutEligible = async (tx: Prisma.TransactionClient) => {
      const rawTx = tx as unknown as {
        $queryRaw?: (query: Prisma.Sql) => Promise<unknown>;
      };
      if (typeof rawTx.$queryRaw === "function") {
        await rawTx.$queryRaw(
          Prisma.sql`SELECT id FROM "Institution" WHERE id = ${institution.id}::uuid FOR UPDATE`,
        );
      }

      if (plan.code === FREE_TRIAL_PLAN_CODE) {
        const priorTrial = await tx.institutionSubscription.findFirst({
          where: {
            institutionId: institution.id,
            OR: [{ planId: plan.id }, { plan: { code: FREE_TRIAL_PLAN_CODE } }],
          },
          select: { id: true },
        });
        if (priorTrial) {
          throw new BillingIntegrationError("This institution has already used its free trial.", 409, "FREE_TRIAL_ALREADY_USED");
        }
      }

      if (renewalSubscriptionId) {
        const renewable = await tx.institutionSubscription.findFirst({
          where: {
            id: renewalSubscriptionId,
            institutionId: institution.id,
            planId: plan.id,
            status: { in: ["ACTIVE", "EXPIRED", "PAST_DUE"] },
            endsAt: { not: null },
          },
          select: { id: true },
        });
        if (!renewable) {
          throw new BillingIntegrationError("The selected subscription cannot be renewed.", 409, "SUBSCRIPTION_NOT_RENEWABLE");
        }
      }

      const activeSubscriptions = await tx.institutionSubscription.findMany({
        where: {
          institutionId: institution.id,
          status: { in: ["ACTIVE", "TRIALING"] },
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        select: { id: true, planId: true, endsAt: true },
      });
      if (
        !renewalSubscriptionId &&
        activeSubscriptions.some((subscription) => subscription.planId === plan.id)
      ) {
        throw new BillingIntegrationError(
          "This plan is already active. Use its Renew action to extend the subscription.",
          409,
          "PLAN_ALREADY_ACTIVE",
        );
      }
      if (
        !renewalSubscriptionId &&
        activeSubscriptions.some((subscription) => subscription.endsAt === null)
      ) {
        throw new BillingIntegrationError(
          "An administrator must end the current no-expiry subscription before another plan can start.",
          409,
          "NO_EXPIRY_SUBSCRIPTION_ACTIVE",
        );
      }
    };

    if (price === 0) {
      const subscription = await db.$transaction(async (tx) => {
        await assertCheckoutEligible(tx);
        const invoice = await tx.invoice.create({
          data: {
            invoiceNumber,
            institutionId: institution.id,
            subscriptionId: renewalSubscriptionId,
            description,
            currency,
            subtotal: 0,
            tax: 0,
            total: 0,
            status: "PAID",
            issuedAt: now,
            paidAt: now,
          },
          select: { id: true },
        });
        return applySubscriptionPurchase(tx, {
          institutionId: institution.id,
          invoiceId: invoice.id,
          planId: plan.id,
          renewalSubscriptionId,
          cycle: { billingCycle: plan.billingCycle, customCycleDays: plan.customCycleDays },
          paymentId: null,
          paidAt: now,
        });
      });
      return NextResponse.json({
        success: true,
        data: { free: true, invoiceNumber, subscriptionId: subscription.subscriptionId },
      });
    }

    const amount = Math.round(price * 100);
    if (!Number.isSafeInteger(amount) || amount < 100) {
      return NextResponse.json({ success: false, error: "Razorpay requires a minimum subscription payment of INR 1.00." }, { status: 400 });
    }

    const recentWindowStart = new Date(now.getTime() - 30 * 60 * 1000);
    const preparation = await db.$transaction(async (tx) => {
      await assertCheckoutEligible(tx);

      const recentPending = await tx.payment.findMany({
        where: {
          provider: "RAZORPAY_TEST",
          status: "PENDING",
          providerOrderId: { not: null },
          providerReference: null,
          currency,
          createdAt: { gte: recentWindowStart },
          invoice: {
            institutionId: institution.id,
            status: "ISSUED",
          },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          amount: true,
          providerOrderId: true,
          metadata: true,
          invoice: {
            select: {
              invoiceNumber: true,
              description: true,
              total: true,
            },
          },
        },
      });

      const reusable = recentPending.find((candidate) => {
        if (!candidate.providerOrderId) return false;
        if (Math.round(Number(candidate.amount) * 100) !== amount) return false;
        if (Math.round(Number(candidate.invoice.total) * 100) !== amount) return false;
        const meta = candidate.metadata && typeof candidate.metadata === "object" && !Array.isArray(candidate.metadata)
          ? (candidate.metadata as Record<string, unknown>)
          : {};
        return (
          meta.planId === plan.id &&
          (typeof meta.renewalSubscriptionId === "string" ? meta.renewalSubscriptionId : null) === renewalSubscriptionId &&
          meta.billingCycle === plan.billingCycle &&
          (typeof meta.customCycleDays === "number" ? meta.customCycleDays : null) === plan.customCycleDays
        );
      });

      if (reusable && reusable.providerOrderId) {
        return {
          reused: true as const,
          orderId: reusable.providerOrderId,
          invoiceNumber: reusable.invoice.invoiceNumber,
          description: reusable.invoice.description || description,
        };
      }

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          institutionId: institution.id,
          subscriptionId: renewalSubscriptionId,
          description,
          currency,
          subtotal: price,
          tax: 0,
          total: price,
          status: "ISSUED",
          issuedAt: now,
        },
        select: { id: true },
      });
      const payment = await tx.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: price,
          currency,
          provider: "RAZORPAY_TEST",
          status: "PENDING",
          metadata: {
            planId: plan.id,
            renewalSubscriptionId,
            billingCycle: plan.billingCycle,
            customCycleDays: plan.customCycleDays,
          } satisfies Prisma.InputJsonObject,
        },
        select: { id: true },
      });
      return {
        reused: false as const,
        invoiceId: invoice.id,
        paymentId: payment.id,
      };
    });

    if (preparation.reused) {
      return NextResponse.json({
        success: true,
        data: {
          free: false,
          reused: true,
          keyId: publicKeyId,
          orderId: preparation.orderId,
          amount,
          currency,
          invoiceNumber: preparation.invoiceNumber,
          description: preparation.description,
        },
      });
    }

    created = {
      invoiceId: preparation.invoiceId,
      paymentId: preparation.paymentId,
      invoiceNumber,
    };

    const order = await createAndPersistOrder({
      invoiceNumber,
      create: () => createRazorpayOrder({
        amount,
        currency,
        receipt: invoiceNumber,
        notes: { invoice_id: preparation.invoiceId, institution_id: institution.id },
      }),
      persist: async (orderId) => (await db.payment.updateMany({
        where: {
          id: preparation.paymentId,
          provider: "RAZORPAY_TEST",
          status: "PENDING",
          providerOrderId: null,
        },
        data: { providerOrderId: orderId },
      })).count,
      lookup: async () => (await db.payment.findUnique({
        where: { id: preparation.paymentId },
        select: { providerOrderId: true },
      }))?.providerOrderId,
      onOrderReceived: (orderId) => console.info("[SubscriptionBilling] Razorpay order received", {
        invoiceNumber,
        invoiceId: preparation.invoiceId,
        paymentId: preparation.paymentId,
        orderId,
      }),
    });

    return NextResponse.json({
      success: true,
      data: {
        free: false,
        keyId: order.keyId,
        orderId: order.id,
        amount,
        currency,
        invoiceNumber,
        description,
      },
    });
  } catch (error) {
    if (created && error instanceof BillingIntegrationError &&
      ["RAZORPAY_NOT_CONFIGURED", "RAZORPAY_TEST_MODE_REQUIRED"].includes(error.code)) {
      await db.$transaction(async (tx) => {
        const closed = await tx.payment.updateMany({
          where: { id: created!.paymentId, status: "PENDING", providerOrderId: null },
          data: { status: "FAILED", failureReason: "Razorpay checkout was not configured." },
        });
        if (closed.count === 1) {
          await tx.invoice.updateMany({
            where: { id: created!.invoiceId, status: "ISSUED" },
            data: { status: "VOID" },
          });
        }
      }).catch((cleanupError) => {
        console.error("[SubscriptionBilling] Failed to close an incomplete invoice", {
          name: cleanupError instanceof Error ? cleanupError.name : "UnknownError",
        });
      });
    } else if (created) {
      console.error("[SubscriptionBilling] Order requires reconciliation", {
        invoiceNumber: created.invoiceNumber, invoiceId: created.invoiceId, paymentId: created.paymentId,
        code: error instanceof BillingIntegrationError ? error.code : "UNKNOWN",
      });
    }
    return errorResponse(error);
  }
}
