import type { PortalInstitutionRecord } from "@/lib/subscriptions/portal-data";

export function getInstitutionSubscriptionActionAvailability(
  institution: Pick<PortalInstitutionRecord, "archived" | "subscriptionId" | "subscriptionStatus" | "plan" | "amount" | "expiresAt">,
  now = new Date(),
) {
  const status = institution.subscriptionStatus;
  const hasSubscription = Boolean(institution.subscriptionId);
  const isTrial = status === "TRIALING" || institution.plan.toLowerCase().includes("trial");
  const hasFutureExpiry = Boolean(institution.expiresAt && new Date(institution.expiresAt).getTime() > now.getTime());
  const canMutate = !institution.archived;

  return {
    canAssign: canMutate && (!hasSubscription || ["EXPIRED", "CANCELED", "NO_SUBSCRIPTION"].includes(status)),
    canConvertTrial: canMutate && hasSubscription && isTrial && ["TRIALING", "ACTIVE"].includes(status),
    canChangePlan: canMutate && hasSubscription && !isTrial && ["ACTIVE", "SUSPENDED"].includes(status),
    canRenew: canMutate && hasSubscription && !isTrial && institution.amount === 0 && ["ACTIVE", "EXPIRED"].includes(status),
    canExtend: canMutate && hasSubscription && hasFutureExpiry && ["ACTIVE", "TRIALING", "SUSPENDED"].includes(status),
    canActivate: canMutate && hasSubscription && hasFutureExpiry && ["PAST_DUE", "SUSPENDED"].includes(status),
    canSuspend: canMutate && hasSubscription && ["ACTIVE", "TRIALING"].includes(status),
    canExpire: canMutate && hasSubscription && !["EXPIRED", "CANCELED"].includes(status),
    canCancel: canMutate && hasSubscription && status !== "CANCELED",
  };
}
