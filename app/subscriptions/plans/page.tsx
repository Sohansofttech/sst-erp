import { PlanManagement } from "@/components/subscriptions/Management";
import { getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";
import { getPlanCatalogue } from "@/lib/subscriptions/management-data";
import { getInstitutionBillingData } from "@/lib/subscriptions/institution-billing-data";
import { InstitutionSubscriptions } from "@/components/admin/InstitutionSubscriptions";
import { BillingIntegrationError, getSubscriptionRazorpayConfiguration } from "@/lib/billing/razorpay";

export const instant = false;

export default async function SubscriptionPlansPage() {
  const scope = await getSubscriptionPortalScope();
  if (scope.role === "INSTITUTION_ADMIN") {
    const data = await getInstitutionBillingData(scope.institutionId);
    if (!data) {
      return <p className="sc-data-notice">Your institution billing profile is unavailable. Contact your Super Admin.</p>;
    }
    let paymentConfiguration: { mode: "test" | "live" | null; error: string | null };
    try {
      paymentConfiguration = { mode: getSubscriptionRazorpayConfiguration().mode, error: null };
    } catch (error) {
      if (!(error instanceof BillingIntegrationError)) throw error;
      paymentConfiguration = { mode: null, error: error.message };
    }
    return <InstitutionSubscriptions {...data} paymentConfiguration={paymentConfiguration} />;
  }
  const catalogue = await getPlanCatalogue();
  return <PlanManagement catalogue={catalogue} />;
}
