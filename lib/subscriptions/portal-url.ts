import { CANONICAL_APP_BASE_URL, resolveAppBaseUrl } from "@/lib/security/canonical-domain";

export function getSubscriptionPortalUrl() {
  const baseUrl = resolveAppBaseUrl() || CANONICAL_APP_BASE_URL;
  return new URL("/subscriptions", baseUrl).toString();
}

export function getSubscriptionPortalHandoffUrl(token: string) {
  const url = new URL("/subscriptions/handoff", getSubscriptionPortalUrl());
  url.hash = `handoff=${token}`;
  return url.toString();
}
