import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSubscriptionPortalUrl } from "@/lib/subscriptions/portal-url";
import { getSession, ForbiddenError } from "@/lib/auth/session";
import { BillingHandoffRedirect } from "@/components/subscriptions/BillingHandoffRedirect";

export const instant = false;

export default async function LegacySubscriptionPage() {
  await connection();
  let session;
  try {
    session = await getSession();
  } catch (error) {
    if (error instanceof ForbiddenError) redirect("/login?error=institution_inactive");
    throw error;
  }
  if (session?.role?.toUpperCase() === "ADMIN" || session?.role?.toUpperCase() === "INSTITUTION_ADMIN") {
    return <BillingHandoffRedirect />;
  }
  redirect(getSubscriptionPortalUrl());
}
