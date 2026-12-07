import "server-only";
import { createHash } from "node:crypto";

export type CheckoutFingerprintInput = {
  institutionId: string;
  planId: string;
  renewalSubscriptionId: string | null;
  amountMinor: number;
  currency: string;
  billingCycle: string;
  customCycleDays: number | null;
};

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function hashCheckoutIdempotencyKey(institutionId: string, key: string) {
  return sha256(`${institutionId}\0${key}`);
}

export function fingerprintCheckoutRequest(input: CheckoutFingerprintInput) {
  return sha256(JSON.stringify([
    input.institutionId,
    input.planId,
    input.renewalSubscriptionId,
    input.amountMinor,
    input.currency,
    input.billingCycle,
    input.customCycleDays,
  ]));
}

export function fingerprintCheckoutIntent(input: Pick<CheckoutFingerprintInput, "planId" | "renewalSubscriptionId">) {
  return sha256(JSON.stringify([input.planId, input.renewalSubscriptionId]));
}
