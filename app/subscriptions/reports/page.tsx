import { redirect } from "next/navigation";
import { SubscriptionRevenueReports } from "@/components/subscriptions/SubscriptionRevenueReports";
import { getPortalRevenueReport, getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";

export const instant = false;

export default async function SubscriptionReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const scope = await getSubscriptionPortalScope();
  if (scope.role !== "SUPER_ADMIN") redirect("/subscriptions");
  const params = await searchParams;
  const from = typeof params.from === "string" ? params.from : undefined;
  const to = typeof params.to === "string" ? params.to : undefined;
  const report = await getPortalRevenueReport(scope, from, to);
  return <SubscriptionRevenueReports report={report} />;
}
