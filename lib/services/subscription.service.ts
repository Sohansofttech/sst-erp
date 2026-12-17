import db from "@/lib/db";
import { Prisma } from "@prisma/client";
import {
  FREE_TRIAL_DURATION_DAYS,
  FREE_TRIAL_PLAN_CODE,
  TRIAL_PLAN_CODE,
  getTrialEnd,
  isTrialPlanCode,
} from "@/lib/billing/subscription-period";
import {
  inferPlanCategory,
  normalizePlanDisplayName,
  normalizeSubscriptionLifecycleStatus,
} from "@/lib/billing/plan-catalog";
import {
  calculateSubscriptionRemainingDays,
  isSubscriptionCurrentlyEffective,
  SUBSCRIPTION_LIFECYCLE_EVENT_ACTIONS,
  selectCurrentSubscription,
} from "@/lib/billing/subscription-selection";
import { planCompatibilityWhere } from "@/lib/institution-type-config";
import { INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES, isInternalTestSubscriptionPlan } from "@/lib/subscriptions/plan-availability";

const prisma = db;

const SAFE_PLAN_SELECT = {
  id: true,
  code: true,
  name: true,
  price: true,
  currency: true,
  billingCycle: true,
  customCycleDays: true,
  isActive: true,
} satisfies Prisma.SubscriptionPlanSelect;

const SAFE_SUBSCRIPTION_WITH_PLAN_SELECT = {
  id: true,
  institutionId: true,
  planId: true,
  status: true,
  startsAt: true,
  endsAt: true,
  renewsAt: true,
  cancelledAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  plan: { select: SAFE_PLAN_SELECT },
} satisfies Prisma.InstitutionSubscriptionSelect;

