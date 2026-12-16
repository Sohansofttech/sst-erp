import "server-only";
import db from "@/lib/db";
import { assertActiveSubscription } from "@/lib/security/subscription-guard";
import {
  FeatureAccessError,
  getInstitutionFeatureAccess,
  type FeatureAccessResult,
} from "./feature-access-core";

export { FeatureAccessError, getInstitutionFeatureAccess, type FeatureAccessResult };

const RESTRICTED_UNSEEDED_PLAN_RE = /\b(BASIC|STARTER|FREE_BASIC)\b/i;

/**
 * Enforces feature entitlement for an institution without falsely locking out
 * active full-access tenants strictly when the PlatformFeature and PlanFeature
 * catalogues have never been initialized yet (zero rows across the platform).
 *
 * Security invariants preserved (fail-closed):
 * - Missing / expired / PAST_DUE / CANCELED / SUSPENDED subscriptions remain denied.
 * - Explicitly disabled global features (isAvailable === false) remain denied.
 * - Once PlatformFeature has any rows (> 0), an unseeded/missing featureCode stays denied (FEATURE_UNAVAILABLE).
 * - Explicitly disabled institution overrides (INSTITUTION_DISABLED) remain denied.
 * - Once PlanFeature has any rows (> 0), any plan (including TRIAL) omitting this feature stays denied.
 * - Restricted plan codes/names (BASIC / STARTER) stay denied even when the catalogue is uninitialized.
 * - Database query errors never silently fall back to allowing access.
 */
export async function requireInstitutionFeatureAccess(
  institutionId: string,
  featureCode: string,
): Promise<FeatureAccessResult> {
  if (!institutionId || !featureCode) {
    throw new FeatureAccessError("INVALID_INPUT");
  }

  const access = await getInstitutionFeatureAccess(institutionId, featureCode);
  if (access.allowed) {
    return access;
  }

  // Always preserve explicit rejections when subscription is invalid or feature is disabled by override.
  if (access.reason === "INSTITUTION_DISABLED" || access.reason === "NO_ACTIVE_SUBSCRIPTION") {
    throw new FeatureAccessError(access.reason);
  }

  const now = new Date();
  const [feature, totalPlatformFeatures, totalConfiguredPlanFeatures, subscription] = await Promise.all([
    db.platformFeature.findUnique({
      where: { code: featureCode },
      select: { id: true, isAvailable: true },
    }),
    db.platformFeature.count(),
    db.planFeature.count(),
    db.institutionSubscription.findFirst({
      where: {
        institutionId,
        status: { in: ["ACTIVE", "TRIALING"] },
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      orderBy: { startsAt: "desc" },
      select: {
        plan: {
          select: {
            code: true,
            name: true,
            isActive: true,
            _count: { select: { features: true } },
          },
        },
      },
    }),
  ]);

  // If the feature row exists with isAvailable === false, enforce global unavailability strictly.
  if (feature && !feature.isAvailable) {
    throw new FeatureAccessError("FEATURE_UNAVAILABLE");
  }

  // If the catalogue already contains configured features, an unconfigured featureCode cannot fall back open.
  if (totalPlatformFeatures > 0 && !feature) {
    throw new FeatureAccessError("FEATURE_UNAVAILABLE");
  }

  if (!subscription || !subscription.plan.isActive) {
    throw new FeatureAccessError("NO_ACTIVE_SUBSCRIPTION");
  }

  // Verify lifecycle validity (reject expired 14-day trials even if row status hasn't flipped yet).
  await assertActiveSubscription(institutionId);

  // If this plan or any platform plan already defines a feature matrix, deny exclusions strictly (including TRIAL).
  if (subscription.plan._count.features > 0 || totalConfiguredPlanFeatures > 0) {
    throw new FeatureAccessError("NOT_INCLUDED_IN_PLAN");
  }

  // Never allow restricted tier names/codes to receive unconfigured modules via unseeded fallback.
  const planIdentifier = `${subscription.plan.code || ""} ${subscription.plan.name || ""}`;
  if (RESTRICTED_UNSEEDED_PLAN_RE.test(planIdentifier)) {
    throw new FeatureAccessError("NOT_INCLUDED_IN_PLAN");
  }

  // Neither PlatformFeature nor PlanFeature has been initialized anywhere in this database, and the tenant
  // holds a verified active/trialing non-restricted subscription -> permit module access under RBAC.
  return {
    allowed: true,
    limit: null,
    reason: "PLAN_ENTITLEMENT",
  };
}
