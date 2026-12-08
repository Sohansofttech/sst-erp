import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSubscriptionPortalUrl } from "@/lib/subscriptions/portal-url";
import { getSession } from "@/lib/auth/session";
import { BillingHandoffRedirect } from "@/components/subscriptions/BillingHandoffRedirect";

export const instant = false;

export default async function InstitutionSubscriptionsPage() {
  await connection();
  const session = await getSession();
  if (session?.role?.toUpperCase() === "ADMIN" || session?.role?.toUpperCase() === "INSTITUTION_ADMIN") {
    return <BillingHandoffRedirect />;
  }
  redirect(getSubscriptionPortalUrl());
}
