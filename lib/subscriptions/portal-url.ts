import { CANONICAL_APP_BASE_URL, isCanonicalHost, resolveAppBaseUrl } from "@/lib/security/canonical-domain";

export function getSubscriptionPortalUrl() {
  const configured = process.env.SUBSCRIPTION_PORTAL_URL?.trim();
  let baseUrl = resolveAppBaseUrl() || CANONICAL_APP_BASE_URL;
  if (configured) {
    let url: URL;
    try {
      url = new URL(configured);
    } catch {
      throw new Error("SUBSCRIPTION_PORTAL_URL must be an absolute HTTP(S) URL.");
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username || url.password ||
      (process.env.NODE_ENV === "production" && (url.protocol !== "https:" || !isCanonicalHost(url.hostname)))
    ) {
      throw new Error("SUBSCRIPTION_PORTAL_URL is not an allowed subscription portal origin.");
    }
    baseUrl = url.origin;
  }
  if (process.env.NODE_ENV === "production") {
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" || !isCanonicalHost(url.hostname)) {
      throw new Error("The subscription portal must use the canonical HTTPS origin.");
    }
  }
  return new URL("/subscriptions", baseUrl).toString();
}

export function getSubscriptionPortalHandoffUrl(token: string) {
  const url = new URL("/billing-handoff", getSubscriptionPortalUrl());
  url.hash = `handoff=${token}`;
  return url.toString();
}
