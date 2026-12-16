import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSubscriptionDistribution,
  buildSubscriptionPlanMetrics,
  filterSubscriptionDistribution,
  toggleSubscriptionDistributionSelection,
} from "../lib/super-admin/subscription-distribution";

const existingPlanDistribution = [
  { label: "Trial", value: 2 },
  { label: "Standard", value: 5 },
  { label: "Premium", value: 3 },
];

test("distribution keeps existing database plans even when active count is zero", () => {
  const planMetrics = buildSubscriptionPlanMetrics(
    [
      { id: "trial", code: "FREE_TRIAL", name: "Free Trial" },
      { id: "standard", code: "STANDARD", name: "Standard" },
      { id: "premium", code: "PREMIUM", name: "Premium" },
    ],
    [
      { planId: "trial", _count: { _all: 2 } },
      { planId: "premium", _count: { _all: 3 } },
    ],
  );

  assert.deepEqual(planMetrics.map(({ label, value }) => ({ label, value })), [
    { label: "Trial", value: 2 },
    { label: "Standard", value: 0 },
    { label: "Premium", value: 3 },
  ]);
});

test("institution-like plan labels aggregate under a supported category without losing counts", () => {
  const distribution = buildSubscriptionDistribution([
    { value: 4, plan: { code: "CUSTOM_A", name: "Aarohan Institute of Technology (TEST)" } },
    { value: 2, plan: { code: "STANDARD", name: "Standard" } },
    { value: 3, plan: { code: "ENTERPRISE", name: "Enterprise" } },
    { value: 1, plan: { code: "FREE_TRIAL", name: "Free Trial" } },
  ]);

  assert.deepEqual(distribution, [
    { label: "Standard", value: 6 },
    { label: "Premium", value: 3 },
    { label: "Trial", value: 1 },
  ]);
  assert.equal(distribution.reduce((total, item) => total + item.value, 0), 10);
  assert.ok(distribution.every(({ label }) => label !== "Aarohan Institute of Technology (TEST)"));
});

test("legend selection filters the existing plan distribution and centre total", () => {
  const allPlans = filterSubscriptionDistribution(existingPlanDistribution, null);
  assert.deepEqual(allPlans, existingPlanDistribution);
  assert.equal(allPlans.reduce((total, item) => total + item.value, 0), 10);

  for (const plan of existingPlanDistribution) {
    const filtered = filterSubscriptionDistribution(existingPlanDistribution, plan.label);
    assert.deepEqual(filtered, [plan]);
    assert.equal(filtered.reduce((total, item) => total + item.value, 0), plan.value);
  }
});

test("clicking the selected legend item again restores All Plans", () => {
  const selected = toggleSubscriptionDistributionSelection(null, "Standard");
  assert.equal(selected, "Standard");

  const reset = toggleSubscriptionDistributionSelection(selected, "Standard");
  assert.equal(reset, null);
  assert.deepEqual(filterSubscriptionDistribution(existingPlanDistribution, reset), existingPlanDistribution);
});

test("selecting a different legend item changes the single-plan filter", () => {
  const selected = toggleSubscriptionDistributionSelection("Trial", "Premium");
  assert.equal(selected, "Premium");
  assert.deepEqual(filterSubscriptionDistribution(existingPlanDistribution, selected), [
    { label: "Premium", value: 3 },
  ]);
});
