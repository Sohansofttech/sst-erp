export type PromotionDashboardCard =
  | "evaluated"
  | "eligible"
  | "detained"
  | "pending-review"
  | "promoted"
  | "executed";

export type PromotionDashboardDestination = {
  tab: "overview" | "checker" | "detention" | "history";
  studentStatus?: "Eligible" | "Detained" | "Already Promoted";
  batchStatus?: "Under Review" | "Executed" | "ALL";
};

export const PROMOTION_DASHBOARD_DESTINATIONS: Record<
  PromotionDashboardCard,
  PromotionDashboardDestination
> = {
  evaluated: { tab: "overview", batchStatus: "ALL" },
  eligible: { tab: "checker", studentStatus: "Eligible" },
  detained: { tab: "detention", studentStatus: "Detained" },
  "pending-review": { tab: "overview", batchStatus: "Under Review" },
  promoted: { tab: "history", studentStatus: "Already Promoted" },
  executed: { tab: "overview", batchStatus: "Executed" },
};
