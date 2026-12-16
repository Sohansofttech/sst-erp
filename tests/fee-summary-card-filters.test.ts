import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getFeeSummaryCardDestination,
  isCollectedPaymentForInvoice,
  isOutstandingFeeInvoice,
  matchesFeeInvoiceStatusFilter,
} from "../lib/fees/summary-card-filters";

test("summary cards navigate to the existing records or performance views", () => {
  assert.deepEqual(getFeeSummaryCardDestination("TOTAL_INVOICED"), {
    tab: "invoices",
    invoiceStatus: "ALL",
  });
  assert.deepEqual(getFeeSummaryCardDestination("COLLECTED_AMOUNT"), { tab: "receipts" });
  assert.deepEqual(getFeeSummaryCardDestination("OUTSTANDING_DUES"), {
    tab: "invoices",
    invoiceStatus: "OUTSTANDING",
  });
  assert.deepEqual(getFeeSummaryCardDestination("COLLECTION_RATE"), { tab: "overview" });
});

test("outstanding invoice filter includes only unpaid and partial invoices with a due amount", () => {
  assert.equal(isOutstandingFeeInvoice({ status: "UNPAID", outstandingAmount: 120 }), true);
  assert.equal(isOutstandingFeeInvoice({ status: "PARTIAL", outstandingAmount: "20" }), true);
  assert.equal(isOutstandingFeeInvoice({ status: "PAID", outstandingAmount: 0 }), false);
  assert.equal(isOutstandingFeeInvoice({ status: "CANCELLED", outstandingAmount: 120 }), false);
  assert.equal(isOutstandingFeeInvoice({ status: "VOID", outstandingAmount: 120 }), false);
  assert.equal(matchesFeeInvoiceStatusFilter({ status: "PARTIAL", outstandingAmount: 20 }, "OUTSTANDING"), true);
});

test("collected amount supporting records include successful payments only on valid invoices", () => {
  assert.equal(isCollectedPaymentForInvoice("PAID", "SUCCESS"), true);
  assert.equal(isCollectedPaymentForInvoice("PARTIAL", "PENDING"), false);
  assert.equal(isCollectedPaymentForInvoice("CANCELLED", "SUCCESS"), false);
  assert.equal(isCollectedPaymentForInvoice("VOID", "SUCCESS"), false);
});