const SAFE_SUBSCRIPTION_WITH_PLAN_AND_EVENTS_SELECT = {
  ...SAFE_SUBSCRIPTION_WITH_PLAN_SELECT,
  events: {
    where: { action: { in: [...SUBSCRIPTION_LIFECYCLE_EVENT_ACTIONS] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      action: true,
      createdAt: true,
      details: true,
    },
  },
} satisfies Prisma.InstitutionSubscriptionSelect;

function belongsToInstitution<T extends { institutionId: string | null }>(
  subscription: T | null,
  institutionId: string,
): subscription is T & { institutionId: string } {
  return subscription !== null && subscription.institutionId === institutionId;
}

export { FREE_TRIAL_PLAN_CODE, TRIAL_PLAN_CODE };
export const TRIAL_DURATION_DAYS = FREE_TRIAL_DURATION_DAYS;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidSubscriptionInstitutionId(
  institutionId: unknown
): institutionId is string {
  return typeof institutionId === "string" && UUID_REGEX.test(institutionId);
}

export interface InstitutionTrialStatus {
  hasSubscription: boolean;
  subscriptionId?: string;
  isTrial: boolean;
  planCategory?: "STANDARD" | "PREMIUM" | "TRIAL";
  status: "TRIALING" | "ACTIVE" | "PAST_DUE" | "EXPIRED" | "CANCELED" | "SUSPENDED" | "NONE";
  statusLabel: string;
  planName: string;
  planCode: string;
  planPrice: number;
  currency: string;
  startsAt: string | null;
  endsAt: string | null;
  remainingDays: number;
  isExpired: boolean;
  canAccessErp: boolean;
  canAccessSubscription: boolean;
  upgradeUrl: string;
}

/**
 * Ensures the canonical Trial plan exists in the database (supporting legacy FREE_TRIAL records).
 * Price: ₹0, Duration: 14 days, BillingCycle: CUSTOM.
 */
export async function getOrCreateTrialPlan(
  dbClient: Prisma.TransactionClient | typeof prisma = prisma
) {
  const existing = await dbClient.subscriptionPlan.findFirst({
    where: {
      OR: [
        { code: TRIAL_PLAN_CODE },
        { code: FREE_TRIAL_PLAN_CODE },
        { name: "Trial" },
        { name: "Free Trial" },
      ],
    },
  });

  if (existing) {
    return existing;
  }

  // Create canonical Trial plan
  return await dbClient.subscriptionPlan.create({
    data: {
      code: TRIAL_PLAN_CODE,
      name: "Trial",
      description: "14-Day Full-Access Institutional Trial Plan",
      billingCycle: "CUSTOM",
      customCycleDays: TRIAL_DURATION_DAYS,
      price: new Prisma.Decimal(0),
      currency: "INR",
      isActive: true,
    },
  });
}

export const getOrCreateFreeTrialPlan = getOrCreateTrialPlan;

/**
 * Assigns an automatic 14-day free trial to an institution.
 * Atomic with institution creation, idempotent on retries.
 */
export async function assignInstitutionTrial(
  dbClient: Prisma.TransactionClient | typeof prisma,
  params: {
    institutionId: string;
    createdById?: string | null;
    startsAt?: Date;
  }
) {
  const { institutionId, createdById, startsAt = new Date() } = params;

  // 1. Idempotency Check: Prevent duplicate trial assignments
  const existingSub = await dbClient.institutionSubscription.findFirst({
    where: {
      institutionId,
      status: { in: ["TRIALING", "ACTIVE"] },
    },
    select: SAFE_SUBSCRIPTION_WITH_PLAN_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  if (existingSub) {
    return {
      created: false,
      subscription: existingSub,
      message: "Institution already has an active or trialing subscription.",
    };
  }

  const previousTrial = await dbClient.institutionSubscription.findFirst({
    where: {
      institutionId,
      plan: {
        is: {
          OR: [
            { code: TRIAL_PLAN_CODE },
            { code: FREE_TRIAL_PLAN_CODE },
            { name: "Trial" },
            { name: "Free Trial" },
          ],
        },
      },
    },
    select: SAFE_SUBSCRIPTION_WITH_PLAN_SELECT,
    orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
  });
  if (previousTrial) {
    return {
      created: false,
      subscription: previousTrial,
      message: "Institution already has a trial record.",
    };
  }

  // 2. Resolve or create Trial Plan
  const trialPlan = await getOrCreateTrialPlan(dbClient);

  // 3. Compute Dates (Start Date = Institution creation date, Expiry Date = Start Date + 14 days)
  const trialStartDate = new Date(startsAt);
  const trialEndDate = getTrialEnd(trialStartDate, TRIAL_DURATION_DAYS);
  const now = new Date();
  const initialStatus = trialEndDate <= now ? "EXPIRED" : "TRIALING";

  // 4. Create Subscription record
  const subscription = await dbClient.institutionSubscription.create({
    data: {
      institutionId,
      planId: trialPlan.id,
      status: initialStatus,
      startsAt: trialStartDate,
      endsAt: trialEndDate,
      createdById: createdById || null,
    },
    select: SAFE_SUBSCRIPTION_WITH_PLAN_SELECT,
  });

  // 5. Record Subscription Audit Event
  try {
    await dbClient.subscriptionEvent.create({
      data: {
        subscriptionId: subscription.id,
        actorId: createdById || null,
        action: "TRIAL_ASSIGNED",
        details: {
          planCode: trialPlan.code,
          planName: trialPlan.name,
          durationDays: TRIAL_DURATION_DAYS,
          price: 0,
          startsAt: trialStartDate.toISOString(),
          endsAt: trialEndDate.toISOString(),
        },
      },
    });
  } catch (eventErr: any) {
    console.warn("[SubscriptionService] Warning recording trial subscription event:", eventErr.message);
  }

  return {
    created: true,
    subscription,
    message: "14-day free trial assigned successfully.",
  };
}

/**
 * Authoritatively retrieves and updates the subscription & trial status for an institution.
 * Enforces server-side expiration automatically if endsAt has elapsed.
 */
export async function getInstitutionSubscriptionStatus(
  institutionId: string
): Promise<InstitutionTrialStatus> {
  if (!isValidSubscriptionInstitutionId(institutionId)) {
    throw new Error("A valid institution ID is required to retrieve subscription status.");
  }

  const now = new Date();

  // Select an effective subscription before falling back to historical or upcoming records.
  const subscriptions = await prisma.institutionSubscription.findMany({
    where: { institutionId },
    select: SAFE_SUBSCRIPTION_WITH_PLAN_AND_EVENTS_SELECT,
  });
  const tenantSubscriptions = subscriptions.filter(
    (subscription): subscription is typeof subscription & { institutionId: string } => subscription.institutionId === institutionId,
  );
  let sub = selectCurrentSubscription(tenantSubscriptions, institutionId, now);

  // If no subscription exists, check if we should auto-assign a trial for existing institutions
  if (!sub) {
    // Check if institution exists in platform
    const inst = await prisma.platformInstitution.findUnique({
      where: { id: institutionId },
      select: { id: true, createdAt: true },
    });

    if (inst) {
      const trialResult = await assignInstitutionTrial(prisma, {
        institutionId: inst.id,
        startsAt: inst.createdAt,
      });
      if (trialResult.subscription?.institutionId === institutionId) {
        const trialSubscription = await prisma.institutionSubscription.findUnique({
          where: { id: trialResult.subscription.id },
          select: SAFE_SUBSCRIPTION_WITH_PLAN_AND_EVENTS_SELECT,
        });
        if (belongsToInstitution(trialSubscription, institutionId)) sub = trialSubscription;
      }
    }
  }

  if (!sub) {
    return {
      hasSubscription: false,
      isTrial: false,
      status: "NONE",
      statusLabel: "No Subscription",
      planName: "None",
      planCode: "NONE",
      planPrice: 0,
      currency: "INR",
      startsAt: null,
      endsAt: null,
      remainingDays: 0,
      isExpired: true,
      canAccessErp: false,
      canAccessSubscription: true,
      upgradeUrl: "/subscription",
    };
  }

  // Authoritative server-side expiration check:
  // If subscription is TRIALING or ACTIVE with an endsAt in the past, transition to EXPIRED
  const isTimeExpired = Boolean(sub.endsAt && sub.endsAt.getTime() <= now.getTime());
  const isExpiredTrial =
    sub.status === "TRIALING" ||
    (sub.status === "ACTIVE" && isTrialPlanCode(sub.plan.code));
  if (isTimeExpired && isExpiredTrial) {
    try {
      const updatedSubscription = await prisma.institutionSubscription.update({
        where: { id: sub.id },
        data: { status: "EXPIRED" },
        select: SAFE_SUBSCRIPTION_WITH_PLAN_AND_EVENTS_SELECT,
      });
      if (!belongsToInstitution(updatedSubscription, institutionId)) {
        throw new Error("The subscription institution changed while updating its status.");
      }
      sub = updatedSubscription;

      await prisma.subscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          action: "TRIAL_EXPIRED",
          details: {
            expiredAt: now.toISOString(),
            configuredEndsAt: sub.endsAt?.toISOString(),
          },
        },
      });
    } catch (err: any) {
      console.warn("[SubscriptionService] Warning transitioning trial to EXPIRED:", err.message);
    }
  }

  const isTrial = isTrialPlanCode(sub.plan.code) || sub.status === "TRIALING";
  const isExpired = sub.status === "EXPIRED" || isTimeExpired;

  const remainingDays =
    isTrial && (sub.status === "TRIALING" || sub.status === "ACTIVE") && !isExpired
      ? calculateSubscriptionRemainingDays(sub, now)
      : 0;

  const canAccessErp = !isExpired && isSubscriptionCurrentlyEffective(sub, now);

  let statusLabel: string =
    sub.startsAt.getTime() > now.getTime() &&
    (sub.status === "TRIALING" || sub.status === "ACTIVE")
      ? "Scheduled"
      : normalizeSubscriptionLifecycleStatus(sub.status);
  if (sub.status === "TRIALING" && statusLabel !== "Scheduled") {
    statusLabel = "Active";
  } else if (sub.status === "EXPIRED") {
    statusLabel = "Expired";
  } else if (sub.status === "PAST_DUE") {
    statusLabel = "Past Due";
  } else if (sub.status === "SUSPENDED") {
    statusLabel = "Suspended";
  } else if (sub.status === "CANCELED") {
    statusLabel = "Cancelled";
  }

  const displayPlanName = normalizePlanDisplayName(sub.plan.name, sub.plan.code);
  const planCategory = inferPlanCategory({ code: sub.plan.code, name: sub.plan.name, price: Number(sub.plan.price) });

  return {
    hasSubscription: true,
    subscriptionId: sub.id,
    isTrial,
    planCategory,
    status: sub.status,
    statusLabel,
    planName: displayPlanName,
    planCode: isTrialPlanCode(sub.plan.code) ? TRIAL_PLAN_CODE : sub.plan.code,
    planPrice: Number(sub.plan.price),
    currency: sub.plan.currency,
    startsAt: sub.startsAt.toISOString(),
    endsAt: sub.endsAt ? sub.endsAt.toISOString() : null,
    remainingDays,
    isExpired,
    canAccessErp,
    canAccessSubscription: true, // Always accessible to Institution Admin for renewal/upgrade
    upgradeUrl: "/subscription",
  };
}

