import assert from "node:assert/strict";
import test from "node:test";
import { PROMOTION_DASHBOARD_DESTINATIONS } from "../lib/promotion-dashboard-navigation";

test("each Promotions summary card has an existing destination", () => {
  assert.deepEqual(Object.keys(PROMOTION_DASHBOARD_DESTINATIONS), [
    "evaluated",
    "eligible",
    "detained",
    "pending-review",
    "promoted",
    "executed",
  ]);
  assert.equal(PROMOTION_DASHBOARD_DESTINATIONS.evaluated.tab, "overview");
  assert.equal(PROMOTION_DASHBOARD_DESTINATIONS.eligible.studentStatus, "Eligible");
  assert.equal(PROMOTION_DASHBOARD_DESTINATIONS.detained.studentStatus, "Detained");
  assert.equal(PROMOTION_DASHBOARD_DESTINATIONS["pending-review"].batchStatus, "Under Review");
  assert.equal(PROMOTION_DASHBOARD_DESTINATIONS.promoted.studentStatus, "Already Promoted");
  assert.equal(PROMOTION_DASHBOARD_DESTINATIONS.executed.batchStatus, "Executed");
});
