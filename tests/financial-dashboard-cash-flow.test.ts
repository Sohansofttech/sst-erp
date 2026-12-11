import assert from "node:assert/strict";
import test from "node:test";
import { calculateCashOutflow } from "../lib/services/financial-dashboard.service";

test("cash outflow includes paid expenses only", () => {
  assert.equal(
    calculateCashOutflow([
      { amount: 100, paymentStatus: "PAID" },
      { amount: "250", paymentStatus: "UNPAID" },
      { amount: 400, paymentStatus: "PAID" },
    ]),
    500
  );
});
