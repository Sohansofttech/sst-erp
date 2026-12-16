export const INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES = ["AIT2026", "AIT2027"] as const;

export function isInternalTestSubscriptionPlan(plan: { code?: string | null; name?: string | null }): boolean {
  const code = plan.code?.trim().toUpperCase();
  return !!code && INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES.includes(code as (typeof INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES)[number]);
}

export function availablePlanCodeFilter() {
  return { code: { notIn: [...INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES] } };
}
