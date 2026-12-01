export function canBeginSubscriptionCheckout(params: {
  inFlight: boolean;
  pendingPlanId: string | null;
  planPrice: number;
  planCurrency: string;
  checkoutReady: boolean;
  activeWithoutExpiry: boolean;
}): boolean {
  if (params.inFlight || params.pendingPlanId !== null || params.activeWithoutExpiry) {
    return false;
  }
  if (params.planCurrency.trim().toUpperCase() !== "INR") {
    return false;
  }
  return params.planPrice === 0 || params.checkoutReady;
}

export function resolveCheckoutScriptReadyState(hasRazorpayGlobal: boolean): {
  checkoutReady: boolean;
  checkoutLoadFailed: boolean;
} {
  return {
    checkoutReady: hasRazorpayGlobal,
    checkoutLoadFailed: !hasRazorpayGlobal,
  };
}
