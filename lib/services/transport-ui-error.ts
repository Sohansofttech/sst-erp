export function formatTransportAccessError(rawError?: string | null, status?: number): string {
  const msg = String(rawError || "").trim();
  if (msg.includes("NOT_INCLUDED_IN_PLAN")) {
    return "Transport Management is not included in your institution's current subscription plan. Please contact your platform administrator to enable Transport.";
  }
  if (msg.includes("INSTITUTION_DISABLED")) {
    return "Transport Management has been disabled for your institution. Please contact your platform administrator to re-enable access.";
  }
  if (msg.includes("FEATURE_UNAVAILABLE")) {
    return "Transport Management is currently disabled or unavailable across the platform. Please contact your platform administrator.";
  }
  if (msg.includes("NO_ACTIVE_SUBSCRIPTION") || status === 402) {
    return "An active institutional subscription is required to use Transport Management. Please contact your platform administrator to activate a subscription.";
  }
  if (status === 403 && !msg) {
    return "You do not have permission or plan entitlement to access Transport Management.";
  }
  return msg || "Unable to load transport records.";
}
