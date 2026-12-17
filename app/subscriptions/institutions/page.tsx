import { SubscriptionSection } from "@/components/subscriptions/SubscriptionSection";
import { getPortalInstitutionList, getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";
import { getPlanCatalogue } from "@/lib/subscriptions/management-data";

export const instant = false;

export default async function InstitutionSubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ assignPlan?: string | string[]; status?: string | string[] }>;
}) {
  const scope = await getSubscriptionPortalScope();
  const params = await searchParams;
  const initialPlanId = typeof params.assignPlan === "string" ? params.assignPlan : undefined;
  const initialStatus = typeof params.status === "string" && ["ACTIVE", "PAST_DUE", "EXPIRED"].includes(params.status)
    ? params.status
    : undefined;
  const [institutionData, catalogue] = await Promise.all([
    getPortalInstitutionList(scope),
    scope.role === "SUPER_ADMIN" ? getPlanCatalogue() : Promise.resolve(undefined),
  ]);
  return <SubscriptionSection section="institutions" institutionData={institutionData} catalogue={catalogue} initialPlanId={initialPlanId} initialStatus={initialStatus} />;
}
