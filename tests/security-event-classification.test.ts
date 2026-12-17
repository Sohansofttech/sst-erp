import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTH_LOGIN_ACTIONS, isAuthenticationMetricEvent } from "../lib/security/auth-event-classification";

test("authentication metrics include credential and MFA outcomes", () => {
  assert.equal(isAuthenticationMetricEvent("AUTH_LOGIN_FAILED", "FAILED"), true);
  assert.equal(isAuthenticationMetricEvent("MFA_LOGIN_FAILED", "FAILED"), true);
  assert.equal(isAuthenticationMetricEvent("MFA_LOGIN_SUCCESS", "SUCCESS"), true);
  assert.equal(isAuthenticationMetricEvent("MFA_BACKUP_CODE_USED", "SUCCESS"), true);
});

test("rate-limit blocks are audit events, not failed authentication attempts", () => {
  assert.equal((AUTH_LOGIN_ACTIONS as readonly string[]).includes("AUTH_LOGIN_LOCKED"), false);
  assert.equal(isAuthenticationMetricEvent("AUTH_LOGIN_LOCKED", "FAILED"), false);
});

test("events without a terminal authentication result are excluded", () => {
  assert.equal(isAuthenticationMetricEvent("AUTH_LOGIN_SUCCESS", "PENDING"), false);
  assert.equal(isAuthenticationMetricEvent("UNKNOWN_ACTION", "SUCCESS"), false);
});
