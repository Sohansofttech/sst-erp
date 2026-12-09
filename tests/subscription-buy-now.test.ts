import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canBeginSubscriptionCheckout } from "../lib/billing/subscription-checkout";

const base = {
  inFlight: false,
  pendingPlanId: null as string | null,
  planPrice: 100,
  planCurrency: "INR",
  checkoutReady: true,
  activeWithoutExpiry: false,
};

test("Buy Now is enabled only for eligible checkout states", () => {
  assert.equal(canBeginSubscriptionCheckout(base), true);
  assert.equal(canBeginSubscriptionCheckout({ ...base, inFlight: true }), false);
  assert.equal(canBeginSubscriptionCheckout({ ...base, pendingPlanId: "p1" }), false);
  assert.equal(canBeginSubscriptionCheckout({ ...base, activeWithoutExpiry: true }), false);
  assert.equal(canBeginSubscriptionCheckout({ ...base, planCurrency: "USD" }), false);
  assert.equal(canBeginSubscriptionCheckout({ ...base, planPrice: 100, checkoutReady: false }), false);
  assert.equal(canBeginSubscriptionCheckout({ ...base, planPrice: 0, checkoutReady: false }), true);
});

const plansComponent = readFileSync(
  new URL("../components/admin/InstitutionSubscriptions.tsx", import.meta.url),
  "utf8"
);
const banner = readFileSync(
  new URL("../components/admin/TrialSubscriptionBanner.tsx", import.meta.url),
  "utf8"
);
const sidebar = readFileSync(
  new URL("../components/layout/AdminSidebar.tsx", import.meta.url),
  "utf8"
);

test("plan cards expose a Buy Now action", () => {
  assert.match(plansComponent, /"Buy Now"/, "Buy Now label present");
  assert.equal(plansComponent.includes("Purchase plan"), false, "old label removed");
});

test("dashboard subscription CTAs start the secure billing handoff", () => {
  assert.equal(banner.includes('href="/subscription"'), false, "legacy link removed");
  assert.match(banner, /href="\/admin\/subscriptions"/);
  assert.doesNotMatch(banner, /href="\/subscriptions"/);
});

test("institution sidebar shows only one subscription billing entry", () => {
  assert.match(sidebar, /href: "\/admin\/subscriptions", label: "Subscription Center"/);
  assert.equal(sidebar.includes('href: "/subscription"'), false, "legacy link removed");
  assert.equal(sidebar.includes("Central Subscriptions & Billing"), false, "duplicate entry removed");
});