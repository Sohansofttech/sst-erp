import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { PlanManagement } from "@/components/subscriptions/Management";
import { getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";
import { getPlanCatalogue } from "@/lib/subscriptions/management-data";
import { getInstitutionBillingData } from "@/lib/subscriptions/institution-billing-data";
import { InstitutionSubscriptions } from "@/components/admin/InstitutionSubscriptions";
import { BillingIntegrationError, getSubscriptionRazorpayConfiguration } from "@/lib/billing/razorpay";

export const instant = false;

async function timedPageOperation<T>(correlationId: string, operation: string, run: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    console.info("[SubscriptionPlans][timing]", {
      correlationId,
      operation,
      elapsedMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }
}

export default async function SubscriptionPlansPage() {
  await connection();
  const correlationId = randomUUID();
  const scope = await timedPageOperation(correlationId, "scope.resolve", getSubscriptionPortalScope);
  if (scope.role === "INSTITUTION_ADMIN") {
    const data = await timedPageOperation(
      correlationId,
      "institution_billing.load",
      () => getInstitutionBillingData(scope.institutionId, correlationId),
    );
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
  const catalogue = await timedPageOperation(correlationId, "plans.catalogue.load", getPlanCatalogue);
  return <PlanManagement catalogue={catalogue} />;
}