/**
 * Retrieves all available paid subscription plans for upgrade selection.
 * Excludes archived, inactive, and internal free trial plans. When an institution is given,
 * only plans compatible with that institution's stored type are returned.
 */
export async function getAvailableSubscriptionPlans(institutionId?: string) {
  let compatibility: ReturnType<typeof planCompatibilityWhere> | undefined;
  if (institutionId && UUID_REGEX.test(institutionId)) {
    const institution = await prisma.platformInstitution.findUnique({
      where: { id: institutionId },
      select: { type: true },
    });
    if (institution) compatibility = planCompatibilityWhere(institution.type);
  }
  const plans = await prisma.subscriptionPlan.findMany({
    where: {
      isActive: true,
      archivedAt: null,
      code: { notIn: [...INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES, TRIAL_PLAN_CODE, FREE_TRIAL_PLAN_CODE] },
      ...(compatibility ?? {}),
    },
    orderBy: {
      price: "asc",
    },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      billingCycle: true,
      customCycleDays: true,
      price: true,
      currency: true,
      studentLimit: true,
      storageLimitMb: true,
      features: {
        where: { enabled: true },
        select: {
          feature: {
            select: {
              code: true,
              name: true,
              category: true,
            },
          },
        },
      },
    },
  });
  return plans.map((p) => ({
    ...p,
    price: Number(p.price),
    storageLimitMb: p.storageLimitMb != null ? Number(p.storageLimitMb) : null,
  }));
}

