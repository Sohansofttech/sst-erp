import { PlanManagement } from "@/components/subscriptions/Management";
import { getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";
import { getPlanCatalogue } from "@/lib/subscriptions/management-data";
import { getInstitutionBillingData } from "@/lib/subscriptions/institution-billing-data";
import { InstitutionSubscriptions } from "@/components/admin/InstitutionSubscriptions";

export const instant = false;

export default async function SubscriptionPlansPage() {
  const scope = await getSubscriptionPortalScope();
  if (scope.role === "INSTITUTION_ADMIN") {
    const data = await getInstitutionBillingData(scope.institutionId);
    if (!data) {
      return <p className="sc-data-notice">Your institution billing profile is unavailable. Contact your Super Admin.</p>;
    }
    return <InstitutionSubscriptions {...data} />;
  }
  const catalogue = await getPlanCatalogue();
  return <PlanManagement catalogue={catalogue} />;
}
