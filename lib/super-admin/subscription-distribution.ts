import {
  formatPlanCategoryLabel,
  inferPlanCategory,
  type PlanCategory,
} from "@/lib/billing/plan-catalog";
import { isInternalTestSubscriptionPlan } from "@/lib/subscriptions/plan-availability";

export type SubscriptionDistributionItem = {
  label: string;
  value: number;
};

export function buildSubscriptionPlanMetrics<T extends { id: string; code: string; name: string }>(
  plans: readonly T[],
  activeCounts: readonly { planId: string; _count: { _all: number } }[],
): Array<{ label: string; value: number; plan: T }> {
  const countByPlanId = new Map(activeCounts.map((item) => [item.planId, item._count._all]));
  return plans.filter((plan) => !isInternalTestSubscriptionPlan(plan)).map((plan) => ({
    label: plan.code === "FREE_TRIAL" || plan.name === "Free Trial" ? "Trial" : plan.name,
    value: countByPlanId.get(plan.id) ?? 0,
    plan,
  }));
}

export function buildSubscriptionDistribution(
  planMetrics: readonly {
    value: number;
    plan: { code: string; name: string };
  }[],
): SubscriptionDistributionItem[] {
  const countsByCategory = new Map<PlanCategory, number>();

  for (const { plan, value } of planMetrics) {
    if (isInternalTestSubscriptionPlan(plan)) continue;
    const category = inferPlanCategory(plan);
    countsByCategory.set(category, (countsByCategory.get(category) ?? 0) + value);
  }

  return [...countsByCategory].map(([category, value]) => ({
    label: formatPlanCategoryLabel(category),
    value,
  }));
}

export function filterSubscriptionDistribution(
  items: readonly SubscriptionDistributionItem[],
  selectedLabel: string | null,
): SubscriptionDistributionItem[] {
  return selectedLabel === null ? [...items] : items.filter((item) => item.label === selectedLabel);
}

export function toggleSubscriptionDistributionSelection(
  selectedLabel: string | null,
  clickedLabel: string,
): string | null {
  return selectedLabel === clickedLabel ? null : clickedLabel;
}
