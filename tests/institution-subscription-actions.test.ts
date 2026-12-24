import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { getInstitutionSubscriptionActionAvailability } from "../lib/subscriptions/institution-subscription-actions";

const now = new Date("2026-12-15T00:00:00.000Z");
const base = {
  archived: false,
  subscriptionId: "sub-1",
  subscriptionStatus: "ACTIVE",
  plan: "Standard",
  amount: 1200,
  expiresAt: "2027-01-15T00:00:00.000Z",
};

test("active paid subscriptions expose only applicable lifecycle actions", () => {
  const actions = getInstitutionSubscriptionActionAvailability(base, now);
  assert.equal(actions.canChangePlan, true);
  assert.equal(actions.canExtend, true);
  assert.equal(actions.canSuspend, true);
  assert.equal(actions.canExpire, true);
  assert.equal(actions.canCancel, true);
  assert.equal(actions.canAssign, false);
  assert.equal(actions.canRenew, false, "paid plans renew through verified checkout");
});

test("trial, expired, unassigned, and archived rows expose state-appropriate actions", () => {
  const trial = getInstitutionSubscriptionActionAvailability({ ...base, subscriptionStatus: "TRIALING", plan: "Trial" }, now);
  assert.equal(trial.canConvertTrial, true);
  assert.equal(trial.canChangePlan, false);
  assert.equal(trial.canSuspend, true);
  assert.equal(trial.canActivate, false);

  const expired = getInstitutionSubscriptionActionAvailability({ ...base, subscriptionStatus: "EXPIRED", amount: 0 }, now);
  assert.equal(expired.canAssign, true);
  assert.equal(expired.canRenew, true);
  assert.equal(expired.canCancel, true);
  assert.equal(expired.canExtend, false);

  const unassigned = getInstitutionSubscriptionActionAvailability({ ...base, subscriptionId: null, subscriptionStatus: "NO_SUBSCRIPTION", expiresAt: null }, now);
  assert.equal(unassigned.canAssign, true);
  assert.equal(unassigned.canCancel, false);

  const archived = getInstitutionSubscriptionActionAvailability({ ...base, archived: true }, now);
  assert.equal(Object.values(archived).some(Boolean), false);
});

test("sensitive lifecycle actions require confirmation and pending actions are disabled", () => {
  const source = readFileSync(resolve(process.cwd(), "components/subscriptions/Management.tsx"), "utf8");
  assert.match(source, /window\.confirm\(.*action/);
  assert.match(source, /disabled=\{pending\}/);
  assert.match(source, /if \(result\.success\) \{[\s\S]*router\.refresh\(\)/);
});

test("custom extension sends a date-only expiry and refreshes the institution subscription list", () => {
  const source = readFileSync(resolve(process.cwd(), "components/subscriptions/Management.tsx"), "utf8");
  assert.match(source, /New expiry date \(complimentary extension\)/);
  assert.match(source, /action === "extend" \? \{ endsAt: endsAt \|\| null \}/);
  assert.match(source, /calendarDaysBetween\(institution\.expiresAt, endsAt\)/);
  assert.match(source, /if \(result\.success\) \{[\s\S]*router\.refresh\(\)/);
  assert.match(source, /institution\.code/);
});
