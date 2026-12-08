// The central Subscription Center (localhost:3000 in dev) and the Institution ERP
// (localhost:3001) share cookies because browsers ignore ports. The billing session
// therefore uses its own cookie name and is only honoured on central-portal paths.
export const BILLING_SESSION_COOKIE_NAME = "erp_billing_session";

const BILLING_PORTAL_PATH_PATTERN =
  /^\/(?:subscriptions|billing-handoff)(?:\/|$)|^\/api\/admin\/subscriptions(?:\/|$)|^\/api\/subscription\/logout(?:\/|$)/;

export function isBillingPortalPath(pathname: string | null | undefined): boolean {
  return !!pathname && BILLING_PORTAL_PATH_PATTERN.test(pathname);
}
