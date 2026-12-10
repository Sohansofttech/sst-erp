export const SUPPORTED_PLAN_CATEGORIES = ["STANDARD", "PREMIUM", "TRIAL"] as const;
export type PlanCategory = (typeof SUPPORTED_PLAN_CATEGORIES)[number];

export const TRIAL_PLAN_CODE = "TRIAL";
export const LEGACY_FREE_TRIAL_PLAN_CODE = "FREE_TRIAL";
export const DEFAULT_TRIAL_DURATION_DAYS = 14;

export type PlanRenewalConfig = {
  autoRenew: boolean;
  gracePeriodDays: number;
  reminderDaysBeforeExpiry: number;
};

export type PlanExtendedConfig = {
  category: PlanCategory;
  trialDurationDays: number | null;
  institutionCapacity: number | null;
  renewalConfig: PlanRenewalConfig;
};

export const DEFAULT_RENEWAL_CONFIG: PlanRenewalConfig = {
  autoRenew: false,
  gracePeriodDays: 7,
  reminderDaysBeforeExpiry: 7,
};

export function isTrialPlanCode(code?: string | null): boolean {
  const upper = (code ?? "").trim().toUpperCase();
  return upper === TRIAL_PLAN_CODE || upper === LEGACY_FREE_TRIAL_PLAN_CODE;
}

export function isTrialPlanName(name?: string | null): boolean {
  const lower = (name ?? "").trim().toLowerCase();
  return lower === "trial" || lower === "free trial";
}

export function inferPlanCategory(input?: {
  code?: string | null;
  name?: string | null;
  price?: number | null;
  explicitCategory?: string | null;
} | null): PlanCategory {
  const explicit = (input?.explicitCategory ?? "").trim().toUpperCase();
  if (explicit === "STANDARD" || explicit === "PREMIUM" || explicit === "TRIAL") {
    return explicit;
  }

  const code = (input?.code ?? "").trim().toUpperCase();
  const name = (input?.name ?? "").trim().toUpperCase();

  if (isTrialPlanCode(code) || isTrialPlanName(name)) {
    return "TRIAL";
  }
  if (code.includes("PREMIUM") || code.includes("ENTERPRISE") || name.includes("PREMIUM") || name.includes("ENTERPRISE")) {
    return "PREMIUM";
  }
  return "STANDARD";
}

export function normalizePlanDisplayName(name?: string | null, code?: string | null): string {
  const trimmed = (name ?? "").trim();
  if (isTrialPlanName(trimmed) || isTrialPlanCode(code)) {
    return trimmed && trimmed.toLowerCase() !== "free trial" ? trimmed : "Trial";
  }
  return trimmed || "Standard";
}

export function formatPlanCategoryLabel(category: PlanCategory): "Standard" | "Premium" | "Trial" {
  switch (category) {
    case "PREMIUM":
      return "Premium";
    case "TRIAL":
      return "Trial";
    case "STANDARD":
    default:
      return "Standard";
  }
}

export function normalizeSubscriptionLifecycleStatus(
  status: string
): "Active" | "Expired" | "Cancelled" | "Past Due" | "Suspended" | "None" {
  const upper = (status ?? "").trim().toUpperCase();
  if (upper === "ACTIVE" || upper === "TRIALING") return "Active";
  if (upper === "EXPIRED") return "Expired";
  if (upper === "CANCELED" || upper === "CANCELLED") return "Cancelled";
  if (upper === "PAST_DUE") return "Past Due";
  if (upper === "SUSPENDED") return "Suspended";
  return "None";
}

const PLAN_TIER_ORDER: Record<PlanCategory, number> = {
  TRIAL: 0,
  STANDARD: 1,
  PREMIUM: 2,
};

export function classifyPlanTransition(
  fromPlan: { code?: string | null; name?: string | null; price?: number | null; explicitCategory?: string | null },
  toPlan: { code?: string | null; name?: string | null; price?: number | null; explicitCategory?: string | null }
): "TRIAL_CONVERSION" | "UPGRADE" | "DOWNGRADE" | "LATERAL" {
  const fromCategory = inferPlanCategory(fromPlan);
  const toCategory = inferPlanCategory(toPlan);

  if (fromCategory === "TRIAL" && toCategory !== "TRIAL") {
    return "TRIAL_CONVERSION";
  }

  const fromTier = PLAN_TIER_ORDER[fromCategory];
  const toTier = PLAN_TIER_ORDER[toCategory];
  if (toTier > fromTier) return "UPGRADE";
  if (toTier < fromTier) return "DOWNGRADE";

  const fromPrice = Number(fromPlan.price ?? 0);
  const toPrice = Number(toPlan.price ?? 0);
  if (toPrice > fromPrice) return "UPGRADE";
  if (toPrice < fromPrice) return "DOWNGRADE";
  return "LATERAL";
}