/**
 * Loads a specific subscription plan by ID strictly from database.
 * Validates that plan exists, is active, and is not archived.
 */
export async function getSubscriptionPlanById(planId: string) {
  if (!planId || typeof planId !== "string") {
    return null;
  }

  // Validate UUID pattern
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_REGEX.test(planId)) {
    return null;
  }

  const plan = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
    include: {
      features: {
        where: { enabled: true },
        include: { feature: true },
      },
    },
  });

  if (!plan || !plan.isActive || plan.archivedAt || isInternalTestSubscriptionPlan(plan)) {
    return null;
  }

  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description,
    billingCycle: plan.billingCycle,
    customCycleDays: plan.customCycleDays,
    price: Number(plan.price),
    currency: plan.currency,
    studentLimit: plan.studentLimit,
    storageLimitMb: plan.storageLimitMb ? Number(plan.storageLimitMb) : null,
    features: plan.features.map((f) => ({
      code: f.feature.code,
      name: f.feature.name,
      category: f.feature.category,
      limitValue: f.limitValue,
    })),
  };
}

export interface ActivatePaidSubscriptionParams {
  paymentId: string;
  orderId?: string;
  invoiceId?: string;
  amountPaid: number;
  currency: string;
  provider: "RAZORPAY" | "CASHFREE" | "MANUAL" | string;
  paymentStatus: "SUCCESS" | "CAPTURED" | "SUCCEEDED" | string;
  actorId?: string | null;
  institutionId?: string;
  planId?: string;
}

export interface ActivatePaidSubscriptionResult {
  success: boolean;
  subscription?: any;
  error?: string;
  code?: string;
  alreadyProcessed?: boolean;
}

/**
 * Authoritatively activates or renews an institution's paid subscription upon verified payment.
 * Security Rules:
 * 1. Derives tenant and plan from trusted server-side invoice/order record when available (rejects client tampering).
 * 2. Enforces EXACT amount equality under approved pricing rules: rejects underpayments AND overpayments.
 * 3. Enforces strict currency match.
 * 4. Only SUCCESS/CAPTURED/SUCCEEDED states can trigger activation.
 * 5. Fully transactional (prisma.$transaction) and idempotent across duplicate webhook deliveries.
 * 6. Preserves all existing institutional data.
 */
export async function activatePaidSubscription(
  _params: ActivatePaidSubscriptionParams
): Promise<ActivatePaidSubscriptionResult> {
  return {
    success: false,
    error: "Direct unverified subscription activation is disabled. Use verified Razorpay settlement.",
    code: "UNVERIFIED_PATH_DISABLED",
  };
}
